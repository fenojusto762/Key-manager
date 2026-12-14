const express = require('express');
const config = require('../config');
const { asyncHandler, throwDb } = require('../lib/errors');
const { getAdmin } = require('../lib/supabase');
const { parse, schemas } = require('../lib/validation');
const { normalizeKey, hashDevice } = require('../lib/license');
const { publicCors, validateLimiter, generateLimiter } = require('../middleware/security');

/* -------------------------------------------------------------------------- */
/* Rotas PÚBLICAS (sem login): POST /api/licenses/validate                      */
/* -------------------------------------------------------------------------- */
const publicRouter = express.Router();

const REASONS = {
  ACTIVE: null,
  EXPIRED: { reason: 'LICENSE_EXPIRED', message: 'A licença expirou.' },
  REVOKED: { reason: 'LICENSE_REVOKED', message: 'A licença foi revogada.' },
  USED: { reason: 'KEY_ALREADY_USED', message: 'Esta key já foi utilizada em outro aparelho.' },
};

const fail = (res, http, status, reason, message) =>
  res.status(http).json({ valid: false, status, reason, message, expires_at: null, used: null, remaining_seconds: null });

/** Monta a resposta pública (nunca inclui usuário, créditos ou dados privados). */
function publicBody(data, key) {
  const invalid = REASONS[data.status];
  const now = Date.now();
  const exp = data.expires_at ? new Date(data.expires_at).getTime() : null;
  // antes da ativação o tempo restante é a duração inteira (a contagem começa no 1º uso)
  const remaining = data.status === 'ACTIVE'
    ? (exp ? Math.max(0, Math.floor((exp - now) / 1000)) : data.duration_days * 86400)
    : 0;
  return {
    valid: data.status === 'ACTIVE',
    status: data.status,
    reason: invalid ? invalid.reason : null,
    message: invalid ? invalid.message : (data.used ? 'Licença válida.' : 'Licença válida e ainda não ativada.'),
    key,
    used: Boolean(data.used),
    activated_at: data.activated_at ?? null,
    duration_days: data.duration_days,
    expires_at: data.expires_at ?? null,
    remaining_seconds: remaining,
    checked_at: new Date(now).toISOString(),
  };
}

/** Lógica comum de /validate (consulta) e /activate (usa a key). */
function handler(mode) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const key = normalizeKey(req.body?.key);
      if (!key) {
        return fail(res, 400, 'INVALID_FORMAT', 'INVALID_FORMAT', 'Formato de chave inválido. Use XXXX-XXXX-XXXX-XXXX.');
      }
      const hasDevice = req.body?.device_id !== undefined && req.body?.device_id !== null && req.body?.device_id !== '';
      const device = hasDevice ? hashDevice(req.body.device_id) : null;
      if ((mode === 'activate' || hasDevice) && !device) {
        return fail(res, 400, 'INVALID_DEVICE', 'INVALID_DEVICE', 'device_id inválido (8 a 128 caracteres: letras, números, ponto, hífen, sublinhado ou dois-pontos).');
      }

      const { data, error } = mode === 'activate'
        ? await getAdmin().rpc('activate_license', { p_code: key, p_device_hash: device })
        : await getAdmin().rpc('validate_license', { p_code: key, p_device_hash: device });
      if (error) throw error;

      if (!data?.found) return fail(res, 200, 'NOT_FOUND', 'LICENSE_NOT_FOUND', 'Licença não encontrada.');
      return res.json(publicBody(data, key));
    } catch (e) {
      console.error(`[${mode}]`, e?.message ?? e);
      return fail(res, 503, 'ERROR', 'SERVICE_UNAVAILABLE', 'Serviço temporariamente indisponível. Tente novamente.');
    }
  };
}

publicRouter.options('/validate', publicCors, (req, res) => res.sendStatus(204));
publicRouter.options('/activate', publicCors, (req, res) => res.sendStatus(204));
// POST /validate { key, device_id? } — consulta; não ativa
publicRouter.post('/validate', publicCors, validateLimiter, handler('validate'));
// POST /activate { key, device_id } — 1º uso vincula a key ao aparelho e inicia a contagem; mesmo aparelho = idempotente
publicRouter.post('/activate', publicCors, validateLimiter, handler('activate'));

/* -------------------------------------------------------------------------- */
/* Rotas autenticadas: planos e geração                                        */
/* -------------------------------------------------------------------------- */
const router = express.Router();

// GET /api/licenses/plans — tabela de preços (vem do banco: fonte única da verdade)
router.get(
  '/plans',
  asyncHandler(async (req, res) => {
    const { data, error } = await getAdmin()
      .from('license_plans')
      .select('duration_days, credits, label')
      .eq('active', true)
      .order('duration_days', { ascending: true });
    if (error) throwDb(error);
    res.json({
      plans: data.map((p) => ({ days: p.duration_days, credits: p.credits, label: p.label })),
      max_quantity: config.maxLicensesPerRequest,
    });
  })
);

// POST /api/licenses/generate  { quantity, days, idempotency_key? }
// Débito de créditos + criação das licenças acontecem numa única transação no banco.
router.post(
  '/generate',
  generateLimiter,
  asyncHandler(async (req, res) => {
    const { quantity, days, idempotency_key } = parse(schemas.generate, req.body);

    const { data, error } = await getAdmin().rpc('generate_licenses', {
      p_user_id: req.user.id,
      p_quantity: quantity,
      p_days: days,
      p_idempotency_key: idempotency_key ?? null,
      p_ip: req.ip ?? null,
    });
    if (error) throwDb(error);

    res.status(data.replayed ? 200 : 201).json(data);
  })
);

module.exports = { publicRouter, router };

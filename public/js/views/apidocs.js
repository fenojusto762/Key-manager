import { esc, icon, copyText } from '../ui.js';

const SAMPLE = 'ABCD-EFGH-JKMN-PQRS';

export async function apiDocsView(root) {
  const base = location.origin;
  const curl = `curl -X POST ${base}/api/licenses/activate \\\n  -H "Content-Type: application/json" \\\n  -d '{"key":"${SAMPLE}","device_id":"ID-DO-APARELHO"}'`;
  const js = `// Chame a cada abertura do jogo (e na tela de login). device_id = ANDROID_ID ou um UUID salvo no app.\nconst res = await fetch("${base}/api/licenses/activate", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify({ key: "${SAMPLE}", device_id: deviceId }),\n});\nconst data = await res.json();\nif (data.valid) {\n  // liberado. Tempo restante: data.remaining_seconds (expira em data.expires_at)\n} else {\n  // data.reason: LICENSE_NOT_FOUND | LICENSE_EXPIRED | LICENSE_REVOKED | KEY_ALREADY_USED\n}`;
  const ok = `{\n  "valid": true,\n  "status": "ACTIVE",\n  "reason": null,\n  "message": "Licença válida.",\n  "key": "${SAMPLE}",\n  "used": true,\n  "activated_at": "2026-11-08T12:00:00.000Z",\n  "duration_days": 30,\n  "expires_at": "2026-12-08T12:00:00.000Z",\n  "remaining_seconds": 2592000,\n  "checked_at": "2026-11-08T12:00:00.000Z"\n}`;
  const bad = `{\n  "valid": false,\n  "status": "USED",\n  "reason": "KEY_ALREADY_USED",\n  "message": "Esta key já foi utilizada em outro aparelho.",\n  "key": "${SAMPLE}",\n  "used": true,\n  "activated_at": "2026-11-08T12:00:00.000Z",\n  "duration_days": 30,\n  "expires_at": "2026-12-08T12:00:00.000Z",\n  "remaining_seconds": 0,\n  "checked_at": "2026-11-09T09:00:00.000Z"\n}`;
  const nf = `{\n  "valid": false,\n  "status": "NOT_FOUND",\n  "reason": "LICENSE_NOT_FOUND",\n  "message": "Licença não encontrada.",\n  "expires_at": null\n}`;

  const block = (id, title, code) => `
    <div class="card" style="margin-bottom:16px"><div class="card__head"><div class="card__title">${title}</div>
      <button class="btn btn--sm" type="button" data-copy="${id}">${icon('copy')} Copiar</button></div>
      <div class="card__body"><pre id="${id}" class="mono" style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12.5px;line-height:1.65;color:#cfdcff">${esc(code)}</pre></div></div>`;

  root.innerHTML = `
    <div class="page-head"><div><h1>API de validação</h1><p>Ative e valide keys de uso único a partir do seu jogo.</p></div></div>
    <div class="card" style="margin-bottom:16px"><div class="card__body">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px"><span class="badge badge--info badge--plain">POST</span><span class="code">${esc(base)}/api/licenses/activate</span></div>
      <p class="muted">Cada key é de <b>uso único</b>. Na primeira chamada ela é vinculada ao aparelho (<span class="mono">device_id</span>) e a contagem de dias começa nesse momento. Chamadas seguintes com o <b>mesmo</b> aparelho continuam válidas até expirar; outro aparelho recebe <span class="mono">KEY_ALREADY_USED</span>. Envie JSON com <span class="mono">key</span> e <span class="mono">device_id</span> (8 a 128 caracteres; use o ANDROID_ID ou um UUID gerado e salvo pelo app).</p>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:14px 0 8px"><span class="badge badge--info badge--plain">POST</span><span class="code">${esc(base)}/api/licenses/validate</span></div>
      <p class="muted">Somente consulta (não ativa a key). Aceita <span class="mono">device_id</span> opcional: sem ele, uma key já ativada responde <span class="mono">USED</span>. Endpoints públicos: não exigem login nem chave de API, são limitados por IP e não expõem dados do proprietário.</p>
    </div></div>

    <div class="card card--flush" style="margin-bottom:16px"><div class="card__head" style="padding-bottom:12px"><div class="card__title">Respostas</div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>HTTP</th><th>valid</th><th>status</th><th>reason</th><th>Quando</th></tr></thead><tbody>
        <tr><td>200</td><td><span class="badge badge--ok">true</span></td><td class="mono">ACTIVE</td><td class="mono">null</td><td>Válida (em <span class="mono">/activate</span> o 1º uso ativa e inicia a contagem)</td></tr>
        <tr><td>200</td><td><span class="badge badge--bad">false</span></td><td class="mono">USED</td><td class="mono">KEY_ALREADY_USED</td><td>Key já vinculada a outro aparelho</td></tr>
        <tr><td>200</td><td><span class="badge badge--bad">false</span></td><td class="mono">NOT_FOUND</td><td class="mono">LICENSE_NOT_FOUND</td><td>Licença não existe</td></tr>
        <tr><td>200</td><td><span class="badge badge--bad">false</span></td><td class="mono">EXPIRED</td><td class="mono">LICENSE_EXPIRED</td><td>Licença expirada</td></tr>
        <tr><td>200</td><td><span class="badge badge--bad">false</span></td><td class="mono">REVOKED</td><td class="mono">LICENSE_REVOKED</td><td>Licença revogada</td></tr>
        <tr><td>400</td><td><span class="badge badge--bad">false</span></td><td class="mono">INVALID_FORMAT</td><td class="mono">INVALID_FORMAT</td><td>Chave fora do formato XXXX-XXXX-XXXX-XXXX</td></tr>
        <tr><td>400</td><td><span class="badge badge--bad">false</span></td><td class="mono">INVALID_DEVICE</td><td class="mono">INVALID_DEVICE</td><td><span class="mono">device_id</span> ausente ou inválido</td></tr>
        <tr><td>429</td><td><span class="badge badge--bad">false</span></td><td class="mono">RATE_LIMITED</td><td class="mono">RATE_LIMITED</td><td>Limite de consultas por minuto excedido</td></tr>
        <tr><td>503</td><td><span class="badge badge--bad">false</span></td><td class="mono">ERROR</td><td class="mono">SERVICE_UNAVAILABLE</td><td>Falha temporária — tente novamente</td></tr>
      </tbody></table></div></div>

    ${block('d-curl', 'Exemplo — cURL', curl)}
    ${block('d-js', 'Exemplo — JavaScript', js)}
    ${block('d-ok', 'Resposta — licença válida', ok)}
    ${block('d-bad', 'Resposta — key já usada em outro aparelho', bad)}
    ${block('d-nf', 'Resposta — licença inexistente', nf)}
    <p class="muted">Documentação completa de todos os endpoints: arquivo <span class="mono">docs/API.md</span> do projeto.</p>`;

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (b) copyText(root.querySelector(`#${b.dataset.copy}`).textContent, 'Copiado!');
  });
}

-- =============================================================================
-- KEY MANAGER — Migração 12: key de uso único (vinculada ao aparelho) e validade que começa na ativação
-- =============================================================================

alter table public.licenses add column if not exists activated_at timestamptz;
alter table public.licenses add column if not exists device_hash text;   -- SHA-256 do identificador do aparelho (gerado no backend)

-- Chaves já existentes: tratadas como ativadas na geração (preserva o comportamento anterior)
update public.licenses set activated_at = created_at where activated_at is null;

-- Antes da ativação a chave não tem data de expiração
alter table public.licenses alter column expires_at drop not null;
alter table public.licenses drop constraint if exists licenses_dates_check;
alter table public.licenses add constraint licenses_dates_check check (expires_at is null or expires_at > created_at);
alter table public.licenses drop constraint if exists licenses_activation_check;
alter table public.licenses add constraint licenses_activation_check check (activated_at is not null or expires_at is null);
create index if not exists licenses_device_idx on public.licenses (device_hash) where device_hash is not null;

create or replace view public.licenses_view as
select id, code, user_id, owner_username, batch_id, duration_days, credit_cost, created_at, expires_at,
       revoked_at, revoked_by, validation_count, last_validated_at,
       case
         when revoked_at is not null then 'REVOKED'::text
         when expires_at is not null and expires_at <= now() then 'EXPIRED'::text
         else 'ACTIVE'::text
       end as status,
       activated_at
from public.licenses l;

-- generate_licenses e estatísticas: ajustados por substituição no texto das funções existentes
do $mig$
declare
  d text; o text; sig text;
begin
  sig := 'public.generate_licenses(uuid,integer,integer,uuid,text)';
  d := pg_get_functiondef(sig::regprocedure); o := d;
  d := replace(d, 'v_now + make_interval(days => p_days))', 'null::timestamptz)');
  d := replace(d, 'when l.expires_at <= now() then', 'when l.expires_at is not null and l.expires_at <= now() then');
  if d = o then raise exception 'generate_licenses: nada substituído'; end if;
  execute d;

  foreach sig in array array['public.admin_dashboard_stats(integer,text)', 'public.user_dashboard_stats(uuid,integer,text)'] loop
    d := pg_get_functiondef(sig::regprocedure); o := d;
    d := replace(d, 'expires_at > now()', '(expires_at is null or expires_at > now())');
    if d = o then raise exception '%: nada substituído', sig; end if;
    execute d;
  end loop;
end
$mig$;

-- validate_license: consulta (não ativa). p_device_hash opcional.
drop function if exists public.validate_license(text);
create or replace function public.validate_license(p_code text, p_device_hash text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.licenses%rowtype; v_status text;
begin
  update public.licenses set validation_count = validation_count + 1, last_validated_at = now()
   where code = p_code returning * into v;
  if not found then return jsonb_build_object('found', false); end if;

  v_status := case
    when v.revoked_at is not null then 'REVOKED'
    when v.expires_at is not null and v.expires_at <= now() then 'EXPIRED'
    when v.activated_at is not null and v.device_hash is distinct from p_device_hash then 'USED'
    else 'ACTIVE' end;
  return jsonb_build_object('found', true, 'status', v_status, 'expires_at', v.expires_at,
    'activated_at', v.activated_at, 'duration_days', v.duration_days, 'used', v.activated_at is not null);
end;
$$;

-- activate_license: 1º uso vincula a chave ao aparelho e inicia a contagem; mesmo aparelho = idempotente;
-- outro aparelho = USED. A linha é travada, então dois aparelhos simultâneos nunca ativam a mesma chave.
create or replace function public.activate_license(p_code text, p_device_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.licenses%rowtype; v_now timestamptz := now(); v_new boolean := false; v_status text;
begin
  select * into v from public.licenses where code = p_code for update;
  if not found then return jsonb_build_object('found', false); end if;
  update public.licenses set validation_count = validation_count + 1, last_validated_at = v_now where id = v.id;

  if v.revoked_at is not null then
    v_status := 'REVOKED';
  elsif v.activated_at is null then
    update public.licenses
       set activated_at = v_now, device_hash = p_device_hash,
           expires_at = v_now + make_interval(days => v.duration_days)
     where id = v.id returning * into v;
    v_new := true; v_status := 'ACTIVE';
  elsif v.device_hash is distinct from p_device_hash then
    v_status := 'USED';
  elsif v.expires_at <= v_now then
    v_status := 'EXPIRED';
  else
    v_status := 'ACTIVE';
  end if;
  return jsonb_build_object('found', true, 'status', v_status, 'expires_at', v.expires_at,
    'activated_at', v.activated_at, 'duration_days', v.duration_days, 'used', v.activated_at is not null, 'activated_now', v_new);
end;
$$;

revoke all on function public.validate_license(text, text) from public, anon, authenticated;
revoke all on function public.activate_license(text, text) from public, anon, authenticated;
grant execute on function public.validate_license(text, text) to service_role;
grant execute on function public.activate_license(text, text) to service_role;

notify pgrst, 'reload schema';

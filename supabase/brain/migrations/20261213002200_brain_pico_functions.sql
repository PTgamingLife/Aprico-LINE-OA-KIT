-- 皮可 RPCs (renamed from line_oa_kit_sec_*) and the two cron invokers that touch pico_* tables.
-- All security definer; callable by service_role only (cross-user bookkeeping, quota, referrals).

CREATE OR REPLACE FUNCTION public.pico_user(p_user text)
 RETURNS public.pico_users
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; code text; i int; u public.pico_users;
begin
  select * into u from public.pico_users where line_user_id = p_user;
  if found then return u; end if;
  loop
    code := '';
    for i in 1..4 loop
      code := code || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;
    insert into public.pico_users (line_user_id, ref_code) values (p_user, code)
      on conflict do nothing returning * into u;
    if found then return u; end if;
    select * into u from public.pico_users where line_user_id = p_user;
    if found then return u; end if;
  end loop;
end;
$function$;
revoke all on function public.pico_user(p_user text) from public, anon, authenticated, pico_app;
grant execute on function public.pico_user(p_user text) to service_role;

CREATE OR REPLACE FUNCTION public.pico_gift(p_user text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.pico_users;
begin
  u := public.pico_user(p_user);
  update public.pico_users
    set gift_opened_at = now(), trial_until = now() + interval '3 days'
    where line_user_id = p_user and refs >= 1 and gift_opened_at is null
    returning * into u;
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'trial_until', u.trial_until);
end;
$function$;
revoke all on function public.pico_gift(p_user text) from public, anon, authenticated, pico_app;
grant execute on function public.pico_gift(p_user text) to service_role;

CREATE OR REPLACE FUNCTION public.pico_refer(p_user text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me public.pico_users; other public.pico_users;
begin
  me := public.pico_user(p_user);
  select * into me from public.pico_users where line_user_id = p_user for update;
  if me.referred_by is not null then return jsonb_build_object('ok', false, 'error', 'already'); end if;
  select * into other from public.pico_users where ref_code = upper(p_code);
  if not found then return jsonb_build_object('ok', false, 'error', 'unknown'); end if;
  if other.line_user_id = p_user then return jsonb_build_object('ok', false, 'error', 'self'); end if;
  update public.pico_users set referred_by = other.line_user_id where line_user_id = p_user;
  update public.pico_users set refs = refs + 1 where line_user_id = other.line_user_id
    returning * into other;
  return jsonb_build_object('ok', true, 'referrer', other.line_user_id, 'refs', other.refs);
end;
$function$;
revoke all on function public.pico_refer(p_user text, p_code text) from public, anon, authenticated, pico_app;
grant execute on function public.pico_refer(p_user text, p_code text) to service_role;

CREATE OR REPLACE FUNCTION public.pico_take(p_user text, p_commit boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.pico_users; today date := (now() at time zone 'Asia/Taipei')::date;
  used int; kind text; lim int; spent int;
begin
  u := public.pico_user(p_user);
  select * into u from public.pico_users where line_user_id = p_user for update;
  used := case when u.day = today then u.day_used else 0 end;
  if exists (select 1 from public.line_oa_kit_subscriptions
             where line_subject = p_user and status = 'active' and paid_until >= today) then kind := 'member';
  elsif u.trial_until > now() then kind := 'trial';
  else kind := 'free'; end if;
  if kind = 'free' then lim := 15; spent := u.free_used; else lim := 20; spent := used; end if;
  if spent >= lim then return jsonb_build_object('allowed', false, 'kind', kind, 'left', 0, 'used', u.free_used); end if;
  if coalesce((select calls from public.pico_budget where day = today), 0) >= 3000 then
    return jsonb_build_object('allowed', false, 'kind', 'busy', 'left', lim - spent, 'used', u.free_used);
  end if;
  if p_commit then
    insert into public.pico_budget (day, calls) values (today, 1)
      on conflict (day) do update set calls = public.pico_budget.calls + 1;
    if kind = 'free' then
      update public.pico_users set free_used = free_used + 1 where line_user_id = p_user;
      u.free_used := u.free_used + 1;
    else
      update public.pico_users set day = today, day_used = used + 1 where line_user_id = p_user;
    end if;
    spent := spent + 1;
  end if;
  return jsonb_build_object('allowed', true, 'kind', kind, 'left', lim - spent, 'used', u.free_used);
end;
$function$;
revoke all on function public.pico_take(p_user text, p_commit boolean) from public, anon, authenticated, pico_app;
grant execute on function public.pico_take(p_user text, p_commit boolean) to service_role;

CREATE OR REPLACE FUNCTION line_oa_kit_internal.invoke_report_digest()
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare k text; request bigint;
begin
  delete from public.pico_ticks where created_at < now() - interval '7 days';
  k := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.pico_ticks (token_hash, expires_at)
    values (encode(extensions.digest(k, 'sha256'), 'hex'), now() + interval '90 seconds');
  select net.http_post(
    url := 'https://pcqdwmxlsvfsaofmzcrx.supabase.co/functions/v1/line-oa-kit-runtime-ai/report-digest',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sec-tick', k),
    body := '{}'::jsonb, timeout_milliseconds := 60000) into request;
  return request;
end;
$function$;
revoke all on function line_oa_kit_internal.invoke_report_digest() from public, anon, authenticated, service_role, pico_app;

CREATE OR REPLACE FUNCTION line_oa_kit_internal.invoke_sec_tick()
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare k text; request bigint;
begin
  k := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.pico_ticks (token_hash, expires_at)
    values (encode(extensions.digest(k, 'sha256'), 'hex'), now() + interval '90 seconds');
  select net.http_post(
    url := 'https://pcqdwmxlsvfsaofmzcrx.supabase.co/functions/v1/line-oa-kit-runtime-ai/sec-tick',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sec-tick', k),
    body := '{}'::jsonb, timeout_milliseconds := 120000) into request;
  delete from public.pico_messages where kind = 'chat' and created_at < now() - interval '30 days';
  return request;
end;
$function$;
revoke all on function line_oa_kit_internal.invoke_sec_tick() from public, anon, authenticated, service_role, pico_app;

-- Storage buckets used by Aprico (files are copied during the cutover).
insert into storage.buckets (id, name, public) values ('line-oa-kit-course', 'line-oa-kit-course', true)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('line-oa-kit-sv', 'line-oa-kit-sv', false, 52428800, array['audio/mp4','audio/m4a','audio/x-m4a',
    'audio/aac','audio/mpeg','audio/wav','audio/x-wav','audio/webm','audio/ogg','video/mp4','image/png','image/jpeg'])
  on conflict (id) do nothing;

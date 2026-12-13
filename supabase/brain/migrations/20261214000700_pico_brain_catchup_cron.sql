-- 皮可大腦補抽改成自己的排程（每 10 分鐘，錯開 :00/:30 的 sec-tick），一次一批。
-- 原本放在 sec-tick 裡，加上補抽後超過 Edge Function 的 CPU 上限（2026-12-13 實測）。
-- 這是 Aprico 端的排程（網址寫死 Aprico 專案），自帶 Supabase 的會員不需要。
create or replace function line_oa_kit_internal.invoke_pico_brain()
returns bigint language plpgsql set search_path = '' as $$
declare k text; request bigint;
begin
  k := encode(extensions.gen_random_bytes(32), 'hex');
  insert into pico.pico_ticks (token_hash, expires_at)
    values (encode(extensions.digest(k, 'sha256'), 'hex'), now() + interval '90 seconds');
  select net.http_post(
    url := 'https://pcqdwmxlsvfsaofmzcrx.supabase.co/functions/v1/line-oa-kit-runtime-ai/pico-brain',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sec-tick', k),
    body := '{}'::jsonb, timeout_milliseconds := 120000) into request;
  return request;
end $$;
revoke all on function line_oa_kit_internal.invoke_pico_brain() from public, anon, authenticated, pico_app;
comment on function line_oa_kit_internal.invoke_pico_brain() is '皮可大腦補抽排程：呼叫 runtime-ai /pico-brain（一次性 tick）';
select cron.schedule('pico-brain-catchup', '5-55/10 * * * *', $$select line_oa_kit_internal.invoke_pico_brain();$$);

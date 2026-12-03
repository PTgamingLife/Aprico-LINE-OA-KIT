-- The Aprico OA secretary gets three fixed features (行事曆, 待辦備忘, 專注訓練), like an orb of
-- the secretary edition that cannot be changed: only its times can.
--   * The five-message tour is not counted; after it a free friend has 10 more messages.
--   * After the tour, messages are kept and organised once a day at the friend's 整理時間
--     (the tour itself still answers each message at once, as before).
--   * Members (paid) get the reminders pushed: today's and tomorrow's events, the to-do list.
--   * 待辦備忘 keeps to-dos and memos; a long press moves one to 庫存 (archived) and back.

-- 備忘 rows, 庫存, and a note per row.
alter table public.line_oa_kit_sec_events drop constraint if exists line_oa_kit_sec_events_kind_check;
alter table public.line_oa_kit_sec_events
  add constraint line_oa_kit_sec_events_kind_check check (kind in ('event', 'expense', 'todo', 'remind', 'memo'));
alter table public.line_oa_kit_sec_events add column if not exists archived boolean not null default false;
grant update (archived) on public.line_oa_kit_sec_events to service_role;

-- Each friend's times (cleaned by the app; '{}' means the defaults).
alter table public.line_oa_kit_sec_users add column if not exists settings jsonb not null default '{}'::jsonb;
grant update (settings) on public.line_oa_kit_sec_users to service_role;

-- Messages waiting for the daily organising (kept 30 days).
create table if not exists public.line_oa_kit_sec_messages (
  id bigint generated always as identity primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  text text not null check (length(text) between 1 and 500),
  created_at timestamptz not null default now(),
  digested_at timestamptz
);
create index if not exists line_oa_kit_sec_messages_wait_idx
  on public.line_oa_kit_sec_messages (line_user_id) where digested_at is null;
alter table public.line_oa_kit_sec_messages enable row level security;
revoke all on public.line_oa_kit_sec_messages from public, anon, authenticated;
grant select, insert, update, delete on public.line_oa_kit_sec_messages to service_role;

-- May this user send one more message? p_commit counts it. `used` = free messages used so far.
-- member (20/day) > trial (20/day) > free (5 tour + 10). 3000 calls a day in all.
create or replace function public.line_oa_kit_sec_take(p_user text, p_commit boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u public.line_oa_kit_sec_users; today date := (now() at time zone 'Asia/Taipei')::date;
  used int; kind text; lim int; spent int;
begin
  u := public.line_oa_kit_sec_user(p_user);
  select * into u from public.line_oa_kit_sec_users where line_user_id = p_user for update;
  used := case when u.day = today then u.day_used else 0 end;
  if exists (select 1 from public.line_oa_kit_subscriptions
             where line_subject = p_user and status = 'active' and paid_until >= today) then kind := 'member';
  elsif u.trial_until > now() then kind := 'trial';
  else kind := 'free'; end if;
  if kind = 'free' then lim := 15; spent := u.free_used; else lim := 20; spent := used; end if;
  if spent >= lim then return jsonb_build_object('allowed', false, 'kind', kind, 'left', 0, 'used', u.free_used); end if;
  if coalesce((select calls from public.line_oa_kit_sec_budget where day = today), 0) >= 3000 then
    return jsonb_build_object('allowed', false, 'kind', 'busy', 'left', lim - spent, 'used', u.free_used);
  end if;
  if p_commit then
    insert into public.line_oa_kit_sec_budget (day, calls) values (today, 1)
      on conflict (day) do update set calls = public.line_oa_kit_sec_budget.calls + 1;
    if kind = 'free' then
      update public.line_oa_kit_sec_users set free_used = free_used + 1 where line_user_id = p_user;
      u.free_used := u.free_used + 1;
    else
      update public.line_oa_kit_sec_users set day = today, day_used = used + 1 where line_user_id = p_user;
    end if;
    spent := spent + 1;
  end if;
  return jsonb_build_object('allowed', true, 'kind', kind, 'left', lim - spent, 'used', u.free_used);
end;
$$;
revoke all on function public.line_oa_kit_sec_take(text, boolean) from public, anon, authenticated;
grant execute on function public.line_oa_kit_sec_take(text, boolean) to service_role;

-- Every half hour (Asia/Taipei :00 and :30): organise whoever's 整理時間 it is, push members'
-- reminders. One-use tick, like the problem-report digest.
create or replace function line_oa_kit_internal.invoke_sec_tick()
returns bigint language plpgsql set search_path = '' as $$
declare k text; request bigint;
begin
  k := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.line_oa_kit_sec_ticks (token_hash, expires_at)
    values (encode(extensions.digest(k, 'sha256'), 'hex'), now() + interval '90 seconds');
  select net.http_post(
    url := 'https://hhcubvixldieuwdeqnwc.supabase.co/functions/v1/line-oa-kit-runtime-ai/sec-tick',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sec-tick', k),
    body := '{}'::jsonb, timeout_milliseconds := 120000) into request;
  delete from public.line_oa_kit_sec_messages where created_at < now() - interval '30 days';
  return request;
end;
$$;
revoke all on function line_oa_kit_internal.invoke_sec_tick() from public, anon, authenticated;
select cron.schedule('aprico-sec-tick', '0,30 * * * *', 'select line_oa_kit_internal.invoke_sec_tick();');

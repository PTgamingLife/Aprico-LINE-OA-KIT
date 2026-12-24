-- 皮可加好友後的持續使用（程式代號 tg_ 試用、rm1_ 單次提醒）。
-- 1. 加好友就開始 3 天試用：follow 事件呼叫 tg_trial_start。每人只送一次（trial_until 設定過就不再動，
--    解除封鎖再加回來也不重設）；付費會員不設。
-- 2. pico_take 拿掉「教學 5 則用完才開始試用」：從沒試用過的舊好友，下一次真的用到秘書就開始試用。
--    試用中教學還沒走完（free_used < 5）照樣記則數，五步教學停用前才走得下去；停用後這個數字沒有別的用途。
-- 3. 單次提醒：pico_events 新增 kind rm1_once（用 day＋time，sec-tick 送出後 archived = true）。

create or replace function public.tg_trial_start(p_user text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u pico.pico_users; tg_started boolean := false;
begin
  if p_user is null or p_user !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('started', false); end if;
  u := pico.pico_user(p_user);
  update pico.pico_users set trial_until = now() + interval '3 days'
    where line_user_id = p_user and trial_until is null
      and not exists (select 1 from public.line_oa_kit_subscriptions
                      where line_subject = p_user and status = 'active'
                        and paid_until >= (now() at time zone 'Asia/Taipei')::date)
    returning * into u;
  tg_started := found;
  if not tg_started then select * into u from pico.pico_users where line_user_id = p_user; end if;
  return jsonb_build_object('started', tg_started, 'trial_until', u.trial_until);
end;
$function$;
revoke all on function public.tg_trial_start(text) from public, anon, authenticated;
grant execute on function public.tg_trial_start(text) to service_role;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'pico_app') then
    revoke all on function public.tg_trial_start(text) from pico_app;
  end if;
end $$;
comment on function public.tg_trial_start(text) is '加好友就開始 3 天試用（每人一次，會員與試用過的人不動）';

alter table pico.pico_events drop constraint if exists pico_events_kind_check;
alter table pico.pico_events add constraint pico_events_kind_check
  check (kind in ('event','expense','todo','remind','memo','rm1_once'));
create index if not exists rm1_events_due on pico.pico_events (day, "time") where kind = 'rm1_once' and not archived;

CREATE OR REPLACE FUNCTION pico.pico_take(p_user text, p_commit boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u pico.pico_users; today date := (now() at time zone 'Asia/Taipei')::date;
  used int; kind text;
  month_twd constant numeric := 60;          -- 每月 AI 費用額度（新台幣）
  day_twd constant numeric := month_twd / 10; -- 每天最多用月額度的 1/10
  pico_week_twd constant numeric := 1;        -- 免費用戶每週 AI 費用額度（新台幣）
  twd_per_usd constant numeric := 32;
  day_start timestamptz := (today::timestamp) at time zone 'Asia/Taipei';
  month_start timestamptz := (date_trunc('month', today)::timestamp) at time zone 'Asia/Taipei';
  pico_week_start timestamptz := (date_trunc('week', today)::timestamp) at time zone 'Asia/Taipei';
  day_cost numeric; month_cost numeric; day_pct int; month_pct int; reason text;
  pico_week_cost numeric; pico_week_pct int;
begin
  u := pico.pico_user(p_user);
  select * into u from pico.pico_users where line_user_id = p_user for update;
  used := case when u.day = today then u.day_used else 0 end;
  if exists (select 1 from public.line_oa_kit_subscriptions
             where line_subject = p_user and status = 'active' and paid_until >= today) then kind := 'member';
  else
    -- 從沒試用過（加好友時還沒有這個規則的舊好友）：真的用到秘書就開始 3 天試用。
    if u.trial_until is null and p_commit then
      update pico.pico_users set trial_until = now() + interval '3 days'
        where line_user_id = p_user returning * into u;
    end if;
    if u.trial_until > now() then kind := 'trial'; else kind := 'free'; end if;
  end if;

  if kind = 'free' then
    -- 從沒試用過：放行，不看費用（這一則 commit 時就開始試用）。
    if u.trial_until is null then
      pico_week_pct := 100;
    else
      select coalesce(sum(usd), 0) * twd_per_usd into pico_week_cost
        from pico.pico_ai_usage
        where line_user_id = p_user and at >= greatest(pico_week_start, u.trial_until)
          and purpose not in ('backfill', 'embed');
      pico_week_pct := greatest(0, least(100, floor(100 - pico_week_cost / pico_week_twd * 100)))::int;
      if pico_week_cost >= pico_week_twd then
        return jsonb_build_object('allowed', false, 'kind', kind, 'left', 0, 'used', u.free_used,
          'reason', 'week', 'week_pct', 0);
      end if;
    end if;
  else
    select coalesce(sum(usd) filter (where at >= day_start), 0) * twd_per_usd,
           coalesce(sum(usd), 0) * twd_per_usd
      into day_cost, month_cost
      from pico.pico_ai_usage
      where line_user_id = p_user and at >= month_start and purpose not in ('backfill', 'embed');
    day_pct := greatest(0, least(100, floor(100 - day_cost / day_twd * 100)))::int;
    month_pct := greatest(0, least(100, floor(100 - month_cost / month_twd * 100)))::int;
    -- 試用只有 3 天，月額度不會用到；當作只看每日。
    if kind = 'trial' then month_pct := greatest(month_pct, day_pct); end if;
    reason := case when month_cost >= month_twd and kind = 'member' then 'month'
                   when day_cost >= day_twd then 'day' end;
    if reason is not null then
      return jsonb_build_object('allowed', false, 'kind', kind, 'left', 0, 'used', u.free_used,
        'reason', reason, 'day_pct', day_pct, 'month_pct', month_pct);
    end if;
  end if;
  if coalesce((select calls from pico.pico_budget where day = today), 0) >= 3000 then
    return jsonb_build_object('allowed', false, 'kind', 'busy', 'left', 1, 'used', u.free_used);
  end if;
  if p_commit then
    insert into pico.pico_budget (day, calls) values (today, 1)
      on conflict (day) do update set calls = pico.pico_budget.calls + 1;
    if kind = 'free' then
      -- 免費用戶仍記則數：教學第幾步靠它（used）。
      update pico.pico_users set free_used = free_used + 1 where line_user_id = p_user;
      u.free_used := u.free_used + 1;
    else
      -- 試用中教學還沒走完的，教學第幾步也要往前（used）。
      update pico.pico_users set day = today, day_used = used + 1,
        free_used = free_used + (case when kind = 'trial' and free_used < 5 then 1 else 0 end)
        where line_user_id = p_user returning * into u;
    end if;
  end if;
  if kind = 'free' then
    -- left 是本週剩的百分比（教學中是 100）。
    return jsonb_build_object('allowed', true, 'kind', kind, 'left', pico_week_pct, 'used', u.free_used,
      'week_pct', pico_week_pct);
  end if;
  -- 會員／試用：left 是今日剩的百分比（舊的呼叫端只看 left > 0）。
  return jsonb_build_object('allowed', true, 'kind', kind, 'left', day_pct, 'used', u.free_used,
    'day_pct', day_pct, 'month_pct', month_pct);
end;
$function$;

-- 皮可大腦的檢索結果把 rm1_once 標成「單次提醒」並帶日期（沒列到的種類會被當成記帳）。
-- 直接改現在的 pico_recall 定義，其他內容一個字都不動；已經改過就跳過。
do $$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'pico' and p.proname = 'pico_recall';
  if d is null or position('rm1_once' in d) > 0 then return; end if;
  n := replace(d, $q$when 'remind' then '每日提醒' else$q$, $q$when 'remind' then '每日提醒' when 'rm1_once' then '單次提醒' else$q$);
  n := replace(n, $q$v.kind in ('event','expense') then to_char(v.day$q$, $q$v.kind in ('event','expense','rm1_once') then to_char(v.day$q$);
  if (length(n) - length(replace(n, 'rm1_once', ''))) / length('rm1_once') <> 2 then
    raise exception 'pico_recall 的內容和預期不同，沒有改';
  end if;
  execute n;
end $$;

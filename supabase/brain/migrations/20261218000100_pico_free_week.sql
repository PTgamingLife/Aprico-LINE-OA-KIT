-- 皮可私訊不用呼叫：教學後每則私訊都直接給皮可（AI 回覆），唯一限制是每個人的額度。
-- 免費用戶（試用結束後）也改成 AI 費用額度：每週（台北時間週一起算）NT$1，不再算則數。
--   * 只算試用結束後的花費（教學與試用期間的費用不算進免費額度）。
--   * 教學 5 則照舊不扣（free_used < 5）；教學完、還沒開始試用的那一刻照舊放行（commit 時開始試用）。
--   * 回傳 left／week_pct = 本週剩的百分比，reason 'week' = 本週用完。
-- 會員／試用不變：每月 NT$60、每天最多 NT$6。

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
    -- 教學 5 則已用完、從沒試用過：真的要用秘書時（或免費則數已用完）開始 3 天試用。
    if u.trial_until is null and u.free_used >= 5 and (p_commit or u.free_used >= 15) then
      update pico.pico_users set trial_until = now() + interval '3 days'
        where line_user_id = p_user returning * into u;
    end if;
    if u.trial_until > now() then kind := 'trial'; else kind := 'free'; end if;
  end if;

  if kind = 'free' then
    -- 教學中（free_used < 5）或教學剛完、試用還沒開始：放行，不看費用。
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
      update pico.pico_users set day = today, day_used = used + 1 where line_user_id = p_user;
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

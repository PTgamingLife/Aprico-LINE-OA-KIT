-- 皮可試用改為免推薦，會員／試用改成「月費用額度」。
-- 1. 五步教學（前 5 則）結束後，第一次再用秘書就自動開始 3 天試用。每人只送一次（trial_until 從沒設定過才送）。
--    試用結束後回到免費，教學後的 10 則免費照舊按則數算。
-- 2. 會員與試用不再算則數，改算 AI 費用（pico.pico_ai_usage 的 usd × 匯率 32）：
--    每月（台北時間的日曆月）NT$60，每天最多用月額度的 1/10（NT$6）。超過就停到隔天／下個月。
--    回傳 day_pct／month_pct（今日剩、本月剩的百分比）給聊天室與會員中心顯示。
-- 3. 推薦 1 人的禮物光球改成「試用再加 3 天」：試用中就從到期日往後加，沒在試用就從現在起算。

-- 群組的 AI 回覆與群組整理也記進費用。
alter table pico.pico_ai_usage drop constraint if exists pico_ai_usage_purpose_check;
alter table pico.pico_ai_usage add constraint pico_ai_usage_purpose_check
  check (purpose in ('chat','question','record','organize','image','backfill','embed','group','group_digest'));

CREATE OR REPLACE FUNCTION pico.pico_take(p_user text, p_commit boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u pico.pico_users; today date := (now() at time zone 'Asia/Taipei')::date;
  used int; kind text; lim int; spent int;
  month_twd constant numeric := 60;          -- 每月 AI 費用額度（新台幣）
  day_twd constant numeric := month_twd / 10; -- 每天最多用月額度的 1/10
  twd_per_usd constant numeric := 32;
  day_start timestamptz := (today::timestamp) at time zone 'Asia/Taipei';
  month_start timestamptz := (date_trunc('month', today)::timestamp) at time zone 'Asia/Taipei';
  day_cost numeric; month_cost numeric; day_pct int; month_pct int; reason text;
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
    lim := 15; spent := u.free_used;
    if spent >= lim then return jsonb_build_object('allowed', false, 'kind', kind, 'left', 0, 'used', u.free_used); end if;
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
      update pico.pico_users set free_used = free_used + 1 where line_user_id = p_user;
      u.free_used := u.free_used + 1;
      spent := spent + 1;
    else
      update pico.pico_users set day = today, day_used = used + 1 where line_user_id = p_user;
    end if;
  end if;
  if kind = 'free' then
    return jsonb_build_object('allowed', true, 'kind', kind, 'left', lim - spent, 'used', u.free_used);
  end if;
  -- 會員／試用：left 是今日剩的百分比（舊的呼叫端只看 left > 0）。
  return jsonb_build_object('allowed', true, 'kind', kind, 'left', day_pct, 'used', u.free_used,
    'day_pct', day_pct, 'month_pct', month_pct);
end;
$function$;
revoke all on function pico.pico_take(p_user text, p_commit boolean) from public, anon, authenticated, pico_app;
grant execute on function pico.pico_take(p_user text, p_commit boolean) to service_role;

CREATE OR REPLACE FUNCTION pico.pico_gift(p_user text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u pico.pico_users;
begin
  u := pico.pico_user(p_user);
  update pico.pico_users
    set gift_opened_at = now(),
        trial_until = greatest(coalesce(trial_until, now()), now()) + interval '3 days'
    where line_user_id = p_user and refs >= 1 and gift_opened_at is null
    returning * into u;
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'trial_until', u.trial_until);
end;
$function$;
revoke all on function pico.pico_gift(p_user text) from public, anon, authenticated, pico_app;
grant execute on function pico.pico_gift(p_user text) to service_role;

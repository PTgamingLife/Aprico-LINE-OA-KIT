-- Aprico platform RPCs, copied from heart-cards; cron URLs now point at pcqdwmxlsvfsaofmzcrx.

CREATE OR REPLACE FUNCTION public.line_oa_kit_quota_period(p_subject text)
 RETURNS public.line_oa_kit_quota_periods
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  s public.line_oa_kit_subscriptions%rowtype;
  r public.line_oa_kit_quota_rates%rowtype;
  today date := (now() at time zone 'Asia/Taipei')::date;
  months integer;
  start date;
  made integer;
  p public.line_oa_kit_quota_periods%rowtype;
begin
  perform public.line_oa_kit_plan_now(p_subject);
  select * into s from public.line_oa_kit_subscriptions where line_subject = p_subject;
  if not found or s.status <> 'active' or s.paid_until < today then return null; end if;
  months := (extract(year from age(today, s.started_on)) * 12 + extract(month from age(today, s.started_on)))::integer;
  start := (s.started_on + make_interval(months => months))::date;
  select * into r from public.line_oa_kit_quota_rates order by version desc limit 1;
  insert into public.line_oa_kit_quota_periods (line_subject, period_start, limit_twd, grace_twd)
  values (p_subject, start,
          (case when s.plan = 'navigator' then r.navigator_price_twd else r.monthly_price_twd end) * r.cost_ratio,
          r.grace_price_twd * r.cost_ratio)
  on conflict (line_subject, period_start) do nothing;
  get diagnostics made = row_count;
  if made = 1 and s.keep_extra then
    update public.line_oa_kit_quota_periods
       set topup_twd = coalesce((
             select greatest(o.topup_twd - o.topup_used_twd, 0) from public.line_oa_kit_quota_periods o
              where o.line_subject = p_subject and o.period_start < start
              order by o.period_start desc limit 1), 0)
     where line_subject = p_subject and period_start = start;
  end if;
  select * into p from public.line_oa_kit_quota_periods
   where line_subject = p_subject and period_start = start for update;
  return p;
end;
$function$;
revoke all on function public.line_oa_kit_quota_period(p_subject text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_period(p_subject text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_quota_product_price(p_product text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_product when 'month' then 180 when 'year' then 1800
    when 'topup30' then 30 when 'topup50' then 50
    when 'navigator_month' then 990 when 'navigator_year' then 9900 end;
$function$;
revoke all on function public.line_oa_kit_quota_product_price(p_product text) from public;
grant execute on function public.line_oa_kit_quota_product_price(p_product text) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_quota_reserve(p_request text, p_project uuid, p_subject text, p_feature text, p_max_usd numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  p public.line_oa_kit_quota_periods%rowtype;
  r public.line_oa_kit_quota_rates%rowtype;
  need numeric; m numeric; g numeric; t numeric;
begin
  if p_request is null or length(p_request) > 160 or p_max_usd is null or p_max_usd <= 0 or p_max_usd > 0.30 then
    return jsonb_build_object('error', 'invalid_reservation');
  end if;
  if exists (select 1 from public.line_oa_kit_quota_usage where request_id = p_request) then
    return jsonb_build_object('error', 'points_request_exists');
  end if;
  p := public.line_oa_kit_quota_period(p_subject);
  if p.line_subject is null then return jsonb_build_object('error', 'points_plan_required'); end if;
  -- Serialize this owner's reservations, then cap bursts and daily volume.
  perform 1 from public.line_oa_kit_quota_periods
   where line_subject = p_subject and period_start = p.period_start for update;
  if (select count(*) from public.line_oa_kit_quota_usage
       where line_subject = p_subject and created_at > now() - interval '1 minute') >= 20
     or (select count(*) from public.line_oa_kit_quota_usage
       where line_subject = p_subject
         and created_at >= ((now() at time zone 'Asia/Taipei')::date)::timestamp at time zone 'Asia/Taipei') >= 500 then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  select * into r from public.line_oa_kit_quota_rates order by version desc limit 1;
  need := round(p_max_usd * r.usd_to_twd, 6);
  m := least(need, greatest(p.limit_twd - p.used_twd, 0));
  g := least(need - m, greatest(p.grace_twd - p.grace_used_twd, 0));
  t := least(need - m - g, greatest(p.topup_twd - p.topup_used_twd, 0));
  if m + g + t < need then return jsonb_build_object('error', 'points_insufficient'); end if;
  update public.line_oa_kit_quota_periods
     set used_twd = used_twd + m, grace_used_twd = grace_used_twd + g, topup_used_twd = topup_used_twd + t
   where line_subject = p_subject and period_start = p.period_start;
  insert into public.line_oa_kit_quota_usage
    (request_id, project_id, line_subject, period_start, feature, rate_version, held_monthly, held_grace, held_topup)
  values (p_request, p_project, p_subject, p.period_start, p_feature, r.version, m, g, t);
  return jsonb_build_object('reserved', need, 'bucket', case when t > 0 then 'topup' when g > 0 then 'grace' else 'monthly' end);
end;
$function$;
revoke all on function public.line_oa_kit_quota_reserve(p_request text, p_project uuid, p_subject text, p_feature text, p_max_usd numeric) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_reserve(p_request text, p_project uuid, p_subject text, p_feature text, p_max_usd numeric) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_quota_settle(p_request text, p_usage jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  u public.line_oa_kit_quota_usage%rowtype;
  rate numeric; cost numeric; refund numeric; back_t numeric; back_g numeric; back_m numeric;
  i bigint; c bigint; o bigint; p_in numeric; p_cached numeric; p_out numeric;
begin
  select * into u from public.line_oa_kit_quota_usage where request_id = p_request for update;
  if not found then raise exception 'unknown request'; end if;
  if u.used_twd is not null then return u.used_twd; end if;
  select usd_to_twd into rate from public.line_oa_kit_quota_rates where version = u.rate_version;
  if p_usage is null then
    cost := u.held_monthly + u.held_grace + u.held_topup; -- unknown outcome: keep the hold
  else
    case p_usage->>'model'
      when 'claude-sonnet-5-5' then p_in := 2.00; p_cached := 0.10; p_out := 10.00;
      when 'claude-opus-5-5' then p_in := 4.00; p_cached := 0.20; p_out := 20.00;
      when 'gpt-4.1-mini-2025-04-14' then p_in := 0.40; p_cached := 0.10; p_out := 1.60;
      else raise exception 'unsupported usage model';
    end case;
    i := (p_usage->>'inputTokens')::bigint; c := coalesce((p_usage->>'cachedTokens')::bigint, 0); o := (p_usage->>'outputTokens')::bigint;
    if i is null or o is null or c < 0 or c > i or o < 0 then raise exception 'invalid token usage'; end if;
    cost := round(((i - c) * p_in + c * p_cached + o * p_out) / 1000000 * rate, 6);
    if cost > u.held_monthly + u.held_grace + u.held_topup then raise exception 'usage exceeds reservation'; end if;
  end if;
  refund := u.held_monthly + u.held_grace + u.held_topup - cost;
  back_t := least(refund, u.held_topup); refund := refund - back_t;
  back_g := least(refund, u.held_grace); refund := refund - back_g;
  back_m := least(refund, u.held_monthly);
  update public.line_oa_kit_quota_periods
     set topup_used_twd = topup_used_twd - back_t, grace_used_twd = grace_used_twd - back_g, used_twd = used_twd - back_m
   where line_subject = u.line_subject and period_start = u.period_start;
  update public.line_oa_kit_quota_usage set used_twd = cost, usage = p_usage where request_id = p_request;
  return cost;
end;
$function$;
revoke all on function public.line_oa_kit_quota_settle(p_request text, p_usage jsonb) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_settle(p_request text, p_usage jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_quota_settle_usd(p_request text, p_usd numeric, p_usage jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  u public.line_oa_kit_quota_usage%rowtype;
  rate numeric; cost numeric; refund numeric; back_t numeric; back_g numeric; back_m numeric;
begin
  select * into u from public.line_oa_kit_quota_usage where request_id = p_request for update;
  if not found then raise exception 'unknown request'; end if;
  if u.used_twd is not null then return u.used_twd; end if;
  select usd_to_twd into rate from public.line_oa_kit_quota_rates where version = u.rate_version;
  if p_usd is null then
    cost := u.held_monthly + u.held_grace + u.held_topup;
  else
    if p_usd < 0 then raise exception 'invalid cost'; end if;
    cost := round(p_usd * rate, 6);
    if cost > u.held_monthly + u.held_grace + u.held_topup then raise exception 'usage exceeds reservation'; end if;
  end if;
  refund := u.held_monthly + u.held_grace + u.held_topup - cost;
  back_t := least(refund, u.held_topup); refund := refund - back_t;
  back_g := least(refund, u.held_grace); refund := refund - back_g;
  back_m := least(refund, u.held_monthly);
  update public.line_oa_kit_quota_periods
     set topup_used_twd = topup_used_twd - back_t, grace_used_twd = grace_used_twd - back_g, used_twd = used_twd - back_m
   where line_subject = u.line_subject and period_start = u.period_start;
  update public.line_oa_kit_quota_usage set used_twd = cost, usage = p_usage where request_id = p_request;
  return cost;
end;
$function$;
revoke all on function public.line_oa_kit_quota_settle_usd(p_request text, p_usd numeric, p_usage jsonb) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_settle_usd(p_request text, p_usd numeric, p_usage jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_quota_status(p_subject text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p public.line_oa_kit_quota_periods%rowtype; ratio numeric; s public.line_oa_kit_subscriptions%rowtype;
begin
  p := public.line_oa_kit_quota_period(p_subject);
  if p.line_subject is null then return jsonb_build_object('paid', false); end if;
  select cost_ratio into ratio from public.line_oa_kit_quota_rates order by version desc limit 1;
  select * into s from public.line_oa_kit_subscriptions where line_subject = p_subject;
  return jsonb_build_object(
    'paid', true,
    'plan', s.plan,
    'percentLeft', greatest(0, round(100 * (p.limit_twd - p.used_twd) / p.limit_twd))::integer,
    'extraTwdLeft', floor(greatest(0, (p.grace_twd - p.grace_used_twd) + (p.topup_twd - p.topup_used_twd)) / ratio)::integer,
    'paidUntil', s.paid_until)
    || case when s.plan = 'navigator' and s.next_plan is not null then jsonb_build_object('nextPlan', s.next_plan) else '{}'::jsonb end
    || case when s.plan = 'navigator' and s.navigator_until is not null then jsonb_build_object('navigatorUntil', s.navigator_until) else '{}'::jsonb end;
end;
$function$;
revoke all on function public.line_oa_kit_quota_status(p_subject text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_status(p_subject text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_quota_topup(p_subject text, p_price_twd integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p public.line_oa_kit_quota_periods%rowtype; ratio numeric;
begin
  if p_price_twd is null or p_price_twd < 1 or p_price_twd > 2000 then raise exception 'invalid top-up'; end if;
  p := public.line_oa_kit_quota_period(p_subject);
  if p.line_subject is null then return jsonb_build_object('error', 'points_plan_required'); end if;
  select cost_ratio into ratio from public.line_oa_kit_quota_rates order by version desc limit 1;
  update public.line_oa_kit_quota_periods set topup_twd = topup_twd + p_price_twd * ratio
   where line_subject = p_subject and period_start = p.period_start;
  return public.line_oa_kit_quota_status(p_subject);
end;
$function$;
revoke all on function public.line_oa_kit_quota_topup(p_subject text, p_price_twd integer) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_topup(p_subject text, p_price_twd integer) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_settle_payment(p_order uuid, p_subject text, p_transaction text, p_environment text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d public.line_oa_kit_payments;
begin
 select * into d from public.line_oa_kit_payments where id=p_order and line_subject=p_subject for update;
 if not found or d.transaction_id is null or d.transaction_id is distinct from p_transaction or d.environment is distinct from p_environment or d.status='cancelled' then return jsonb_build_object('error','mismatch'); end if;
 perform 1 from public.line_oa_kit_designs where id=d.project_id and line_subject=p_subject;
 if not found then return jsonb_build_object('error','not_owned'); end if;
 update public.line_oa_kit_payments set status=case when d.environment='production' then 'paid' else 'test_paid' end,paid_at=coalesce(paid_at,now()),updated_at=now() where id=d.id;
 -- Test payments must never grant production access. Atomic grant + receipt.
 if d.environment='production' then
  insert into public.line_oa_kit_build_access(project_id,line_subject,grant_method) values(d.project_id,p_subject,'line_pay') on conflict(project_id) do nothing;
 end if;
 return jsonb_build_object('ok',true,'unlocked',d.environment='production');
end;$function$;
revoke all on function public.line_oa_kit_settle_payment(p_order uuid, p_subject text, p_transaction text, p_environment text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_settle_payment(p_order uuid, p_subject text, p_transaction text, p_environment text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_subscription_extend(p_subject text, p_months integer, p_source text)
 RETURNS date
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare today date := (now() at time zone 'Asia/Taipei')::date; until date;
begin
  if p_months is null or p_months < 1 or p_months > 24 then raise exception 'invalid months'; end if;
  perform public.line_oa_kit_plan_now(p_subject);
  insert into public.line_oa_kit_subscriptions (line_subject, status, started_on, paid_until, source)
  values (p_subject, 'active', today, (today + make_interval(months => p_months))::date, p_source)
  on conflict (line_subject) do update
    set status = 'active',
        plan = case when public.line_oa_kit_subscriptions.paid_until < today then 'secretary'
                    else public.line_oa_kit_subscriptions.plan end,
        next_plan = case when public.line_oa_kit_subscriptions.paid_until < today then null
                         else public.line_oa_kit_subscriptions.next_plan end,
        started_on = case when public.line_oa_kit_subscriptions.paid_until < today
                           and public.line_oa_kit_subscriptions.plan = 'navigator' then today
                          else public.line_oa_kit_subscriptions.started_on end,
        paid_until = (greatest(public.line_oa_kit_subscriptions.paid_until, today) + make_interval(months => p_months))::date,
        source = excluded.source, updated_at = now()
  returning paid_until into until;
  return until;
end;
$function$;
revoke all on function public.line_oa_kit_subscription_extend(p_subject text, p_months integer, p_source text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_subscription_extend(p_subject text, p_months integer, p_source text) to service_role;


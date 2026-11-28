-- 領航者版訂閱 (NT$990 a month, NT$9,900 a year). It includes the 秘書版, and the owner's
-- two official accounts share one quota: quota was already kept per owner (line_subject).
--   monthly limit = navigator price * cost ratio (990 * 0.2 = NT$198 of API cost)
--   upgrading turns what is left of the 秘書版 into extra quota: the unused share of this
--   month (30% left -> NT$54) plus NT$180 for every whole month already paid for
--   extra quota of anyone who has been on the 領航者版 is carried into the next month instead
--   of ending, also after they go back to the 秘書版 (keep_extra)
--   「下個月改為秘書版月費」: next_plan marks the wish; the renewal reminder then asks for the
--   秘書版 fee. Paying it early keeps the 領航者版 until navigator_until and adds 秘書版 months after.
--   加值碼 are 秘書版 only; a 領航者版 code is a separate code (promo plan = 'navigator').
-- Every table and function stays service_role only.

alter table public.line_oa_kit_quota_rates
  add column if not exists navigator_price_twd integer not null default 990 check (navigator_price_twd > 0);

alter table public.line_oa_kit_subscriptions
  add column if not exists plan text not null default 'secretary' check (plan in ('secretary', 'navigator')),
  add column if not exists next_plan text check (next_plan in ('secretary')),
  add column if not exists navigator_until date,
  add column if not exists keep_extra boolean not null default false;

alter table public.line_oa_kit_promo_codes
  add column if not exists plan text not null default 'secretary' check (plan in ('secretary', 'navigator'));

-- The 領航者版 ended on navigator_until and 秘書版 months were already paid: make it so.
create or replace function public.line_oa_kit_plan_now(p_subject text)
returns void language sql security invoker set search_path = '' as $$
  update public.line_oa_kit_subscriptions
     set plan = 'secretary', next_plan = null, navigator_until = null, updated_at = now()
   where line_subject = p_subject and plan = 'navigator' and navigator_until is not null
     and navigator_until <= (now() at time zone 'Asia/Taipei')::date;
$$;

alter table public.line_oa_kit_quota_orders drop constraint if exists line_oa_kit_quota_orders_product_check;
alter table public.line_oa_kit_quota_orders add constraint line_oa_kit_quota_orders_product_check
  check (product in ('month', 'year', 'topup30', 'topup50', 'navigator_month', 'navigator_year'));

create or replace function public.line_oa_kit_quota_product_price(p_product text)
returns integer language sql immutable set search_path = '' as $$
  select case p_product when 'month' then 180 when 'year' then 1800
    when 'topup30' then 30 when 'topup50' then 50
    when 'navigator_month' then 990 when 'navigator_year' then 9900 end;
$$;

-- The current period. A 領航者版 period has the larger limit and starts with the extra quota
-- that was left at the end of the period before it.
create or replace function public.line_oa_kit_quota_period(p_subject text)
returns public.line_oa_kit_quota_periods language plpgsql security invoker set search_path = '' as $$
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
$$;

create or replace function public.line_oa_kit_quota_status(p_subject text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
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
$$;

-- What upgrading now would turn into extra quota, in sale-price NT$ (shown before payment).
-- monthsLeft counts whole months already paid for after the current one.
create or replace function public.line_oa_kit_navigator_quote(p_subject text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  s public.line_oa_kit_subscriptions%rowtype;
  r public.line_oa_kit_quota_rates%rowtype;
  p public.line_oa_kit_quota_periods%rowtype;
  after date; left_months integer; this_month numeric;
begin
  p := public.line_oa_kit_quota_period(p_subject);
  select * into s from public.line_oa_kit_subscriptions where line_subject = p_subject;
  if p.line_subject is null then return jsonb_build_object('plan', 'none', 'creditTwd', 0); end if;
  if s.plan = 'navigator' then
    return jsonb_build_object('plan', 'navigator', 'creditTwd', 0, 'paidUntil', s.paid_until);
  end if;
  select * into r from public.line_oa_kit_quota_rates order by version desc limit 1;
  after := (p.period_start + interval '1 month')::date;
  left_months := greatest(0,
    (extract(year from age(s.paid_until, after)) * 12 + extract(month from age(s.paid_until, after)))::integer);
  this_month := greatest(p.limit_twd - p.used_twd, 0) / r.cost_ratio;
  return jsonb_build_object(
    'plan', 'secretary',
    'percentLeft', greatest(0, round(100 * (p.limit_twd - p.used_twd) / p.limit_twd))::integer,
    'monthTwd', floor(this_month)::integer,
    'monthsLeft', left_months,
    'monthsTwd', left_months * r.monthly_price_twd,
    'creditTwd', floor(this_month)::integer + left_months * r.monthly_price_twd,
    'paidUntil', s.paid_until);
end;
$$;

-- Start or extend the 領航者版. A first purchase (or one after it ran out) starts a new month
-- today; what is left of the 秘書版, and any extra quota already there, moves into it.
create or replace function public.line_oa_kit_navigator_extend(p_subject text, p_months integer, p_source text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  s public.line_oa_kit_subscriptions%rowtype;
  r public.line_oa_kit_quota_rates%rowtype;
  p public.line_oa_kit_quota_periods%rowtype;
  today date := (now() at time zone 'Asia/Taipei')::date;
  q jsonb; until date; credit numeric := 0; carried numeric := 0;
begin
  if p_months is null or p_months < 1 or p_months > 24 then raise exception 'invalid months'; end if;
  perform public.line_oa_kit_plan_now(p_subject);
  select * into r from public.line_oa_kit_quota_rates order by version desc limit 1;
  select * into s from public.line_oa_kit_subscriptions where line_subject = p_subject for update;
  if found and s.plan = 'navigator' and s.status = 'active' and s.paid_until >= today then
    -- Renewing: more 領航者版 months. 秘書版 months already paid for move back behind them;
    -- otherwise a wish to change next month is dropped, since they just renewed.
    update public.line_oa_kit_subscriptions
       set paid_until = (paid_until + make_interval(months => p_months))::date,
           navigator_until = (navigator_until + make_interval(months => p_months))::date,
           next_plan = case when navigator_until is null then null else next_plan end,
           keep_extra = true,
           source = p_source, updated_at = now()
     where line_subject = p_subject returning paid_until into until;
    return jsonb_build_object('plan', 'navigator', 'paidUntil', until, 'creditTwd', 0);
  end if;
  q := public.line_oa_kit_navigator_quote(p_subject);
  if q->>'plan' = 'secretary' then
    p := public.line_oa_kit_quota_period(p_subject);
    carried := greatest(p.topup_twd - p.topup_used_twd, 0);
    if p.period_start = today then
      -- Subscribed today: the same row becomes the 領航者版 month, so only later months convert.
      credit := (q->>'monthsTwd')::numeric * r.cost_ratio;
    else
      credit := greatest(p.limit_twd - p.used_twd, 0) + (q->>'monthsTwd')::numeric * r.cost_ratio;
    end if;
  elsif s.plan = 'navigator' then
    -- Back after the 領航者版 ran out: the extra quota left at that time is still theirs.
    select greatest(o.topup_twd - o.topup_used_twd, 0) into carried from public.line_oa_kit_quota_periods o
     where o.line_subject = p_subject and o.period_start < today order by o.period_start desc limit 1;
    carried := coalesce(carried, 0);
  end if;
  until := (today + make_interval(months => p_months))::date;
  insert into public.line_oa_kit_subscriptions (line_subject, status, started_on, paid_until, source, plan, keep_extra)
  values (p_subject, 'active', today, until, p_source, 'navigator', true)
  on conflict (line_subject) do update
    set status = 'active', started_on = today, paid_until = excluded.paid_until,
        source = excluded.source, plan = 'navigator', next_plan = null, navigator_until = null,
        keep_extra = true, updated_at = now();
  insert into public.line_oa_kit_quota_periods (line_subject, period_start, limit_twd, grace_twd, topup_twd)
  values (p_subject, today, r.navigator_price_twd * r.cost_ratio, r.grace_price_twd * r.cost_ratio, carried + credit)
  on conflict (line_subject, period_start) do update
    set limit_twd = excluded.limit_twd,
        topup_twd = public.line_oa_kit_quota_periods.topup_twd + credit;
  return jsonb_build_object('plan', 'navigator', 'paidUntil', until,
    'creditTwd', floor(credit / r.cost_ratio)::integer);
end;
$$;

-- 秘書版 months (payment, 加值碼, legacy). When the 領航者版 has run out, this puts the owner
-- back on the 秘書版 from today. While it is active the months simply add to it; the order
-- settle below never sends a 秘書版 payment here in that case.
create or replace function public.line_oa_kit_subscription_extend(p_subject text, p_months integer, p_source text)
returns date language plpgsql security invoker set search_path = '' as $$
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
$$;

create or replace function public.line_oa_kit_quota_order_settle(p_order uuid, p_subject text, p_transaction text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  o public.line_oa_kit_quota_orders%rowtype; result jsonb;
  s public.line_oa_kit_subscriptions%rowtype;
  today date := (now() at time zone 'Asia/Taipei')::date; navigator boolean; until date;
begin
  select * into o from public.line_oa_kit_quota_orders
   where id = p_order and line_subject = p_subject for update;
  if not found then return jsonb_build_object('error', 'order_not_found'); end if;
  if o.status in ('paid', 'test_paid') then return jsonb_build_object('status', o.status, 'already', true); end if;
  if o.status not in ('pending', 'confirming') or o.transaction_id is distinct from p_transaction then
    return jsonb_build_object('error', 'order_state');
  end if;
  if o.environment <> 'production' then
    update public.line_oa_kit_quota_orders set status = 'test_paid', settled_at = now(), updated_at = now() where id = o.id;
    return jsonb_build_object('status', 'test_paid');
  end if;
  perform public.line_oa_kit_plan_now(p_subject);
  select * into s from public.line_oa_kit_subscriptions where line_subject = p_subject for update;
  navigator := found and s.plan = 'navigator' and s.status = 'active' and s.paid_until >= today;
  if o.product = 'navigator_month' then
    result := public.line_oa_kit_navigator_extend(p_subject, 1, 'linepay');
  elsif o.product = 'navigator_year' then
    result := public.line_oa_kit_navigator_extend(p_subject, 12, 'linepay');
  elsif o.product in ('month', 'year') and navigator and s.next_plan = 'secretary' then
    -- 「下個月改為秘書版月費」 paid early: the 領航者版 runs to its end, 秘書版 months follow.
    update public.line_oa_kit_subscriptions
       set navigator_until = coalesce(navigator_until, paid_until),
           paid_until = (paid_until + make_interval(months => case o.product when 'year' then 12 else 1 end))::date,
           updated_at = now()
     where line_subject = p_subject returning paid_until into until;
    result := jsonb_build_object('paidUntil', until);
  elsif o.product in ('month', 'year') and navigator then
    -- Any other 秘書版 payment while the 領航者版 is active: keep its value as extra quota.
    result := public.line_oa_kit_quota_topup(p_subject, o.amount);
    if result ? 'error' then return result; end if;
  elsif o.product = 'month' then
    result := jsonb_build_object('paidUntil', public.line_oa_kit_subscription_extend(p_subject, 1, 'linepay'));
  elsif o.product = 'year' then
    result := jsonb_build_object('paidUntil', public.line_oa_kit_subscription_extend(p_subject, 12, 'linepay'));
  else
    result := public.line_oa_kit_quota_topup(p_subject, o.amount);
    if result ? 'error' then return result; end if;
  end if;
  update public.line_oa_kit_quota_orders set status = 'paid', settled_at = now(), updated_at = now() where id = o.id;
  return result || jsonb_build_object('status', 'paid');
end;
$$;

-- A top-up may now be as large as a yearly 秘書版 payment (see the settle above).
create or replace function public.line_oa_kit_quota_topup(p_subject text, p_price_twd integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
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
$$;

revoke all on function public.line_oa_kit_navigator_quote(text), public.line_oa_kit_navigator_extend(text, integer, text)
  from public, anon, authenticated;
grant execute on function public.line_oa_kit_navigator_quote(text), public.line_oa_kit_navigator_extend(text, integer, text)
  to service_role;

-- 「下個月改為秘書版月費」 and its undo (p_plan = 'navigator'). Once 秘書版 months are paid for,
-- the change stays; renewing the 領航者版 then simply moves it later.
create or replace function public.line_oa_kit_navigator_next(p_subject text, p_plan text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare s public.line_oa_kit_subscriptions%rowtype; today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if p_plan is null or p_plan not in ('secretary', 'navigator') then return jsonb_build_object('error', 'invalid_plan'); end if;
  perform public.line_oa_kit_plan_now(p_subject);
  select * into s from public.line_oa_kit_subscriptions where line_subject = p_subject for update;
  if not found or s.plan <> 'navigator' or s.status <> 'active' or s.paid_until < today then
    return jsonb_build_object('error', 'not_navigator');
  end if;
  if p_plan = 'navigator' and s.navigator_until is not null then return jsonb_build_object('error', 'switch_paid'); end if;
  update public.line_oa_kit_subscriptions
     set next_plan = case when p_plan = 'secretary' then 'secretary' end, updated_at = now()
   where line_subject = p_subject;
  return public.line_oa_kit_quota_status(p_subject);
end;
$$;

-- 加值碼: a 秘書版 code is refused for a 領航者版 member; a 領航者版 code gives 領航者版 months.
create or replace function public.line_oa_kit_promo_redeem(p_subject text, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.line_oa_kit_promo_codes; today date := (now() at time zone 'Asia/Taipei')::date;
  h text := encode(extensions.digest(lower(trim(coalesce(p_code, ''))), 'sha256'), 'hex'); until date; given jsonb;
begin
  if p_subject !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('error', 'unknown'); end if;
  if coalesce((select tries from public.line_oa_kit_promo_tries where line_subject = p_subject and day = today), 0) >= 10 then
    return jsonb_build_object('error', 'too_many');
  end if;
  select * into c from public.line_oa_kit_promo_codes where code_hash = h for update;
  if not found then
    insert into public.line_oa_kit_promo_tries (line_subject, day, tries) values (p_subject, today, 1)
      on conflict (line_subject, day) do update set tries = public.line_oa_kit_promo_tries.tries + 1;
    return jsonb_build_object('error', 'unknown');
  end if;
  if now() > c.valid_until then return jsonb_build_object('error', 'expired'); end if;
  if exists (select 1 from public.line_oa_kit_promo_uses where code_hash = h and line_subject = p_subject) then
    return jsonb_build_object('error', 'already');
  end if;
  if (select count(*) from public.line_oa_kit_promo_uses where code_hash = h) >= c.max_uses then
    return jsonb_build_object('error', 'full');
  end if;
  perform public.line_oa_kit_plan_now(p_subject);
  if c.plan = 'secretary' and exists (select 1 from public.line_oa_kit_subscriptions
       where line_subject = p_subject and plan = 'navigator' and status = 'active' and paid_until >= today) then
    return jsonb_build_object('error', 'navigator_member');
  end if;
  insert into public.line_oa_kit_promo_uses (code_hash, line_subject) values (h, p_subject);
  if c.plan = 'navigator' then
    given := public.line_oa_kit_navigator_extend(p_subject, c.months, 'manual');
    return given || jsonb_build_object('ok', true, 'months', c.months);
  end if;
  until := public.line_oa_kit_subscription_extend(p_subject, c.months, 'manual');
  return jsonb_build_object('ok', true, 'months', c.months, 'paidUntil', until, 'plan', 'secretary');
end;
$$;

-- Reminders now say which fee is due: 'navigator', 'switch' (領航者版 ending, 秘書版 chosen
-- for next month) or 'secretary'.
drop function if exists public.line_oa_kit_billing_due();
create function public.line_oa_kit_billing_due()
returns table (line_subject text, paid_until date, kind text, plan text)
language sql stable set search_path = '' as $$
  with today as (select (now() at time zone 'Asia/Taipei')::date as d)
  select s.line_subject, s.paid_until, k.kind,
         case when s.plan = 'navigator' and s.navigator_until is null
              then case when s.next_plan = 'secretary' then 'switch' else 'navigator' end
              else 'secretary' end
    from public.line_oa_kit_subscriptions s, today,
         lateral (values ('soon', s.paid_until - 3), ('due', s.paid_until)) as k(kind, on_day)
   where s.status = 'active' and k.on_day = today.d
     and not exists (select 1 from public.line_oa_kit_billing_reminders r
                      where r.line_subject = s.line_subject and r.paid_until = s.paid_until and r.kind = k.kind);
$$;

revoke all on function public.line_oa_kit_plan_now(text), public.line_oa_kit_navigator_next(text, text),
  public.line_oa_kit_promo_redeem(text, text), public.line_oa_kit_billing_due() from public, anon, authenticated;
grant execute on function public.line_oa_kit_plan_now(text), public.line_oa_kit_navigator_next(text, text),
  public.line_oa_kit_promo_redeem(text, text), public.line_oa_kit_billing_due() to service_role;

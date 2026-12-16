-- 語音轉短影音：每位會員每月 5 支（程式常數 SV_MONTH），超過可用 LINE Pay 加購 1 支 NT$19。
-- 加購的不會過期；用到加購額度的影片標 extra = true，失敗的不算（可再做一次）。

alter table public.line_oa_kit_quota_orders drop constraint if exists line_oa_kit_quota_orders_product_check;
alter table public.line_oa_kit_quota_orders add constraint line_oa_kit_quota_orders_product_check
  check (product = any (array['month','year','topup30','topup50','navigator_month','navigator_year','sv_extra']));

alter table public.line_oa_kit_sv_jobs add column if not exists extra boolean not null default false;

-- 每筆付款成功的加購訂單一列（一支）。
create table if not exists public.line_oa_kit_sv_extras (
  order_id uuid primary key references public.line_oa_kit_quota_orders(id),
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  created_at timestamptz not null default now()
);
create index if not exists line_oa_kit_sv_extras_user on public.line_oa_kit_sv_extras (line_user_id);
alter table public.line_oa_kit_sv_extras enable row level security;
revoke all on public.line_oa_kit_sv_extras from public, anon, authenticated;
grant select, insert on public.line_oa_kit_sv_extras to service_role;

-- 結帳：照舊，只多一個 sv_extra 分支（記一支加購，不動訂閱與額度）。
CREATE OR REPLACE FUNCTION public.line_oa_kit_quota_order_settle(p_order uuid, p_subject text, p_transaction text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  if o.product = 'sv_extra' then
    insert into public.line_oa_kit_sv_extras (order_id, line_user_id) values (o.id, p_subject) on conflict do nothing;
    update public.line_oa_kit_quota_orders set status = 'paid', settled_at = now(), updated_at = now() where id = o.id;
    return jsonb_build_object('svExtra', 1, 'status', 'paid');
  end if;
  perform public.line_oa_kit_plan_now(p_subject);
  select * into s from public.line_oa_kit_subscriptions where line_subject = p_subject for update;
  navigator := found and s.plan = 'navigator' and s.status = 'active' and s.paid_until >= today;
  if o.product = 'navigator_month' then
    result := public.line_oa_kit_navigator_extend(p_subject, 1, 'linepay');
  elsif o.product = 'navigator_year' then
    result := public.line_oa_kit_navigator_extend(p_subject, 12, 'linepay');
  elsif o.product in ('month', 'year') and navigator and s.next_plan = 'secretary' then
    update public.line_oa_kit_subscriptions
       set navigator_until = coalesce(navigator_until, paid_until),
           paid_until = (paid_until + make_interval(months => case o.product when 'year' then 12 else 1 end))::date,
           updated_at = now()
     where line_subject = p_subject returning paid_until into until;
    result := jsonb_build_object('paidUntil', until);
  elsif o.product in ('month', 'year') and navigator then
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
$function$;
revoke all on function public.line_oa_kit_quota_order_settle(uuid, text, text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_order_settle(uuid, text, text) to service_role;

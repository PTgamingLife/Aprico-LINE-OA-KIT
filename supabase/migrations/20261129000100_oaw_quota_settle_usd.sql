-- 每日關心「早晨語音」: speech is billed by the length of the audio, not by tokens, so the
-- function passes the cost in US dollars. Same rules as line_oa_kit_quota_settle: the charge
-- can never exceed what was held, and an unknown outcome (null) keeps the hold.
create or replace function public.line_oa_kit_quota_settle_usd(p_request text, p_usd numeric, p_usage jsonb)
returns numeric language plpgsql security invoker set search_path = '' as $$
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
$$;
revoke all on function public.line_oa_kit_quota_settle_usd(text, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_settle_usd(text, numeric, jsonb) to service_role;

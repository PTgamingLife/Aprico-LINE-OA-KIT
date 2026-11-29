-- 光球設定 (the /orb route) moves one model up, to Claude Opus 5.5
-- ($4 in / $0.20 cached / $20 out per 1M tokens). Thinking is billed as output, so one call
-- may hold up to US$0.30 (was 0.10). Everything else is unchanged; every other call stays on
-- Claude Sonnet 5.5. Apply this BEFORE deploying the function that uses the new model.
create or replace function public.line_oa_kit_quota_reserve(
  p_request text, p_project uuid, p_subject text, p_feature text, p_max_usd numeric)
returns jsonb language plpgsql security invoker set search_path = '' as $$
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
$$;
revoke all on function public.line_oa_kit_quota_reserve(text, uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_reserve(text, uuid, text, text, numeric) to service_role;

create or replace function public.line_oa_kit_quota_settle(p_request text, p_usage jsonb)
returns numeric language plpgsql security invoker set search_path = '' as $$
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
$$;
revoke all on function public.line_oa_kit_quota_settle(text, jsonb) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_settle(text, jsonb) to service_role;

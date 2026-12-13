-- Aprico platform RPCs, copied from heart-cards; cron URLs now point at pcqdwmxlsvfsaofmzcrx.

CREATE OR REPLACE FUNCTION public.line_oa_kit_finish_trial_v2(p_subject text, p_operation uuid, p_menu text, p_version uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 update public.line_oa_kit_trials set project_id=pending_project,revision=pending_revision,config=pending_config,menu_id=p_menu,version=p_version,active=true,menu_mode=pending_mode,operation_id=null,lease_until=null,pending_project=null,pending_revision=null,pending_config=null,pending_mode=null,updated_at=now() where line_subject=p_subject and operation_id=p_operation;
 return found;
end;$function$;
revoke all on function public.line_oa_kit_finish_trial_v2(p_subject text, p_operation uuid, p_menu text, p_version uuid) from public, anon, authenticated;
grant execute on function public.line_oa_kit_finish_trial_v2(p_subject text, p_operation uuid, p_menu text, p_version uuid) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_github_begin(p_project uuid, p_subject text, p_hash text, p_verifier text, p_browser_hash text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare result uuid;
begin
 perform 1 from public.line_oa_kit_designs where id=p_project and line_subject=p_subject for update;
 if not found then raise exception 'project_not_owned'; end if;
 if (select count(*) from public.line_oa_kit_github_flows where project_id=p_project and line_subject=p_subject and created_at>now()-interval '15 minutes')>=6 then raise exception 'connection_rate_limited'; end if;
 delete from public.line_oa_kit_github_flows where project_id=p_project and expires_at<now();
 insert into public.line_oa_kit_github_flows(project_id,line_subject,state_hash,verifier,browser_hash) values(p_project,p_subject,p_hash,p_verifier,p_browser_hash) returning id into result;
 return result;
end; $function$;
revoke all on function public.line_oa_kit_github_begin(p_project uuid, p_subject text, p_hash text, p_verifier text, p_browser_hash text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_github_begin(p_project uuid, p_subject text, p_hash text, p_verifier text, p_browser_hash text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_github_bind(p_project uuid, p_subject text, p_flow uuid, p_repository bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare f public.line_oa_kit_github_flows; choice jsonb;
begin
 perform 1 from public.line_oa_kit_designs where id=p_project and line_subject=p_subject for update;
 if not found then return false; end if;
 select * into f from public.line_oa_kit_github_flows where id=p_flow and project_id=p_project and line_subject=p_subject and status='ready' and expires_at>now() for update;
 if not found then return false; end if;
 select v into choice from jsonb_array_elements(f.choices) v where (v->>'repositoryId')::bigint=p_repository limit 1;
 if choice is null then return false; end if;
 insert into public.line_oa_kit_github_connections(project_id,line_subject,installation_id,repository_id,github_user_id,login,full_name)
 values(p_project,p_subject,(choice->>'installationId')::bigint,p_repository,f.github_user_id,f.login,choice->>'fullName')
 on conflict(project_id) do update set line_subject=excluded.line_subject,installation_id=excluded.installation_id,repository_id=excluded.repository_id,github_user_id=excluded.github_user_id,login=excluded.login,full_name=excluded.full_name,verified_at=now(),revoked_at=null;
 update public.line_oa_kit_github_flows set status='used',choices='[]',verifier='' where id=f.id;
 return true;
end; $function$;
revoke all on function public.line_oa_kit_github_bind(p_project uuid, p_subject text, p_flow uuid, p_repository bigint) from public, anon, authenticated;
grant execute on function public.line_oa_kit_github_bind(p_project uuid, p_subject text, p_flow uuid, p_repository bigint) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_intro_begin(p_id uuid, p_key uuid, p_checks jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare j public.line_oa_kit_intro_jobs; needed integer;
begin
 perform pg_catalog.pg_advisory_xact_lock(103001,228);
 select * into j from public.line_oa_kit_intro_jobs where id=p_id for update;
 if not found or j.status<>'preflight' or j.claim_key is distinct from p_key or j.expires_at<=now() or p_checks->>'basicId' is distinct from '@228srwlt' or not exists(select 1 from public.line_oa_kit_intro_control where id and enabled) then return false; end if;
 if j.kind='push' and not exists(select 1 from public.line_oa_kit_intro_members where subject=j.subject and active) then update public.line_oa_kit_intro_jobs set status='cancelled',error_code='unfollowed' where id=p_id; return false; end if;
 needed:=greatest(1,(p_checks->>'estimatedMessages')::integer);
 if not coalesce((p_checks->>'unlimited')::boolean,false) and ((p_checks->>'remaining') is null or (p_checks->>'remaining')::integer < needed+coalesce((select sum(greatest(1,(checks->>'estimatedMessages')::integer)) from public.line_oa_kit_intro_jobs where status='sending'),0)) then
  update public.line_oa_kit_intro_jobs set status='pending',claim_key=null,next_attempt_at=now()+interval '15 minutes',error_code='quota_reserved' where id=p_id; return false;
 end if;
 if j.kind='broadcast' and (exists(select 1 from public.line_oa_kit_intro_jobs where kind='broadcast' and send_started_at>now()-interval '1 minute') or exists(select 1 from public.line_oa_kit_broadcasts where send_started_at>now()-interval '1 minute')) then
  update public.line_oa_kit_intro_jobs set status='pending',claim_key=null,next_attempt_at=now()+interval '1 minute',error_code='send_too_soon' where id=p_id; return false;
 end if;
 update public.line_oa_kit_intro_jobs set status='sending',send_started_at=now(),checks=p_checks where id=p_id;
 return true;
end; $function$;
revoke all on function public.line_oa_kit_intro_begin(p_id uuid, p_key uuid, p_checks jsonb) from public, anon, authenticated;
grant execute on function public.line_oa_kit_intro_begin(p_id uuid, p_key uuid, p_checks jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_intro_claim(p_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare j public.line_oa_kit_intro_jobs;
begin
 if not exists(select 1 from public.line_oa_kit_intro_control where id and enabled) then return '{}'::jsonb; end if;
 -- A crashed sender is uncertain, never automatically sent again.
 update public.line_oa_kit_intro_jobs set status='unknown',error_code='sender_interrupted' where status='sending' and send_started_at<now()-interval '3 minutes';
 update public.line_oa_kit_intro_jobs set status='pending',claim_key=null,error_code='preflight_interrupted' where status='preflight' and claimed_at<now()-interval '3 minutes';
 update public.line_oa_kit_intro_jobs set status='expired',error_code='send_window_expired' where status='pending' and expires_at<=now();
 select * into j from public.line_oa_kit_intro_jobs q where q.status='pending' and q.scheduled_at<=now() and q.next_attempt_at<=now() and q.expires_at>now() and (p_id is null or q.id=p_id)
 and (q.kind='broadcast' or exists(select 1 from public.line_oa_kit_intro_members m where m.subject=q.subject and m.active))
 and (q.depends_on is null or exists(select 1 from public.line_oa_kit_intro_jobs d where d.id=q.depends_on and d.status='accepted'))
 order by q.scheduled_at,q.id for update skip locked limit 1;
 if not found then return '{}'::jsonb; end if;
 update public.line_oa_kit_intro_jobs set status='preflight',claim_key=gen_random_uuid(),claimed_at=now(),attempts=attempts+1 where id=j.id returning * into j;
 return to_jsonb(j);
end; $function$;
revoke all on function public.line_oa_kit_intro_claim(p_id uuid) from public, anon, authenticated;
grant execute on function public.line_oa_kit_intro_claim(p_id uuid) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_intro_finish(p_id uuid, p_key uuid, p_status text, p_error text DEFAULT NULL::text, p_request text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare j public.line_oa_kit_intro_jobs;
begin
 select * into j from public.line_oa_kit_intro_jobs where id=p_id for update;
 if not found or j.claim_key is distinct from p_key then return false; end if;
 if p_error is not null and p_error !~ '^[a-z0-9_]{1,60}$' then return false; end if;
 if j.status='preflight' and p_status in ('defer','blocked') then
  update public.line_oa_kit_intro_jobs set status=case when p_status='blocked' or attempts>=6 then 'blocked' else 'pending' end,next_attempt_at=now()+interval '15 minutes',claim_key=null,error_code=p_error where id=p_id; return true;
 end if;
 if j.status<>'sending' or p_status not in ('accepted','failed','unknown') then return false; end if;
 update public.line_oa_kit_intro_jobs set status=p_status,error_code=p_error,request_id=left(p_request,100),accepted_at=case when p_status='accepted' then now() else null end where id=p_id;
 if p_status='accepted' and j.kind='push' and j.card=1 then
  update public.line_oa_kit_intro_jobs set scheduled_at=now()+interval '24 hours',expires_at=now()+interval '72 hours' where depends_on=p_id and status='pending';
 end if;
 return true;
end; $function$;
revoke all on function public.line_oa_kit_intro_finish(p_id uuid, p_key uuid, p_status text, p_error text, p_request text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_intro_finish(p_id uuid, p_key uuid, p_status text, p_error text, p_request text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_intro_follow(p_subject text, p_event text, p_type text, p_at timestamp with time zone, p_unblocked boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.line_oa_kit_intro_control; first_id uuid; was_known boolean;
begin
 if p_subject is null or p_subject !~ '^U[0-9a-f]{32}$' or p_event is null or length(p_event) not between 1 and 100 or p_type not in ('follow','unfollow') or p_at is null or p_at>now()+interval '5 minutes' or p_at<now()-interval '24 hours' then return '{}'::jsonb; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_subject,103001));
 if p_type='unfollow' then
  update public.line_oa_kit_intro_members set active=false,updated_at=now() where subject=p_subject and updated_at<=p_at;
  update public.line_oa_kit_intro_jobs set status='cancelled',error_code='unfollowed' where subject=p_subject and status in ('pending','preflight') and not exists(select 1 from public.line_oa_kit_intro_members m where m.subject=p_subject and m.active);
  return '{}'::jsonb;
 end if;
 select * into c from public.line_oa_kit_intro_control where id;
 if not found or not c.enabled or not c.welcome_enabled or c.enabled_at is null or p_at<c.enabled_at then return '{}'::jsonb; end if;
 select exists(select 1 from public.line_oa_kit_intro_members where subject=p_subject) into was_known;
 if was_known then
  update public.line_oa_kit_intro_members set active=true,updated_at=p_at where subject=p_subject and updated_at<=p_at;
  return '{}'::jsonb; -- Replays/unblocks never restart a completed welcome sequence.
 end if;
 -- Unblocking an old friend is not a new subscription.
 if p_unblocked then return '{}'::jsonb; end if;
 insert into public.line_oa_kit_intro_members(subject,first_event_id,followed_at,updated_at) values(p_subject,p_event,p_at,p_at) on conflict do nothing;
 if not found then return '{}'::jsonb; end if;
 insert into public.line_oa_kit_intro_jobs(dedupe_key,kind,subject,card,config,scheduled_at,expires_at)
 values('welcome:'||p_subject||':1','push',p_subject,1,c.cards->0,now(),now()+interval '48 hours') returning id into first_id;
 insert into public.line_oa_kit_intro_jobs(dedupe_key,kind,subject,card,config,scheduled_at,expires_at,depends_on)
 values('welcome:'||p_subject||':2','push',p_subject,2,c.cards->1,now()+interval '24 hours',now()+interval '96 hours',first_id);
 return jsonb_build_object('firstJob',first_id);
end; $function$;
revoke all on function public.line_oa_kit_intro_follow(p_subject text, p_event text, p_type text, p_at timestamp with time zone, p_unblocked boolean) from public, anon, authenticated;
grant execute on function public.line_oa_kit_intro_follow(p_subject text, p_event text, p_type text, p_at timestamp with time zone, p_unblocked boolean) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_navigator_extend(p_subject text, p_months integer, p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.line_oa_kit_navigator_extend(p_subject text, p_months integer, p_source text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_navigator_extend(p_subject text, p_months integer, p_source text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_navigator_next(p_subject text, p_plan text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.line_oa_kit_navigator_next(p_subject text, p_plan text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_navigator_next(p_subject text, p_plan text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_navigator_quote(p_subject text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.line_oa_kit_navigator_quote(p_subject text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_navigator_quote(p_subject text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_outward_mark(p_subject text, p_project uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare today date := (now() at time zone 'Asia/Taipei')::date; had uuid;
begin
  perform public.line_oa_kit_plan_now(p_subject);
  if not exists (select 1 from public.line_oa_kit_subscriptions
       where line_subject = p_subject and plan = 'navigator' and status = 'active' and paid_until >= today) then
    return jsonb_build_object('error', 'navigator_required');
  end if;
  select project_id into had from public.line_oa_kit_navigator
   where line_subject = p_subject and source = 'plan';
  if had is not null then return jsonb_build_object('projectId', had, 'created', false); end if;
  if not exists (select 1 from public.line_oa_kit_designs where id = p_project and line_subject = p_subject) then
    return jsonb_build_object('error', 'project_not_found');
  end if;
  if exists (select 1 from public.line_oa_kit_runtime_keys where project_id = p_project)
     or exists (select 1 from public.line_oa_kit_navigator where project_id = p_project) then
    return jsonb_build_object('error', 'project_in_use');
  end if;
  insert into public.line_oa_kit_navigator (project_id, source, line_subject) values (p_project, 'plan', p_subject);
  return jsonb_build_object('projectId', p_project, 'created', true);
end;
$function$;
revoke all on function public.line_oa_kit_outward_mark(p_subject text, p_project uuid) from public, anon, authenticated;
grant execute on function public.line_oa_kit_outward_mark(p_subject text, p_project uuid) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_plan_now(p_subject text)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  update public.line_oa_kit_subscriptions
     set plan = 'secretary', next_plan = null, navigator_until = null, updated_at = now()
   where line_subject = p_subject and plan = 'navigator' and navigator_until is not null
     and navigator_until <= (now() at time zone 'Asia/Taipei')::date;
$function$;
revoke all on function public.line_oa_kit_plan_now(p_subject text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_plan_now(p_subject text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_promo_create(p_code text, p_months integer, p_max integer, p_minutes integer, p_note text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  h text := encode(extensions.digest(lower(trim(coalesce(p_code, ''))), 'sha256'), 'hex');
  until timestamptz := now() + make_interval(mins => p_minutes);
begin
  if length(trim(coalesce(p_code, ''))) not between 4 and 40 or p_months not between 1 and 12
     or p_max not between 1 and 500 or p_minutes not between 1 and 1440 then
    raise exception 'invalid promo code';
  end if;
  insert into public.line_oa_kit_promo_codes (code_hash, months, max_uses, valid_until, note)
  values (h, p_months, p_max, until, left(coalesce(p_note, ''), 80))
  on conflict (code_hash) do update
    set months = excluded.months, max_uses = excluded.max_uses, valid_until = excluded.valid_until, note = excluded.note;
  return until;
end;
$function$;
revoke all on function public.line_oa_kit_promo_create(p_code text, p_months integer, p_max integer, p_minutes integer, p_note text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_promo_create(p_code text, p_months integer, p_max integer, p_minutes integer, p_note text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_promo_redeem(p_subject text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.line_oa_kit_promo_redeem(p_subject text, p_code text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_promo_redeem(p_subject text, p_code text) to service_role;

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
$function$;
revoke all on function public.line_oa_kit_quota_order_settle(p_order uuid, p_subject text, p_transaction text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_quota_order_settle(p_order uuid, p_subject text, p_transaction text) to service_role;


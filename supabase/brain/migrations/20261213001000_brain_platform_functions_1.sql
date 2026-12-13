-- Aprico platform RPCs, copied from heart-cards; cron URLs now point at pcqdwmxlsvfsaofmzcrx.

CREATE OR REPLACE FUNCTION line_oa_kit_internal.invoke_billing_reminders()
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare k text; request bigint;
begin
  delete from public.line_oa_kit_billing_ticks where created_at < now() - interval '7 days';
  k := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.line_oa_kit_billing_ticks (token_hash, expires_at)
    values (encode(extensions.digest(k, 'sha256'), 'hex'), now() + interval '90 seconds');
  select net.http_post(
    url := 'https://pcqdwmxlsvfsaofmzcrx.supabase.co/functions/v1/line-oa-kit-runtime-ai/billing-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-billing-tick', k),
    body := '{}'::jsonb, timeout_milliseconds := 60000) into request;
  return request;
end;
$function$;
revoke all on function line_oa_kit_internal.invoke_billing_reminders() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION line_oa_kit_internal.invoke_intro(p_mode text DEFAULT 'run'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare k text; request bigint;
begin
 if p_mode not in ('run','check') then raise exception 'invalid_mode'; end if;
 if p_mode='run' and not exists(select 1 from public.line_oa_kit_intro_control where id and enabled) then return null; end if;
 delete from public.line_oa_kit_intro_ticks where created_at<now()-interval '7 days';
 k:=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.line_oa_kit_intro_ticks(token_hash,mode,expires_at) values(encode(extensions.digest(k,'sha256'),'hex'),p_mode,now()+interval '90 seconds');
 select net.http_post(url:='https://pcqdwmxlsvfsaofmzcrx.supabase.co/functions/v1/line-oa-kit-intro',headers:=jsonb_build_object('Content-Type','application/json','x-intro-tick',k),body:='{}'::jsonb,timeout_milliseconds:=120000) into request;
 return request;
end; $function$;
revoke all on function line_oa_kit_internal.invoke_intro(p_mode text) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION line_oa_kit_internal.invoke_menu_setup()
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare k text; request bigint;
begin
  delete from public.line_oa_kit_menu_ticks where created_at < now() - interval '1 day';
  k := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.line_oa_kit_menu_ticks (token_hash, expires_at)
    values (encode(extensions.digest(k, 'sha256'), 'hex'), now() + interval '90 seconds');
  select net.http_post(
    url := 'https://pcqdwmxlsvfsaofmzcrx.supabase.co/functions/v1/line-oa-kit-menu-setup',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-menu-tick', k),
    body := '{}'::jsonb, timeout_milliseconds := 120000) into request;
  return request;
end;
$function$;
revoke all on function line_oa_kit_internal.invoke_menu_setup() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION line_oa_kit_internal.issue_navigator_code(p_project uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; raw bytea; code text := ''; i int;
begin
  raw := extensions.gen_random_bytes(12);
  for i in 0..11 loop
    code := code || substr(alphabet, (get_byte(raw, i) % 32) + 1, 1);
  end loop;
  insert into public.line_oa_kit_navigator_codes (code_hash, project_id, expires_at)
    values (encode(extensions.digest(code, 'sha256'), 'hex'), p_project, now() + interval '7 days');
  return substr(code, 1, 4) || '-' || substr(code, 5, 4) || '-' || substr(code, 9, 4);
end;
$function$;
revoke all on function line_oa_kit_internal.issue_navigator_code(p_project uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_begin_build(p_project uuid, p_subject text, p_design_revision integer, p_setup_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d public.line_oa_kit_designs%rowtype; a public.line_oa_kit_build_access%rowtype; j public.line_oa_kit_build_jobs%rowtype; budget public.line_oa_kit_build_budget%rowtype;
begin
 select * into d from public.line_oa_kit_designs where id=p_project and line_subject=p_subject for update;
 if not found then return jsonb_build_object('error','project_not_found'); end if;
 select * into a from public.line_oa_kit_build_access where project_id=d.id and line_subject=p_subject for update;
 if not found then return jsonb_build_object('error','access_required'); end if;
 if d.revision is distinct from p_design_revision or a.setup_revision is distinct from p_setup_revision then return jsonb_build_object('error','revision_conflict'); end if;
 -- Idempotent reads of an existing version never consume another credit.
 select * into j from public.line_oa_kit_build_jobs where project_id=d.id and design_revision=d.revision and setup_revision=a.setup_revision;
 if found then return jsonb_build_object('job_id',j.id,'status',j.status,'created',false); end if;
 select * into j from public.line_oa_kit_build_jobs where project_id=d.id and status in ('queued','running');
 if found then return jsonb_build_object('job_id',j.id,'status',j.status,'created',false); end if;
 if (select count(*) from public.line_oa_kit_build_jobs where project_id=d.id and line_subject=p_subject and status in ('draft_ready','queued','running'))>=a.build_limit then return jsonb_build_object('error','build_credits_exhausted'); end if;
 select * into budget from public.line_oa_kit_build_budget where id=1 for update;
 if not found or budget.limit_usd-budget.spent_usd-budget.reserved_usd<0.05 then return jsonb_build_object('error','pilot_budget_exhausted'); end if;
 update public.line_oa_kit_build_budget set reserved_usd=reserved_usd+0.05 where id=1;
 insert into public.line_oa_kit_build_jobs(project_id,line_subject,design_revision,setup_revision,status,snapshot)
 values(d.id,p_subject,d.revision,a.setup_revision,'queued',jsonb_build_object('design',d.config,'setup',a.setup)) returning * into j;
 return jsonb_build_object('job_id',j.id,'status',j.status,'created',true);
end;$function$;
revoke all on function public.line_oa_kit_begin_build(p_project uuid, p_subject text, p_design_revision integer, p_setup_revision integer) from public, anon, authenticated;
grant execute on function public.line_oa_kit_begin_build(p_project uuid, p_subject text, p_design_revision integer, p_setup_revision integer) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_begin_deployment(p_job uuid, p_subject text, p_target jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare j public.line_oa_kit_build_jobs%rowtype; d public.line_oa_kit_designs%rowtype; a public.line_oa_kit_build_access%rowtype; x public.line_oa_kit_deployments%rowtype;
begin
 select * into j from public.line_oa_kit_build_jobs where id=p_job and line_subject=p_subject;
 if not found or j.status<>'draft_ready' then return jsonb_build_object('error','draft_required');end if;
 select * into d from public.line_oa_kit_designs where id=j.project_id and line_subject=p_subject for update;
 if not found then return jsonb_build_object('error','project_not_found');end if;
 select * into a from public.line_oa_kit_build_access where project_id=d.id and line_subject=p_subject for update;
 if not found then return jsonb_build_object('error','access_required');end if;
 if d.revision<>j.design_revision or a.setup_revision<>j.setup_revision then return jsonb_build_object('error','revision_conflict');end if;
 select * into x from public.line_oa_kit_deployments where build_job_id=j.id;
 if found then return jsonb_build_object('id',x.id,'created',false);end if;
 if exists(select 1 from public.line_oa_kit_deployments where project_id=d.id and status in ('queued','running')) then return jsonb_build_object('error','deployment_active');end if;
 insert into public.line_oa_kit_deployments(project_id,build_job_id,line_subject,status,target) values(d.id,j.id,p_subject,'queued',p_target) returning * into x;
 return jsonb_build_object('id',x.id,'created',true);
end;$function$;
revoke all on function public.line_oa_kit_begin_deployment(p_job uuid, p_subject text, p_target jsonb) from public, anon, authenticated;
grant execute on function public.line_oa_kit_begin_deployment(p_job uuid, p_subject text, p_target jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_begin_payment(p_project uuid, p_subject text, p_environment text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d public.line_oa_kit_payments;
begin
 if p_environment is null or p_environment not in ('sandbox','production') then return jsonb_build_object('error','invalid_environment'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_subject,743014));
 perform 1 from public.line_oa_kit_designs where id=p_project and line_subject=p_subject for update;
 if not found then return jsonb_build_object('error','not_owned'); end if;
 if exists(select 1 from public.line_oa_kit_build_access where project_id=p_project) then return jsonb_build_object('error','already_unlocked'); end if;
 select * into d from public.line_oa_kit_payments where project_id=p_project and line_subject=p_subject and environment=p_environment and status<>'cancelled';
 if found then return jsonb_build_object('order',to_jsonb(d),'created',false); end if;
 if (select count(*) from public.line_oa_kit_payments where line_subject=p_subject and created_at>now()-interval '1 day')>=5 then return jsonb_build_object('error','rate_limit'); end if;
 insert into public.line_oa_kit_payments(project_id,line_subject,environment) values(p_project,p_subject,p_environment) returning * into d;
 return jsonb_build_object('order',to_jsonb(d),'created',true);
end;$function$;
revoke all on function public.line_oa_kit_begin_payment(p_project uuid, p_subject text, p_environment text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_begin_payment(p_project uuid, p_subject text, p_environment text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_begin_prefill(p_project uuid, p_subject text, p_revision integer, p_retry boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 d public.line_oa_kit_designs%rowtype;
 a public.line_oa_kit_build_access%rowtype;
 j public.line_oa_kit_build_prefills%rowtype;
 budget public.line_oa_kit_build_budget%rowtype;
 claim_id uuid:=gen_random_uuid();
begin
 select * into d from public.line_oa_kit_designs where id=p_project and line_subject=p_subject for update;
 if not found or d.revision is distinct from p_revision then return jsonb_build_object('status','stale'); end if;
 select * into a from public.line_oa_kit_build_access where project_id=p_project and line_subject=p_subject for update;
 if not found or (a.grant_method='line_pay' and d.confirmed_revision is distinct from d.revision) then return jsonb_build_object('status','locked'); end if;
 if not exists(select 1 from unnest(array['audience','purpose','scenario','success','failure','human']) k
  where btrim(coalesce(a.setup->>k,''))='') then return jsonb_build_object('status','done'); end if;
 select * into j from public.line_oa_kit_build_prefills where project_id=p_project for update;
 if j.status='done' then return jsonb_build_object('status','done'); end if;
 if j.status='running' and j.updated_at>now()-interval '2 minutes' then return jsonb_build_object('status','running'); end if;
 select * into budget from public.line_oa_kit_build_budget where id=1 for update;
 if j.status='running' then
  update public.line_oa_kit_build_budget set reserved_usd=reserved_usd-0.01,spent_usd=spent_usd+0.01 where id=1;
  update public.line_oa_kit_build_prefills set status='failed',updated_at=now() where project_id=p_project;
  budget.reserved_usd:=budget.reserved_usd-0.01;
  budget.spent_usd:=budget.spent_usd+0.01;
 end if;
 if j.attempts>=3 then return jsonb_build_object('status','exhausted'); end if;
 if j.attempts is not null and p_retry is not true then return jsonb_build_object('status','failed'); end if;
 if budget.id is null or budget.limit_usd-budget.spent_usd-budget.reserved_usd<0.01 then return jsonb_build_object('status','budget'); end if;
 update public.line_oa_kit_build_budget set reserved_usd=reserved_usd+0.01 where id=1;
 insert into public.line_oa_kit_build_prefills(project_id,claim,design_revision,attempts,status)
 values(p_project,claim_id,p_revision,1,'running')
 on conflict(project_id) do update set claim=excluded.claim,design_revision=excluded.design_revision,
  attempts=line_oa_kit_build_prefills.attempts+1,status='running',updated_at=now();
 return jsonb_build_object('status','running','claim',claim_id);
end;
$function$;
revoke all on function public.line_oa_kit_begin_prefill(p_project uuid, p_subject text, p_revision integer, p_retry boolean) from public, anon, authenticated;
grant execute on function public.line_oa_kit_begin_prefill(p_project uuid, p_subject text, p_revision integer, p_retry boolean) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_begin_trial(p_subject text, p_project uuid, p_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d public.line_oa_kit_designs%rowtype;t public.line_oa_kit_trials%rowtype;b public.line_oa_kit_trial_budget%rowtype;op uuid:=gen_random_uuid();cached boolean;
begin
 select * into d from public.line_oa_kit_designs where id=p_project and line_subject=p_subject;
 if not found then return jsonb_build_object('error','trial_project_not_found');end if;
 if d.revision<>p_revision then return jsonb_build_object('error','trial_revision_conflict');end if;
 insert into public.line_oa_kit_trials(line_subject) values(p_subject) on conflict do nothing;
 select * into t from public.line_oa_kit_trials where line_subject=p_subject for update;
 if t.lease_until>now() then return jsonb_build_object('error','trial_busy');end if;
 if t.next_apply_at>now() then return jsonb_build_object('error','trial_rate_limit');end if;
 cached:=t.menu_id is not null and t.config=d.config;
 if not cached then
  select * into b from public.line_oa_kit_trial_budget where id=1 for update;
  if b.window_start<=now()-interval '1 hour' then b.used:=0;b.window_start:=now();end if;
  if b.used>=30 then return jsonb_build_object('error','trial_platform_limit');end if;
  update public.line_oa_kit_trial_budget set used=b.used+1,window_start=b.window_start where id=1;
 end if;
 update public.line_oa_kit_trials set operation_id=op,lease_until=now()+interval '2 minutes',next_apply_at=now()+case when cached then interval '5 seconds' else interval '1 minute' end,pending_project=d.id,pending_revision=d.revision,pending_config=d.config where line_subject=p_subject;
 return jsonb_build_object('operation',op,'config',d.config,'cached',cached,'oldMenu',t.menu_id,'oldVersion',t.version,'oldActive',t.active);
end;$function$;
revoke all on function public.line_oa_kit_begin_trial(p_subject text, p_project uuid, p_revision integer) from public, anon, authenticated;
grant execute on function public.line_oa_kit_begin_trial(p_subject text, p_project uuid, p_revision integer) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_begin_trial_v2(p_subject text, p_project uuid, p_revision integer, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d public.line_oa_kit_designs%rowtype;t public.line_oa_kit_trials%rowtype;b public.line_oa_kit_trial_budget%rowtype;op uuid:=gen_random_uuid();cached boolean;
begin
 if p_mode not in ('uri','chat-v1') or p_mode is null then return jsonb_build_object('error','trial_invalid_mode');end if;
 select * into d from public.line_oa_kit_designs where id=p_project and line_subject=p_subject;
 if not found then return jsonb_build_object('error','trial_project_not_found');end if;
 if d.revision<>p_revision then return jsonb_build_object('error','trial_revision_conflict');end if;
 insert into public.line_oa_kit_trials(line_subject) values(p_subject) on conflict do nothing;
 select * into t from public.line_oa_kit_trials where line_subject=p_subject for update;
 if t.lease_until>now() then return jsonb_build_object('error','trial_busy');end if;
 if t.next_apply_at>now() then return jsonb_build_object('error','trial_rate_limit');end if;
 cached:=t.menu_id is not null and t.config=d.config and t.menu_mode=p_mode;
 if not cached then
  select * into b from public.line_oa_kit_trial_budget where id=1 for update;
  if b.window_start<=now()-interval '1 hour' then b.used:=0;b.window_start:=now();end if;
  if b.used>=30 then return jsonb_build_object('error','trial_platform_limit');end if;
  update public.line_oa_kit_trial_budget set used=b.used+1,window_start=b.window_start where id=1;
 end if;
 update public.line_oa_kit_trials set operation_id=op,lease_until=now()+interval '2 minutes',next_apply_at=now()+case when cached then interval '5 seconds' else interval '1 minute' end,pending_project=d.id,pending_revision=d.revision,pending_config=d.config,pending_mode=p_mode where line_subject=p_subject;
 return jsonb_build_object('operation',op,'config',d.config,'cached',cached,'oldMenu',t.menu_id,'oldVersion',t.version,'oldActive',t.active);
end;$function$;
revoke all on function public.line_oa_kit_begin_trial_v2(p_subject text, p_project uuid, p_revision integer, p_mode text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_begin_trial_v2(p_subject text, p_project uuid, p_revision integer, p_mode text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_billing_due()
 RETURNS TABLE(line_subject text, paid_until date, kind text, plan text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.line_oa_kit_billing_due() from public, anon, authenticated;
grant execute on function public.line_oa_kit_billing_due() to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_build_credits(p_project uuid, p_subject text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare allowance integer; used integer; pending integer;
begin
 select build_limit into allowance from public.line_oa_kit_build_access where project_id=p_project and line_subject=p_subject;
 if not found then return jsonb_build_object('error','access_required'); end if;
 select count(*) filter(where status='draft_ready'),count(*) filter(where status in ('queued','running')) into used,pending
 from public.line_oa_kit_build_jobs where project_id=p_project and line_subject=p_subject;
 return jsonb_build_object('limit',allowance,'used',used,'pending',pending,'remaining',greatest(0,allowance-used-pending));
end;$function$;
revoke all on function public.line_oa_kit_build_credits(p_project uuid, p_subject text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_build_credits(p_project uuid, p_subject text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_claim_broadcast(p_subject text, p_id uuid, p_revision integer, p_mode text, p_confirm_hash text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d public.line_oa_kit_broadcasts; t timestamptz:=now();
begin
 if p_mode is null or p_mode not in ('test','broadcast') then return jsonb_build_object('error','invalid_mode'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_subject,743013));
 select * into d from public.line_oa_kit_broadcasts where id=p_id and line_subject=p_subject for update;
 if not found or d.revision is distinct from p_revision or d.status not in ('draft','prepared') then return jsonb_build_object('error','not_ready'); end if;
 if p_mode='test' then
  if d.test_revision>=d.revision or exists(select 1 from public.line_oa_kit_broadcasts where line_subject=p_subject and test_started_at>t-interval '10 seconds') then return jsonb_build_object('error','test_already_claimed'); end if;
  update public.line_oa_kit_broadcasts set test_revision=revision,test_key=gen_random_uuid(),test_status='sending',test_request_id=null,test_started_at=t,updated_at=t where id=p_id returning * into d;
  return jsonb_build_object('draft',to_jsonb(d),'retryKey',d.test_key);
 end if;
 if d.status<>'prepared' or d.prepared_until is null or d.prepared_until<=t or d.confirm_hash is null or p_confirm_hash is null or d.confirm_hash<>p_confirm_hash then return jsonb_build_object('error','confirmation_expired'); end if;
 if exists(select 1 from public.line_oa_kit_broadcasts where line_subject=p_subject and send_started_at>t-interval '60 seconds') then return jsonb_build_object('error','send_too_soon'); end if;
 if (select count(*) from public.line_oa_kit_broadcasts where line_subject=p_subject and send_started_at >= (date_trunc('day',t at time zone 'Asia/Taipei') at time zone 'Asia/Taipei'))>=5 then return jsonb_build_object('error','daily_limit'); end if;
 update public.line_oa_kit_broadcasts set status='sending',confirm_hash=null,prepared_until=null,send_started_at=t,updated_at=t,revision=revision+1 where id=p_id returning * into d;
 return jsonb_build_object('draft',to_jsonb(d),'retryKey',d.id);
end; $function$;
revoke all on function public.line_oa_kit_claim_broadcast(p_subject text, p_id uuid, p_revision integer, p_mode text, p_confirm_hash text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_claim_broadcast(p_subject text, p_id uuid, p_revision integer, p_mode text, p_confirm_hash text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_confirm_chat_design(p_subject text, p_session uuid, p_next_session uuid, p_event text, p_config jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 s public.line_oa_kit_chat_review_sessions%rowtype;
 approved integer;
begin
 select * into s from public.line_oa_kit_chat_review_sessions
 where line_subject=p_subject and revision=p_session for update;
 if not found or s.state->>'step' is distinct from 'paidReview' then return null; end if;

 update public.line_oa_kit_designs d
 set config=p_config,
     revision=d.revision+(d.config is distinct from p_config)::integer,
     confirmed_revision=d.revision+(d.config is distinct from p_config)::integer,
     updated_at=now()
 where d.id=(s.state->>'id')::uuid and d.line_subject=p_subject
   and d.revision=(s.state->>'projectRevision')::integer
   and exists(select 1 from public.line_oa_kit_build_access a
     where a.project_id=d.id and a.line_subject=p_subject and a.grant_method='line_pay')
 returning d.revision into approved;
 if not found then return null; end if;

 update public.line_oa_kit_chat_review_sessions
 set revision=p_next_session,last_event=p_event,updated_at=now(),
     state=s.state || jsonb_build_object('step','paidConfirmed','projectRevision',approved)
 where line_subject=p_subject;
 return approved;
end;
$function$;
revoke all on function public.line_oa_kit_confirm_chat_design(p_subject text, p_session uuid, p_next_session uuid, p_event text, p_config jsonb) from public, anon, authenticated;
grant execute on function public.line_oa_kit_confirm_chat_design(p_subject text, p_session uuid, p_next_session uuid, p_event text, p_config jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_consume_unlock_attempt(p_subject text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare used integer;
begin
 if p_subject !~ '^U[0-9a-f]{32}$' then return false; end if;
 insert into public.line_oa_kit_unlock_limits as limits(line_subject,window_start,attempts)
 values(p_subject,now(),1)
 on conflict(line_subject) do update set
 attempts=case when limits.window_start<=now()-interval '15 minutes' then 1 else least(limits.attempts+1,1000) end,
 window_start=case when limits.window_start<=now()-interval '15 minutes' then now() else limits.window_start end
 returning attempts into used;
 return used<=5;
end;$function$;
revoke all on function public.line_oa_kit_consume_unlock_attempt(p_subject text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_consume_unlock_attempt(p_subject text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_finish_build(p_job uuid, p_artifact jsonb, p_usage jsonb, p_error text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare j public.line_oa_kit_build_jobs%rowtype; cost numeric(12,6);
begin
 select * into j from public.line_oa_kit_build_jobs where id=p_job for update;
 if not found or j.status not in ('queued','running') then return false; end if;
 if p_error is null and (p_artifact is null or jsonb_typeof(p_artifact)<>'object' or octet_length(p_artifact::text)>500000) then raise exception 'invalid artifact'; end if;
 if p_error is null then
  cost=ceil((greatest(0,coalesce((p_usage->>'inputTokens')::numeric,0))*0.4+greatest(0,coalesce((p_usage->>'outputTokens')::numeric,0))*1.6))/1000000;
  if cost>j.reserved_usd then raise exception 'usage exceeds reservation'; end if;
 else
  -- A network timeout may have incurred upstream usage: hold the full reservation conservatively.
  cost=j.reserved_usd;
 end if;
 update public.line_oa_kit_build_budget set reserved_usd=reserved_usd-j.reserved_usd,spent_usd=spent_usd+cost where id=1;
 update public.line_oa_kit_build_jobs set status=case when p_error is null then 'draft_ready' else 'failed' end,artifact=p_artifact,usage=p_usage,error_code=p_error,cost_usd=cost,updated_at=now() where id=j.id;
 return true;
end;$function$;
revoke all on function public.line_oa_kit_finish_build(p_job uuid, p_artifact jsonb, p_usage jsonb, p_error text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_finish_build(p_job uuid, p_artifact jsonb, p_usage jsonb, p_error text) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_finish_prefill(p_project uuid, p_subject text, p_claim uuid, p_values jsonb, p_cost_usd numeric)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 d public.line_oa_kit_designs%rowtype;
 a public.line_oa_kit_build_access%rowtype;
 j public.line_oa_kit_build_prefills%rowtype;
 merged jsonb;
 field text;
 applicable boolean;
begin
 select * into d from public.line_oa_kit_designs where id=p_project and line_subject=p_subject for update;
 if not found then return false; end if;
 select * into a from public.line_oa_kit_build_access where project_id=p_project and line_subject=p_subject for update;
 select * into j from public.line_oa_kit_build_prefills where project_id=p_project and claim=p_claim and status='running' for update;
 if not found then return false; end if;
 update public.line_oa_kit_build_budget set reserved_usd=reserved_usd-0.01,spent_usd=spent_usd+greatest(0,coalesce(p_cost_usd,0.01)) where id=1;
 applicable:=a.project_id is not null and d.revision=j.design_revision and p_values is not null
  and (a.grant_method<>'line_pay' or d.confirmed_revision=d.revision);
 if applicable is true then
  merged:=case when a.setup_revision=0 then
   '{"audience":"","purpose":"","scenario":"","success":"","failure":"","human":"","githubRepo":"","supabaseUrl":"","messagingChannelId":"","contactUrl":"","runtimeAiProvider":"none"}'::jsonb
   else a.setup end;
  foreach field in array array['audience','purpose','scenario','success','failure','human'] loop
   if btrim(coalesce(merged->>field,''))='' and jsonb_typeof(p_values->field)='string' and length(p_values->>field) between 1 and 600 then
    merged:=jsonb_set(merged,array[field],p_values->field);
   end if;
  end loop;
  if merged is distinct from a.setup then
   update public.line_oa_kit_build_access set setup=merged,setup_revision=setup_revision+1,updated_at=now() where project_id=p_project and line_subject=p_subject;
  end if;
 end if;
 update public.line_oa_kit_build_prefills set status=case when applicable is true then 'done' else 'failed' end,updated_at=now() where project_id=p_project;
 return applicable is true;
end;
$function$;
revoke all on function public.line_oa_kit_finish_prefill(p_project uuid, p_subject text, p_claim uuid, p_values jsonb, p_cost_usd numeric) from public, anon, authenticated;
grant execute on function public.line_oa_kit_finish_prefill(p_project uuid, p_subject text, p_claim uuid, p_values jsonb, p_cost_usd numeric) to service_role;

CREATE OR REPLACE FUNCTION public.line_oa_kit_finish_trial(p_subject text, p_operation uuid, p_menu text, p_version uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 update public.line_oa_kit_trials set project_id=pending_project,revision=pending_revision,config=pending_config,menu_id=p_menu,version=p_version,active=true,operation_id=null,lease_until=null,pending_project=null,pending_revision=null,pending_config=null,updated_at=now() where line_subject=p_subject and operation_id=p_operation;
 return found;
end;$function$;
revoke all on function public.line_oa_kit_finish_trial(p_subject text, p_operation uuid, p_menu text, p_version uuid) from public, anon, authenticated;
grant execute on function public.line_oa_kit_finish_trial(p_subject text, p_operation uuid, p_menu text, p_version uuid) to service_role;


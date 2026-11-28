-- 領航者版: the owner's second official account (對外官方帳號). The 秘書版 account and the
-- outward account are two projects of one owner; they share the owner's quota and are linked
-- to each other without a pairing code.
--   line_oa_kit_navigator.source: 'code' = unlocked with a one-time code (older accounts),
--   'plan' = the outward account of a 領航者版 member (at most one per owner).
--   line_oa_kit_links.auto: a link Aprico pairs by ownership; the code columns stay empty.
--   line_oa_kit_runtime_keys.app_ref: the Supabase project the connected app runs in, so the
--   build page can offer the same one for the second account.

alter table public.line_oa_kit_navigator
  add column if not exists source text not null default 'code' check (source in ('code', 'plan')),
  add column if not exists line_subject text;
create unique index if not exists line_oa_kit_navigator_owner_idx
  on public.line_oa_kit_navigator (line_subject) where source = 'plan';

alter table public.line_oa_kit_links
  add column if not exists auto boolean not null default false;

alter table public.line_oa_kit_runtime_keys
  add column if not exists app_ref text check (app_ref is null or app_ref ~ '^[a-z]{20}$');

-- Mark one of the owner's projects as their outward account. Needs an active 領航者版, a
-- project that is theirs and not connected to an app yet, and no outward account so far.
create or replace function public.line_oa_kit_outward_mark(p_subject text, p_project uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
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
$$;
revoke all on function public.line_oa_kit_outward_mark(text, uuid) from public, anon, authenticated;
grant execute on function public.line_oa_kit_outward_mark(text, uuid) to service_role;

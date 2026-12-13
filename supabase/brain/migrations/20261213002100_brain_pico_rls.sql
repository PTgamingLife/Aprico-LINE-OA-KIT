-- Isolation for pico_*: RLS on + forced, anon/authenticated revoked, pico_app sees only rows whose
-- line_user_id equals the verified JWT claim (public.pico_me()). No claim → no rows.
-- Cross-user jobs (tick, group digest, referral, gift) run as service_role on the server only.

do $$
declare t text;
begin
  foreach t in array array['pico_users','pico_events','pico_messages','pico_memories','pico_iching',
    'pico_gcal','pico_vault','pico_vault_keys','pico_vault_log','pico_inbox','pico_links','pico_invites',
    'pico_groups','pico_group_members','pico_group_msgs','pico_group_notes','pico_budget','pico_ticks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated, pico_app', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
  -- Plain personal tables: owner reads and writes, nobody else.
  foreach t in array array['pico_users','pico_events','pico_messages','pico_memories','pico_iching',
    'pico_gcal','pico_vault','pico_vault_keys','pico_vault_log','pico_invites'] loop
    execute format('grant select, insert, update, delete on table public.%I to pico_app', t);
    execute format('create policy %I on public.%I for all to pico_app
      using (line_user_id = public.pico_me()) with check (line_user_id = public.pico_me())', t || '_own', t);
  end loop;
end $$;

revoke all on all sequences in schema public from anon, authenticated;
do $$
declare s text;
begin
  for s in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'S' and c.relname like 'pico\_%' loop
    execute format('grant usage on sequence public.%I to pico_app', s);
  end loop;
end $$;

-- Groups the caller belongs to (definer: reads members without recursing into their policy).
create or replace function public.pico_my_groups()
returns setof text language sql stable security definer set search_path = '' as $$
  select group_id from public.pico_group_members where line_user_id = public.pico_me();
$$;
revoke all on function public.pico_my_groups() from public, anon, authenticated;
grant execute on function public.pico_my_groups() to pico_app, service_role;

-- Inbox: recipient owns it; sender may read and create items they send.
grant select, insert, update, delete on table public.pico_inbox to pico_app;
create policy pico_inbox_read on public.pico_inbox for select to pico_app
  using (line_user_id = public.pico_me() or from_user = public.pico_me());
create policy pico_inbox_send on public.pico_inbox for insert to pico_app
  with check (from_user = public.pico_me());
create policy pico_inbox_decide on public.pico_inbox for update to pico_app
  using (line_user_id = public.pico_me()) with check (line_user_id = public.pico_me());
create policy pico_inbox_drop on public.pico_inbox for delete to pico_app
  using (line_user_id = public.pico_me());

-- Links: both sides of a friendship see and manage that one row.
grant select, insert, update, delete on table public.pico_links to pico_app;
create policy pico_links_read on public.pico_links for select to pico_app
  using (line_user_id = public.pico_me() or friend = public.pico_me());
create policy pico_links_add on public.pico_links for insert to pico_app
  with check (line_user_id = public.pico_me());
create policy pico_links_edit on public.pico_links for update to pico_app
  using (line_user_id = public.pico_me() or friend = public.pico_me())
  with check (line_user_id = public.pico_me() or friend = public.pico_me());
create policy pico_links_drop on public.pico_links for delete to pico_app
  using (line_user_id = public.pico_me() or friend = public.pico_me());

-- Groups: members only. Membership itself and bot messages are written by the server.
grant select on table public.pico_groups, public.pico_group_msgs to pico_app;
grant select, update on table public.pico_group_members to pico_app;
grant select, insert, delete on table public.pico_group_notes to pico_app;
create policy pico_groups_member on public.pico_groups for select to pico_app
  using (group_id in (select public.pico_my_groups()));
create policy pico_group_members_read on public.pico_group_members for select to pico_app
  using (group_id in (select public.pico_my_groups()));
create policy pico_group_members_self on public.pico_group_members for update to pico_app
  using (line_user_id = public.pico_me()) with check (line_user_id = public.pico_me());
create policy pico_group_msgs_member on public.pico_group_msgs for select to pico_app
  using (group_id in (select public.pico_my_groups()));
create policy pico_group_notes_read on public.pico_group_notes for select to pico_app
  using (group_id in (select public.pico_my_groups()));
create policy pico_group_notes_add on public.pico_group_notes for insert to pico_app
  with check (line_user_id = public.pico_me() and group_id in (select public.pico_my_groups()));
create policy pico_group_notes_drop on public.pico_group_notes for delete to pico_app
  using (line_user_id = public.pico_me());

-- pico_budget, pico_ticks: no grant and no policy for pico_app (system only).

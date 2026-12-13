-- Isolation for pico_*: RLS on + forced, anon/authenticated revoked, pico_app sees only rows whose
-- line_user_id equals the verified JWT claim (pico.pico_me()). No claim → no rows.
-- Cross-user jobs (tick, group digest, referral, gift) run as service_role on the server only.

-- The caller's LINE user id, taken only from the verified JWT. Null when absent → every policy fails.
create or replace function pico.pico_me()
returns text language sql stable set search_path = '' as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'line_user_id', '');
$$;
revoke all on function pico.pico_me() from public, anon, authenticated;
grant execute on function pico.pico_me() to pico_app, service_role;

do $$
declare t text;
begin
  foreach t in array array['pico_users','pico_events','pico_messages','pico_memories','pico_iching',
    'pico_gcal','pico_vault','pico_vault_keys','pico_vault_log','pico_inbox','pico_links','pico_invites',
    'pico_groups','pico_group_members','pico_group_msgs','pico_group_notes','pico_budget','pico_ticks'] loop
    execute format('alter table pico.%I enable row level security', t);
    execute format('alter table pico.%I force row level security', t);
    execute format('revoke all on table pico.%I from public, anon, authenticated, pico_app', t);
    execute format('grant all on table pico.%I to service_role', t);
  end loop;
  -- Plain personal tables: owner reads and writes, nobody else.
  foreach t in array array['pico_users','pico_events','pico_messages','pico_memories','pico_iching',
    'pico_gcal','pico_vault','pico_vault_keys','pico_vault_log','pico_invites'] loop
    execute format('grant select, insert, update, delete on table pico.%I to pico_app', t);
    execute format('create policy %I on pico.%I for all to pico_app
      using (line_user_id = pico.pico_me()) with check (line_user_id = pico.pico_me())', t || '_own', t);
  end loop;
end $$;

revoke all on all sequences in schema public from anon, authenticated;
grant usage on schema pico to pico_app, service_role;
grant usage on all sequences in schema pico to pico_app, service_role;

-- Groups the caller belongs to (definer: reads members without recursing into their policy).
create or replace function pico.pico_my_groups()
returns setof text language sql stable security definer set search_path = '' as $$
  select group_id from pico.pico_group_members where line_user_id = pico.pico_me();
$$;
revoke all on function pico.pico_my_groups() from public, anon, authenticated;
grant execute on function pico.pico_my_groups() to pico_app, service_role;

-- Inbox: recipient owns it; sender may read and create items they send.
grant select, insert, update, delete on table pico.pico_inbox to pico_app;
create policy pico_inbox_read on pico.pico_inbox for select to pico_app
  using (line_user_id = pico.pico_me() or from_user = pico.pico_me());
create policy pico_inbox_send on pico.pico_inbox for insert to pico_app
  with check (from_user = pico.pico_me());
create policy pico_inbox_decide on pico.pico_inbox for update to pico_app
  using (line_user_id = pico.pico_me()) with check (line_user_id = pico.pico_me());
create policy pico_inbox_drop on pico.pico_inbox for delete to pico_app
  using (line_user_id = pico.pico_me());

-- Links: both sides of a friendship see and manage that one row.
grant select, insert, update, delete on table pico.pico_links to pico_app;
create policy pico_links_read on pico.pico_links for select to pico_app
  using (line_user_id = pico.pico_me() or friend = pico.pico_me());
create policy pico_links_add on pico.pico_links for insert to pico_app
  with check (line_user_id = pico.pico_me());
create policy pico_links_edit on pico.pico_links for update to pico_app
  using (line_user_id = pico.pico_me() or friend = pico.pico_me())
  with check (line_user_id = pico.pico_me() or friend = pico.pico_me());
create policy pico_links_drop on pico.pico_links for delete to pico_app
  using (line_user_id = pico.pico_me() or friend = pico.pico_me());

-- Groups: members only. Membership itself and bot messages are written by the server.
grant select on table pico.pico_groups, pico.pico_group_msgs to pico_app;
grant select, update on table pico.pico_group_members to pico_app;
grant select, insert, delete on table pico.pico_group_notes to pico_app;
create policy pico_groups_member on pico.pico_groups for select to pico_app
  using (group_id in (select pico.pico_my_groups()));
create policy pico_group_members_read on pico.pico_group_members for select to pico_app
  using (group_id in (select pico.pico_my_groups()));
create policy pico_group_members_self on pico.pico_group_members for update to pico_app
  using (line_user_id = pico.pico_me()) with check (line_user_id = pico.pico_me());
create policy pico_group_msgs_member on pico.pico_group_msgs for select to pico_app
  using (group_id in (select pico.pico_my_groups()));
create policy pico_group_notes_read on pico.pico_group_notes for select to pico_app
  using (group_id in (select pico.pico_my_groups()));
create policy pico_group_notes_add on pico.pico_group_notes for insert to pico_app
  with check (line_user_id = pico.pico_me() and group_id in (select pico.pico_my_groups()));
create policy pico_group_notes_drop on pico.pico_group_notes for delete to pico_app
  using (line_user_id = pico.pico_me());

-- pico_budget, pico_ticks: no grant and no policy for pico_app (system only).

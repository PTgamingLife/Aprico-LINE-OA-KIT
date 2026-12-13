-- 皮可隔離測試 (Agents Brain design). Runs as one DO block; every change is rolled back because the
-- block always ends by raising. Success message: 'PICO_ISOLATION_OK <n> checks'. Any other error = fail.
-- Run: Management API POST /v1/projects/{ref}/database/query (see scripts/brain-isolation-test.mjs).
do $$
declare
  a constant text := 'U' || repeat('a', 32);
  b constant text := 'U' || repeat('b', 32);
  g constant text := 'C' || repeat('c', 32);
  personal text[] := array['pico_users','pico_events','pico_messages','pico_memories','pico_iching',
    'pico_gcal','pico_vault','pico_vault_keys','pico_vault_log','pico_inbox','pico_links','pico_invites',
    'pico_group_members','pico_group_notes'];
  t text; n bigint; checks int := 0; bad text;
begin
  -- 1. Structure: every pico_* table except system ones has line_user_id, forced RLS and a policy.
  for t in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'pico' and c.relkind = 'r' and c.relname like 'pico\_%' loop
    if not (select relrowsecurity and relforcerowsecurity from pg_class where oid = ('pico.' || t)::regclass) then
      raise exception 'FAIL %: RLS not enabled+forced', t; end if;
    checks := checks + 1;
    continue when t in ('pico_budget', 'pico_ticks', 'pico_groups', 'pico_group_msgs');
    if not exists (select 1 from information_schema.columns where table_schema = 'pico' and table_name = t and column_name = 'line_user_id') then
      raise exception 'FAIL %: no line_user_id', t; end if;
    if not exists (select 1 from pg_policies where schemaname = 'pico' and tablename = t) then
      raise exception 'FAIL %: no policy', t; end if;
    checks := checks + 2;
  end loop;
  select string_agg(distinct table_name, ',') into bad from information_schema.role_table_grants
    where table_schema in ('public', 'pico') and grantee in ('anon', 'authenticated', 'PUBLIC')
      and (table_name like 'pico\_%' or table_name like 'line\_oa\_kit\_%');
  if bad is not null then raise exception 'FAIL client roles can reach: %', bad; end if;
  select string_agg(distinct table_name, ',') into bad from information_schema.role_table_grants
    where grantee = 'pico_app' and table_schema <> 'pico';
  if bad is not null then raise exception 'FAIL pico_app can reach non-pico tables: %', bad; end if;
  if has_schema_privilege('anon', 'pico', 'usage') or has_schema_privilege('authenticated', 'pico', 'usage') then
    raise exception 'FAIL client roles can use schema pico'; end if;
  checks := checks + 3;

  -- 2. Fixtures for users A and B (as owner, RLS bypassed). Group g has only A as member.
  insert into pico.pico_users (line_user_id, ref_code) values (a, 'TSTA'), (b, 'TSTB');
  insert into pico.pico_events (line_user_id, day, title) values (a, current_date, 'a'), (b, current_date, 'b');
  insert into pico.pico_messages (line_user_id, text) values (a, 'a'), (b, 'b');
  insert into pico.pico_memories (line_user_id, category, topic, fact) values (a, '工作', 'a', 'a'), (b, '工作', 'b', 'b');
  insert into pico.pico_iching (line_user_id, day) values (a, current_date), (b, current_date);
  insert into pico.pico_gcal (line_user_id, url) values
    (a, 'https://calendar.google.com/calendar/ical/a'), (b, 'https://calendar.google.com/calendar/ical/b');
  insert into pico.pico_vault (line_user_id, enc, iv) values (a, 'x', 'y'), (b, 'x', 'y');
  insert into pico.pico_vault_keys (line_user_id, iterations, salt_pw, wrap_pw, salt_rc, wrap_rc)
    values (a, 600000, 's', 'w', 's', 'w'), (b, 600000, 's', 'w', 's', 'w');
  insert into pico.pico_vault_log (line_user_id, action) values (a, 'setup'), (b, 'setup');
  insert into pico.pico_inbox (from_user, to_user, kind, title) values (a, a, 'todo', 'a'), (b, b, 'todo', 'b');
  insert into pico.pico_links (owner, friend, status) values (b, 'U' || repeat('d', 32), 'sent');
  insert into pico.pico_invites (token, owner, expires_at) values (repeat('1', 32), a, now() + interval '1 day'),
    (repeat('2', 32), b, now() + interval '1 day');
  insert into pico.pico_groups (group_id) values (g);
  insert into pico.pico_group_members (group_id, line_user_id) values (g, b);
  insert into pico.pico_group_msgs (group_id, message_id, text) values (g, 'm1', 'hi');
  insert into pico.pico_group_notes (group_id, line_user_id, title, body) values (g, b, 't', 'b');
  insert into pico.pico_budget (day) values (current_date);

  -- 3. No identity → zero rows everywhere.
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role pico_app';
  foreach t in array personal || array['pico_groups', 'pico_group_msgs'] loop
    execute format('select count(*) from pico.%I', t) into n;
    if n <> 0 then raise exception 'FAIL % visible without identity: % rows', t, n; end if;
    checks := checks + 1;
  end loop;

  -- 4. As A: B's rows are invisible, unchangeable, undeletable; group g (A not a member) hidden.
  perform set_config('request.jwt.claims', json_build_object('role', 'pico_app', 'line_user_id', a)::text, true);
  foreach t in array personal || array['pico_groups', 'pico_group_msgs'] loop
    if t in ('pico_groups', 'pico_group_msgs') then -- A is not a member of g: nothing at all
      execute format('select count(*) from pico.%I', t) into n;
    else
      execute format('select count(*) from pico.%I where line_user_id is distinct from %L', t, a) into n;
    end if;
    if n <> 0 then raise exception 'FAIL % leaks other users to A: % rows', t, n; end if;
    checks := checks + 1;
    continue when t in ('pico_groups', 'pico_group_msgs');
    begin -- no delete grant at all also counts as blocked
      execute format('with x as (delete from pico.%I where line_user_id = %L returning 1) select count(*) from x', t, b) into n;
    exception when insufficient_privilege then n := 0; end;
    if n <> 0 then raise exception 'FAIL A deleted % rows of B in %', n, t; end if;
    checks := checks + 1;
  end loop;
  with x as (update pico.pico_events set title = 'hack' where line_user_id = b returning 1) select count(*) into n from x;
  if n <> 0 then raise exception 'FAIL A updated B events'; end if;
  with x as (update pico.pico_users set free_used = 0 where line_user_id = b returning 1) select count(*) into n from x;
  if n <> 0 then raise exception 'FAIL A updated B user'; end if;
  begin
    insert into pico.pico_events (line_user_id, day, title) values (b, current_date, 'forged');
    raise exception 'FAIL A inserted a row as B';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from pico.pico_budget;
    raise exception 'FAIL pico_app can read pico_budget';
  exception when insufficient_privilege then null; end;
  checks := checks + 4;

  -- 5. As A, own rows are visible (policies are not simply deny-all).
  select count(*) into n from pico.pico_events;
  if n <> 1 then raise exception 'FAIL A sees % own events, expected 1', n; end if;
  checks := checks + 1;

  raise exception 'PICO_ISOLATION_OK % checks', checks;
end $$;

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
    'pico_group_members','pico_group_notes','pico_entities','pico_relations','pico_profile','pico_connections','pico_access_log'];
  t text; n bigint; checks int := 0; bad text; ea bigint; eb bigint; evb bigint;
begin
  -- 1. Structure: every pico_* table except system ones has line_user_id, forced RLS and a policy.
  for t in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'pico' and c.relkind = 'r' and c.relname like 'pico\_%' loop
    if not (select relrowsecurity and relforcerowsecurity from pg_class where oid = ('pico.' || t)::regclass) then
      raise exception 'FAIL %: RLS not enabled+forced', t; end if;
    checks := checks + 1;
    -- 系統表與全體共用表：pico_rules 沒有個人資料（唯讀），pico_ai_usage 只給 service_role。
    continue when t in ('pico_budget', 'pico_ticks', 'pico_groups', 'pico_group_msgs', 'pico_rules', 'pico_ai_usage', 'pico_oauth_clients', 'pico_oauth_codes');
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
  insert into pico.pico_budget (day) values (current_date) on conflict do nothing;
  insert into pico.pico_entities (line_user_id, kind, name) values (a, 'person', '小A') returning id into ea;
  insert into pico.pico_entities (line_user_id, kind, name) values (b, 'person', '小B') returning id into eb;
  select id into evb from pico.pico_events where line_user_id = b;
  insert into pico.pico_relations (line_user_id, src_entity, dst_kind, dst_id) values
    (a, ea, 'event', (select id from pico.pico_events where line_user_id = a)), (b, eb, 'event', evb);
  insert into pico.pico_profile (line_user_id) values (a), (b);
  insert into pico.pico_ai_usage (line_user_id, purpose, model) values (a, 'chat', 'm'), (b, 'chat', 'm');
  insert into pico.pico_oauth_clients (client_id, redirect_uris) values ('pc_' || repeat('0', 32), array['https://x.example/cb']);
  insert into pico.pico_oauth_codes (code_hash, client_id, line_user_id, redirect_uri, code_challenge, scopes, expires_at)
    values (repeat('0', 64), 'pc_' || repeat('0', 32), b, 'https://x.example/cb', repeat('A', 43), '{agenda}', now() + interval '5 minutes');
  insert into pico.pico_connections (line_user_id, client_id, token_hash) values
    (a, 'pc_' || repeat('0', 32), repeat('a', 64)), (b, 'pc_' || repeat('0', 32), repeat('b', 64));
  insert into pico.pico_access_log (line_user_id, action) values (a, 'pico_search'), (b, 'pico_search');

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

  -- 4b. 皮可大腦：系統表讀不到、規則唯讀、畫像不能改、函式不能代別人查或寫、不能連到別人的資料。
  begin
    perform count(*) from pico.pico_ai_usage;
    raise exception 'FAIL pico_app can read pico_ai_usage';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from pico.pico_oauth_codes;
    raise exception 'FAIL pico_app can read pico_oauth_codes';
  exception when insufficient_privilege then null; end;
  begin
    update pico.pico_connections set revoked_at = now() where line_user_id = a;
    raise exception 'FAIL pico_app updated pico_connections';
  exception when insufficient_privilege then null; end;
  select count(*) into n from pico.pico_recall(a, 'a b', array['a', 'b'], null, 20, 1.0, array['todo'], array['L0'], false, false) r
    where r.kind = 'event';
  if n <> 0 then raise exception 'FAIL pico_recall scope filter let an event kind through'; end if;
  checks := checks + 3;
  select count(*) into n from pico.pico_rules;
  if n < 1 then raise exception 'FAIL pico_app cannot read pico_rules'; end if;
  begin
    insert into pico.pico_rules (version, body) values (999, 'x');
    raise exception 'FAIL pico_app wrote pico_rules';
  exception when insufficient_privilege then null; end;
  begin
    update pico.pico_profile set people = '[]' where line_user_id = a;
    raise exception 'FAIL pico_app updated pico_profile';
  exception when insufficient_privilege then null; end;
  begin
    perform * from pico.pico_recall(b, '小B', array['小B'], null);
    raise exception 'FAIL A recalled as B';
  exception when raise_exception then
    if sqlerrm <> 'pico_not_you' then raise; end if;
  end;
  begin
    perform pico.pico_brain_save(b, '[{"kind":"person","name":"x"}]'::jsonb);
    raise exception 'FAIL A saved brain as B';
  exception when raise_exception then
    if sqlerrm <> 'pico_not_you' then raise; end if;
  end;
  select count(*) into n from pico.pico_recall(a, '小A 小B a b', array['a', 'b'], null) r
    where (r.kind = 'event' and r.id = evb);
  if n <> 0 then raise exception 'FAIL pico_recall returned B rows to A'; end if;
  perform pico.pico_brain_save(a, jsonb_build_array(jsonb_build_object('kind', 'person', 'name', '小A',
    'refs', jsonb_build_array(jsonb_build_object('kind', 'event', 'id', evb)))));
  select count(*) into n from pico.pico_relations where dst_kind = 'event' and dst_id = evb;
  if n <> 0 then raise exception 'FAIL A linked an entity to B event'; end if;
  select count(*) into n from pico.pico_guide() as guide(doc) where guide.doc ->> 'rules_version' is not null;
  if n <> 1 then raise exception 'FAIL pico_guide has no rules'; end if;
  checks := checks + 9;

  -- 5. As A, own rows are visible (policies are not simply deny-all).
  select count(*) into n from pico.pico_events;
  if n <> 1 then raise exception 'FAIL A sees % own events, expected 1', n; end if;
  checks := checks + 1;

  raise exception 'PICO_ISOLATION_OK % checks', checks;
end $$;

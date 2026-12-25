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
    'pico_group_members','pico_group_notes','pico_entities','pico_relations','pico_profile','pico_connections','pico_access_log',
    'pico_reports','pico_proposals','pico_write_log','pico_pg_pages','pico_draw_plans','pico_draw_drafts'];
  t text; n bigint; checks int := 0; bad text; ea bigint; eb bigint; evb bigint; lb bigint; res jsonb;
begin
  -- 1. Structure: every pico_* table except system ones has line_user_id, forced RLS and a policy.
  for t in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'pico' and c.relkind = 'r' and c.relname like 'pico\_%' loop
    if not (select relrowsecurity and relforcerowsecurity from pg_class where oid = ('pico.' || t)::regclass) then
      raise exception 'FAIL %: RLS not enabled+forced', t; end if;
    checks := checks + 1;
    -- 系統表與全體共用表：pico_rules 沒有個人資料（唯讀），pico_ai_usage、pico_chat_log、pico_chatlog_control 只給 service_role（沒有 policy，pico_app 碰不到）。
    continue when t in ('pico_budget', 'pico_ticks', 'pico_groups', 'pico_group_msgs', 'pico_rules', 'pico_ai_usage', 'pico_oauth_clients', 'pico_oauth_codes', 'pico_chat_log', 'pico_chatlog_control');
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
  insert into pico.pico_links (owner, friend, status) values (b, 'U' || repeat('d', 32), 'sent') returning id into lb;
  insert into pico.pico_invites (token, owner, expires_at) values (repeat('1', 32), a, now() + interval '1 day'),
    (repeat('2', 32), b, now() + interval '1 day');
  insert into pico.pico_groups (group_id) values (g);
  insert into pico.pico_group_members (group_id, line_user_id) values (g, b);
  insert into pico.pico_group_msgs (group_id, message_id, line_user_id, sender_id, text) values (g, 'm1', b, b, 'hi'),
    (g, 'm1', 'U' || repeat('d', 32), b, 'hi'); -- 同一則訊息每位會員各一份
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
  insert into pico.pico_reports (line_user_id, title, body) values (a, 'a', 'a'), (b, 'b', 'b');
  insert into pico.pico_proposals (line_user_id, items) values (a, '[{"kind":"todo"}]'), (b, '[{"kind":"todo"}]');
  insert into pico.pico_write_log (line_user_id, table_name, row_id, op) values (a, 'pico_events', 1, 'insert'), (b, 'pico_events', 2, 'insert');
  insert into pico.pico_pg_pages (line_user_id, pg_title, pg_template, pg_modules, pg_range_kind, pg_range_from, pg_range_to, pg_days, pg_expires_at)
    values (a, 'A', 'custom', '[{"type":"events"}]', 'today', current_date, current_date, 1, now() + interval '1 day'),
           (b, 'B', 'custom', '[{"type":"events"}]', 'today', current_date, current_date, 1, now() + interval '1 day');
  insert into pico.pico_draw_plans (line_user_id, draw_time, draw_wish) values (a, '08:00', 'a'), (b, '08:00', 'b');
  insert into pico.pico_draw_drafts (line_user_id, draw_step, draw_expires_at) values (a, 'mode', now() + interval '30 minutes'), (b, 'mode', now() + interval '30 minutes');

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
  -- 對話紀錄（pico_chat_log）與開關只給 service_role。
  begin
    perform count(*) from pico.pico_chat_log;
    raise exception 'FAIL pico_app can read pico_chat_log';
  exception when insufficient_privilege then null; end;
  begin
    update pico.pico_chatlog_control set enabled = true;
    raise exception 'FAIL pico_app can change pico_chatlog_control';
  exception when insufficient_privilege then null; end;
  begin
    update pico.pico_connections set revoked_at = now() where line_user_id = a;
    raise exception 'FAIL pico_app updated pico_connections';
  exception when insufficient_privilege then null; end;
  select count(*) into n from pico.pico_recall(a, 'a b', array['a', 'b'], null, 20, 1.0, array['todo'], array['L0'], false, false) r
    where r.kind = 'event';
  if n <> 0 then raise exception 'FAIL pico_recall scope filter let an event kind through'; end if;
  select count(*) into n from pico.pico_recall(a, 'b', array['b'], null) r where r.kind = 'report';
  if n <> 0 then raise exception 'FAIL pico_recall returned B report to A'; end if;
  begin
    update pico.pico_proposals set status = 'accepted' where line_user_id = a;
    raise exception 'FAIL pico_app accepted a proposal directly';
  exception when insufficient_privilege then null; end;
  checks := checks + 2;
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

  -- 4c. 好友分享與群組：跨兩人的寫入只能走函式，函式只認 JWT 本人。
  begin
    insert into pico.pico_inbox (from_user, to_user, kind, title) values (a, b, 'todo', 'forged');
    raise exception 'FAIL A inserted into B inbox';
  exception when insufficient_privilege then null; end;
  begin
    insert into pico.pico_links (owner, friend, status) values (a, b, 'active');
    raise exception 'FAIL A inserted a link directly';
  exception when insufficient_privilege then null; end;
  begin
    update pico.pico_links set friend = b where line_user_id = a;
    raise exception 'FAIL A changed link friend column';
  exception when insufficient_privilege then null; end;
  begin
    update pico.pico_group_members set group_id = g where line_user_id = a;
    raise exception 'FAIL A changed group binding column';
  exception when insufficient_privilege then null; end;
  begin
    insert into pico.pico_group_notes (group_id, line_user_id, title, body) values (g, a, 't', 'x');
    raise exception 'FAIL A inserted a group note directly';
  exception when insufficient_privilege then null; end;
  res := pico.pico_share_send(b, '[{"kind":"todo","title":"x"}]'::jsonb);
  if res ->> 'error' is distinct from 'not_linked' then raise exception 'FAIL share to unlinked friend: %', res; end if;
  res := pico.pico_link_accept(lb, 'x');
  if res ->> 'error' is distinct from 'not_found' then raise exception 'FAIL A accepted B link: %', res; end if;
  res := pico.pico_link_remove(lb);
  if res ->> 'error' is distinct from 'not_found' then raise exception 'FAIL A removed B link: %', res; end if;
  perform pico.pico_inbox_mark_told(array(select id from pico.pico_inbox where false));
  begin
    perform pico.pico_group_digest_save(g, b, '[]'::jsonb, 't', 'x');
    raise exception 'FAIL A saved digest for B';
  exception when raise_exception then
    if sqlerrm <> 'pico_not_you' then raise; end if;
  end;
  begin
    perform pico.pico_group_cleanup();
    raise exception 'FAIL pico_app ran group cleanup';
  exception when insufficient_privilege then null; end;
  perform pico.pico_group_leave(g); -- A 不是會員：只會刪自己的（沒有），B 的不受影響
  res := pico.pico_group_join(g, 'A'); -- A 沒付費：不能綁
  if res ->> 'error' is distinct from 'not_member' then raise exception 'FAIL unpaid A joined group: %', res; end if;
  execute 'reset role';
  select count(*) into n from pico.pico_group_members where group_id = g and line_user_id = b;
  if n <> 1 then raise exception 'FAIL A leave removed B binding'; end if;
  select count(*) into n from pico.pico_group_msgs where line_user_id = b or line_user_id = 'U' || repeat('d', 32);
  if n <> 2 then raise exception 'FAIL A leave removed B group msgs'; end if;
  select count(*) into n from pico.pico_links where id = lb;
  if n <> 1 then raise exception 'FAIL B link gone'; end if;
  execute 'set local role pico_app';
  checks := checks + 14;

  -- 4c-2. 外部 AI 沒開「生活、私人」（p_layers 沒有 L2）就讀不到生活類記憶；開了才讀得到；皮可自己讀不受影響。
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  insert into pico.pico_memories (line_user_id, category, topic, fact) values (a, '家庭', 'zz生活', 'zz生活');
  select count(*) into n from pico.pico_recall(a, 'zz生活', array['zz生活'], null, 20, 0.5, '{}', array['L0', 'L1'], false, false, true);
  if n <> 0 then raise exception 'FAIL life memory readable without memory_life'; end if;
  select count(*) into n from pico.pico_recall(a, 'zz生活', array['zz生活'], null, 20, 0.5, '{}', array['L2'], false, false, false);
  if n <> 1 then raise exception 'FAIL life memory hidden with memory_life'; end if;
  select count(*) into n from pico.pico_recall(a, 'zz生活', array['zz生活'], null);
  if n <> 1 then raise exception 'FAIL life memory hidden from the secretary'; end if;
  checks := checks + 3;

  -- 4d. 群組的大腦範圍：預設不讀；開哪一項只給那一項的主題；只看本人、這個群組；人名不給；別人改不到。
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  if public.lm_group_brain(b, g) is not null then raise exception 'FAIL group brain readable by default'; end if;
  insert into public.line_oa_kit_subscriptions (line_subject, status, started_on, paid_until, source) values (b, 'active', current_date, current_date + 30, 'manual');
  insert into pico.pico_memories (line_user_id, category, topic, fact) values (b, '心情', 'b', 'life'), (b, '健康', 'b', 'health');
  insert into pico.pico_entities (line_user_id, kind, name) values
    (b, 'topic', 'T行程'), (b, 'topic', 'T工作'), (b, 'topic', 'T心情'), (b, 'topic', 'T健康'), (b, 'topic', 'T聊天'), (b, 'topic', '和小B吃飯');
  insert into pico.pico_relations (line_user_id, src_entity, dst_kind, dst_id)
    select b, e.id, x.k, x.i from (values
      ('T行程', 'event', evb), ('和小B吃飯', 'event', evb),
      ('T工作', 'memory', (select id from pico.pico_memories where line_user_id = b and category = '工作')),
      ('T心情', 'memory', (select id from pico.pico_memories where line_user_id = b and category = '心情')),
      ('T健康', 'memory', (select id from pico.pico_memories where line_user_id = b and category = '健康')),
      ('T聊天', 'message', (select id from pico.pico_messages where line_user_id = b))) x(n, k, i)
    join pico.pico_entities e on e.line_user_id = b and e.name = x.n;
  if public.lm_group_brain(b, g) is not null then raise exception 'FAIL group brain readable with nothing opened'; end if;
  for t, bad in select * from (values ('agenda', 'T行程'), ('memory', 'T工作'), ('memory_life', 'T心情'), ('health', 'T健康')) x loop
    update pico.pico_group_members set pico_scopes = array[t] where group_id = g and line_user_id = b;
    res := public.lm_group_brain(b, g);
    if res is distinct from jsonb_build_object('topics', jsonb_build_array(bad)) then raise exception 'FAIL group brain scope %: %', t, res; end if;
    checks := checks + 1;
  end loop;
  update pico.pico_group_members set pico_scopes = '{agenda,memory,memory_life,health}' where group_id = g and line_user_id = b;
  if public.lm_group_brain(b, 'C' || repeat('e', 32)) is not null then raise exception 'FAIL group brain read for another group'; end if;
  if public.lm_group_brain(a, g) is not null then raise exception 'FAIL group brain read for a non-member'; end if;
  update public.line_oa_kit_subscriptions set paid_until = current_date - 2 where line_subject = b;
  if public.lm_group_brain(b, g) is not null then raise exception 'FAIL group brain read after membership ended'; end if;
  begin
    update pico.pico_group_members set pico_scopes = '{vault}' where group_id = g and line_user_id = b;
    raise exception 'FAIL unknown group scope accepted';
  exception when check_violation then null; end;
  perform set_config('request.jwt.claims', json_build_object('role', 'pico_app', 'line_user_id', a)::text, true);
  execute 'set local role pico_app';
  with x as (update pico.pico_group_members set pico_scopes = '{}' where line_user_id = b returning 1) select count(*) into n from x;
  if n <> 0 then raise exception 'FAIL A changed B group scopes'; end if;
  begin
    perform public.lm_group_brain(b, g);
    raise exception 'FAIL pico_app can call lm_group_brain';
  exception when insufficient_privilege then null; end;
  begin
    perform * from pico.pico_scope_entities(b, '{agenda}');
    raise exception 'FAIL A listed B entities';
  exception when raise_exception then
    if sqlerrm <> 'pico_not_you' then raise; end if;
  end;
  checks := checks + 9;

  -- 5. As A, own rows are visible (policies are not simply deny-all).
  select count(*) into n from pico.pico_events;
  if n <> 1 then raise exception 'FAIL A sees % own events, expected 1', n; end if;
  checks := checks + 1;

  raise exception 'PICO_ISOLATION_OK % checks', checks;
end $$;

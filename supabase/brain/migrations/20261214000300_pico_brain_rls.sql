-- 皮可大腦隔離：新表一律 enable + force RLS，收回 anon/authenticated；pico_app 只看得到
-- line_user_id = pico.pico_me() 的列。pico_rules 全體共用唯讀；pico_ai_usage 是系統表（只給 service_role）。
do $$
declare t text;
begin
  foreach t in array array['pico_rules','pico_entities','pico_relations','pico_profile','pico_ai_usage'] loop
    execute format('alter table pico.%I enable row level security', t);
    execute format('alter table pico.%I force row level security', t);
    execute format('revoke all on table pico.%I from public, anon, authenticated, pico_app', t);
    execute format('grant all on table pico.%I to service_role', t);
  end loop;
  foreach t in array array['pico_entities','pico_relations'] loop
    execute format('grant select, insert, update, delete on table pico.%I to pico_app', t);
    execute format('create policy %I on pico.%I for all to pico_app
      using (line_user_id = pico.pico_me()) with check (line_user_id = pico.pico_me())', t || '_own', t);
  end loop;
end $$;

-- 畫像：本人唯讀（由每晚排程以 service_role 寫入）。
grant select on table pico.pico_profile to pico_app;
create policy pico_profile_own on pico.pico_profile for select to pico_app using (line_user_id = pico.pico_me());

-- 規則：全體共用、唯讀，沒有個人資料。
grant select on table pico.pico_rules to pico_app;
create policy pico_rules_read on pico.pico_rules for select to pico_app using (true);

-- pico_ai_usage：沒有 grant、沒有 policy 給 pico_app（和 pico_budget 一樣，只有 service_role）。

grant usage on all sequences in schema pico to pico_app, service_role;

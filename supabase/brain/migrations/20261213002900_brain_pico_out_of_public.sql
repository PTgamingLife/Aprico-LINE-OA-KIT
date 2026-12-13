-- 一次性：pico_* 原本建在 public（2026-12-13 早上），改放 pico schema 後清掉 public 的舊物件。
-- 當時皆為空表；在全新專案上重跑時這裡全是 if exists，不會動到任何東西。
drop function if exists public.pico_user(text);
drop function if exists public.pico_gift(text);
drop function if exists public.pico_refer(text, text);
drop function if exists public.pico_take(text, boolean);
do $$
declare t text;
begin
  foreach t in array array['pico_group_notes','pico_group_msgs','pico_group_members','pico_groups','pico_inbox',
    'pico_links','pico_invites','pico_users','pico_events','pico_messages','pico_memories','pico_iching','pico_gcal',
    'pico_vault','pico_vault_keys','pico_vault_log','pico_budget','pico_ticks'] loop
    execute format('drop table if exists public.%I', t);
  end loop;
end $$;
drop function if exists public.pico_my_groups();
drop function if exists public.pico_me();

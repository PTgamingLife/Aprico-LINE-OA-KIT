-- 每個群組可以讀我的大腦哪些範圍（2026-12-25）。
-- 會員中心「👥 群組」每個群組四個勾，和「連接其他 AI」同一套範圍（agenda／memory／memory_life／health），
-- 但預設全部不勾。只用在本人於這個群組發起的挑戰草稿（lm-challenge-ai）；草稿整個群組都看得到。
-- 範圍由資料庫自己查：程式只給「誰、哪個群組」，不能指定要讀什麼。只交出主題和專案的名稱，不給數量、人名、內容。
-- 只新增：一個欄位、三個函式，不改現有資料。

alter table pico.pico_group_members add column if not exists pico_scopes text[] not null default '{}';
alter table pico.pico_group_members drop constraint if exists pico_group_members_pico_scopes_check;
alter table pico.pico_group_members add constraint pico_group_members_pico_scopes_check
  check (pico_scopes <@ array['agenda', 'memory', 'memory_life', 'health']::text[] and cardinality(pico_scopes) <= 4);
comment on column pico.pico_group_members.pico_scopes is
  '這位會員開放給這個群組讀的大腦範圍：agenda 行程待辦備忘、memory 工作一般、memory_life 生活私人、health 健康；空的＝完全不讀（預設）';
grant update (pico_scopes) on table pico.pico_group_members to pico_app;

-- 一筆記憶實際算哪一層：家庭、興趣、心情、人際、生活一律算 L2（生活、私人），不改存的值。
create or replace function pico.pico_memory_layer(p_category text, p_layer text)
returns text language sql immutable set search_path = '' as $$
  select case when p_category in ('家庭', '興趣', '心情', '人際', '生活') then 'L2' else p_layer end;
$$;
revoke all on function pico.pico_memory_layer(text, text) from public, anon, authenticated;
grant execute on function pico.pico_memory_layer(text, text) to pico_app, service_role;
comment on function pico.pico_memory_layer(text, text) is '記憶實際算哪一層：生活類的類別一律 L2（生活、私人）';

-- 在開放的範圍裡出現過的人事物。只在沒開放的範圍（或只在原始聊天）出現的不會回傳。
create or replace function pico.pico_scope_entities(p_user text, p_scopes text[])
returns table (kind text, name text, aliases text[], hits bigint, last_seen timestamptz)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
begin
  perform pico.pico_brain_user(p_user);
  return query
  select e.kind, e.name, e.aliases, sum(r.count)::bigint, max(r.last_seen)
    from pico.pico_entities e
    join pico.pico_relations r on r.src_entity = e.id and r.line_user_id = p_user
    left join pico.pico_events v on r.dst_kind = 'event' and v.id = r.dst_id and v.line_user_id = p_user
    left join pico.pico_memories m on r.dst_kind = 'memory' and m.id = r.dst_id and m.line_user_id = p_user
    left join pico.pico_reports rp on r.dst_kind = 'report' and rp.id = r.dst_id and rp.line_user_id = p_user
   where e.line_user_id = p_user
     and ((v.id is not null and 'agenda' = any (p_scopes) and not v.archived and v.kind in ('event', 'todo', 'memo', 'remind'))
       or (rp.id is not null and 'memory' = any (p_scopes))
       or (m.id is not null and case
             when m.category = '健康' then 'health'
             when pico.pico_memory_layer(m.category, m.layer) = 'L2' then 'memory_life'
             else 'memory' end = any (p_scopes)))
   group by e.id, e.kind, e.name, e.aliases;
end $$;
revoke all on function pico.pico_scope_entities(text, text[]) from public, anon, authenticated;
grant execute on function pico.pico_scope_entities(text, text[]) to pico_app, service_role;
comment on function pico.pico_scope_entities(text, text[]) is '在開放範圍內的行程、記憶、報告裡出現過的人事物（沒開放的來源不算）';

-- 群組挑戰草稿用：這個人在這個群組開放的主題（最多 8 個），沒開放、沒加入、會員到期都回 null。
create or replace function public.lm_group_brain(p_user text, p_group text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_scopes text[]; v_topics jsonb;
begin
  select m.pico_scopes into v_scopes from pico.pico_group_members m
   where m.line_user_id = p_user and m.group_id = p_group;
  if coalesce(cardinality(v_scopes), 0) = 0 or not pico.pico_paid(p_user) then return null; end if;
  select jsonb_agg(t.name) into v_topics from (
    select s.name from pico.pico_scope_entities(p_user, v_scopes) s
     where s.kind in ('topic', 'project')
       -- 名稱裡有認識的人就不給。
       and not exists (
         select 1 from pico.pico_entities p, unnest(array_prepend(p.name, p.aliases)) n
          where p.line_user_id = p_user and p.kind = 'person' and char_length(n) >= 2 and strpos(s.name, n) > 0)
     order by s.hits desc, s.last_seen desc, s.name limit 8) t;
  return case when v_topics is null then null else jsonb_build_object('topics', v_topics) end;
end $$;
revoke all on function public.lm_group_brain(text, text) from public, anon, authenticated;
grant execute on function public.lm_group_brain(text, text) to service_role;
comment on function public.lm_group_brain(text, text) is '群組挑戰草稿可以參考的主題：只算本人在會員中心對這個群組開放的範圍；沒開放回 null';

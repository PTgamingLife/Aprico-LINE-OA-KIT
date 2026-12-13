-- 皮可大腦每晚整理（純 SQL，台北 03:17）：合併重複實體 → 清掉失效關係 → 衰減久未出現的關係 → 更新畫像。

create or replace function pico.pico_brain_nightly(p_now timestamptz default now())
returns jsonb language plpgsql set search_path = '' as $$
declare
  p record; merged integer := 0; decayed integer := 0; dropped integer := 0; profiles integer := 0;
begin
  -- 1. 合併：同一使用者、同類型，一個的名稱是另一個的名稱或別名 → 併進較早建立的那筆。
  for i in 1..500 loop
    select a.id as keep, b.id as gone into p
      from pico.pico_entities a join pico.pico_entities b
        on a.line_user_id = b.line_user_id and a.kind = b.kind and a.id < b.id
      where lower(b.name) = any (select lower(x) from unnest(a.aliases) x)
         or lower(a.name) = any (select lower(x) from unnest(b.aliases) x)
         or lower(a.name) = lower(b.name)
      limit 1;
    exit when not found;
    -- 會撞到唯一鍵的關係：數字加到保留的那筆，再刪掉。
    update pico.pico_relations k set count = k.count + g.count, weight = k.weight + g.weight,
        first_seen = least(k.first_seen, g.first_seen), last_seen = greatest(k.last_seen, g.last_seen)
      from pico.pico_relations g
      where g.src_entity = p.gone and k.src_entity = p.keep and k.line_user_id = g.line_user_id
        and k.dst_kind = g.dst_kind and k.dst_id = g.dst_id and k.label = g.label;
    delete from pico.pico_relations g using pico.pico_relations k
      where g.src_entity = p.gone and k.src_entity = p.keep and k.line_user_id = g.line_user_id
        and k.dst_kind = g.dst_kind and k.dst_id = g.dst_id and k.label = g.label;
    update pico.pico_relations set src_entity = p.keep where src_entity = p.gone;
    update pico.pico_relations k set count = k.count + g.count, weight = k.weight + g.weight,
        last_seen = greatest(k.last_seen, g.last_seen)
      from pico.pico_relations g
      where g.dst_kind = 'entity' and g.dst_id = p.gone and k.dst_kind = 'entity' and k.dst_id = p.keep
        and k.src_entity = g.src_entity and k.label = g.label;
    delete from pico.pico_relations g using pico.pico_relations k
      where g.dst_kind = 'entity' and g.dst_id = p.gone and k.dst_kind = 'entity' and k.dst_id = p.keep
        and k.src_entity = g.src_entity and k.label = g.label;
    update pico.pico_relations set dst_id = p.keep where dst_kind = 'entity' and dst_id = p.gone;
    delete from pico.pico_relations where src_entity = p.keep and dst_kind = 'entity' and dst_id = p.keep;
    update pico.pico_entities k set mentions = k.mentions + g.mentions,
        first_seen = least(k.first_seen, g.first_seen), last_seen = greatest(k.last_seen, g.last_seen),
        aliases = (select coalesce(array_agg(distinct x), '{}') from unnest(k.aliases || g.aliases || array[g.name]) x
                   where lower(x) <> lower(k.name))[1:10]
      from pico.pico_entities g where k.id = p.keep and g.id = p.gone;
    delete from pico.pico_entities where id = p.gone;
    merged := merged + 1;
  end loop;

  -- 2. 指向已刪除行程／記憶／訊息的關係。
  delete from pico.pico_relations r
    where r.dst_kind <> 'entity' and not pico.pico_brain_owns(r.line_user_id, r.dst_kind, r.dst_id);
  get diagnostics dropped = row_count;

  -- 3. 衰減：超過 30 天沒出現，每晚乘 0.97（最低 0.05）；很淡又只出現一次、半年沒出現的刪除。
  update pico.pico_relations set weight = greatest(0.05, weight * 0.97)
    where last_seen < p_now - interval '30 days' and weight > 0.05;
  get diagnostics decayed = row_count;
  delete from pico.pico_relations where weight <= 0.05 and count = 1 and last_seen < p_now - interval '180 days';
  delete from pico.pico_entities e where e.mentions <= 1 and e.last_seen < p_now - interval '180 days'
    and not exists (select 1 from pico.pico_relations r where r.src_entity = e.id or (r.dst_kind = 'entity' and r.dst_id = e.id));

  -- 4. 畫像。
  insert into pico.pico_profile (line_user_id, people, hours, topics, recent, updated_at)
  select u.line_user_id,
    coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'n', x.mentions) order by x.mentions desc)
      from (select name, mentions from pico.pico_entities where line_user_id = u.line_user_id and kind = 'person'
            and last_seen >= p_now - interval '90 days' order by mentions desc, last_seen desc limit 8) x), '[]'),
    coalesce((select jsonb_object_agg(x.slot, x.n) from (
      select case when v.time = '' then '整天' when v.time < '12:00' then '早上' when v.time < '18:00' then '下午' else '晚上' end as slot,
             count(*) as n
      from pico.pico_events v where v.line_user_id = u.line_user_id and v.kind = 'event'
        and v.day >= (p_now at time zone 'Asia/Taipei')::date - 90 group by 1) x), '{}'),
    coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'n', x.mentions) order by x.mentions desc)
      from (select name, mentions from pico.pico_entities where line_user_id = u.line_user_id and kind in ('topic','project')
            and last_seen >= p_now - interval '90 days' order by mentions desc, last_seen desc limit 8) x), '[]'),
    coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'kind', x.kind, 'n', x.n) order by x.n desc)
      from (select e.name, e.kind, count(*) as n from pico.pico_relations r join pico.pico_entities e on e.id = r.src_entity
            where r.line_user_id = u.line_user_id and r.last_seen >= p_now - interval '14 days'
            group by e.id, e.name, e.kind order by count(*) desc limit 8) x), '[]'),
    p_now
  from (select distinct line_user_id from pico.pico_entities
        union select distinct line_user_id from pico.pico_events where day >= (p_now at time zone 'Asia/Taipei')::date - 90) u
  on conflict (line_user_id) do update set people = excluded.people, hours = excluded.hours,
    topics = excluded.topics, recent = excluded.recent, updated_at = excluded.updated_at;
  get diagnostics profiles = row_count;

  return jsonb_build_object('merged', merged, 'orphans', dropped, 'decayed', decayed, 'profiles', profiles);
end $$;
revoke all on function pico.pico_brain_nightly(timestamptz) from public, anon, authenticated, pico_app;
grant execute on function pico.pico_brain_nightly(timestamptz) to service_role;

select cron.schedule('pico-brain-nightly', '17 19 * * *', $$select pico.pico_brain_nightly();$$);

-- 群組指令「挑戰結束」（2026-12-28）：發起人提早結束群組挑戰，照目前的打卡結算，群組和圖表頁顯示目前分數。
--   * 分數：每天最高 100 分，加總。新規則算有做的天；舊規則只算朋友確認過的，沒確認的另外列出（wait）。
--   * 自然滿 7 天的照舊；提早結束的才有 lm_ended_at。
--   * kind = 'gview'：群組成績卡「看分數」的連結，只能看已提早結束的這一個挑戰，沒有「我」，原本的第 7 天後 3 天失效。
-- 只給 service_role。
alter table public.lm_challenges
  add column if not exists lm_ended_at timestamptz,
  add column if not exists lm_ended_by text;

alter table public.lm_ch_links drop constraint if exists lm_ch_links_kind_check;
alter table public.lm_ch_links add constraint lm_ch_links_kind_check check (kind in ('invite', 'confirm', 'view', 'gview'));

-- 群組裡看到的名字：加入時記下的群組名字，沒有就寫身分。
create or replace function public.lm_ch_gname(p_ch uuid, p_member text)
 returns text language sql stable security definer set search_path to ''
as $function$
  select coalesce(nullif(btrim(m.display_name), ''), case m.role when 'owner' then '發起人' else '夥伴' end)
    from public.lm_challenge_members m where m.challenge_id = p_ch and m.member_id = p_member
$function$;

-- 結束群組挑戰。p_dry = true 只檢查能不能結束（確認卡用），什麼都不改。
create or replace function public.lm_ch_group_end(p_ch uuid, p_group text, p_member text, p_dry boolean default false, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; v_day int; v_scores jsonb;
begin
  select * into c from public.lm_challenges where id = p_ch for update;
  if not found or p_group is null or c.group_id is distinct from p_group then return jsonb_build_object('error','not_found'); end if;
  if c.owner_id is distinct from p_member then return jsonb_build_object('error','not_owner'); end if;
  if c.status not in ('pending','active') then return jsonb_build_object('error','already_closed'); end if;
  v_day := greatest(1, least(7, public.lm_tw_date(p_now) - c.start_date + 1));
  if p_dry then
    return jsonb_build_object('ok', true, 'dry', true, 'goal', c.goal, 'status', c.status, 'day_no', v_day, 'rules', c.lm_rules);
  end if;
  -- 還沒開始：沒有分數，直接取消。
  if c.status = 'pending' then
    update public.lm_challenges set status = 'cancelled', lm_ended_at = p_now, lm_ended_by = p_member, updated_at = p_now where id = c.id;
    update public.lm_ch_links set used_at = p_now where challenge_id = c.id and used_at is null;
    return jsonb_build_object('ok', true, 'cancelled', true, 'goal', c.goal);
  end if;
  -- 照目前的打卡結算。每個人的私訊通知不送，群組的成績卡就是結果。
  perform public.lm_ch_settle(c.id, p_now);
  update public.lm_challenges set lm_ended_at = p_now, lm_ended_by = p_member where id = c.id;
  -- 還在排隊、請朋友按確認的推播不用送了。
  update public.ob_queue q set sent_at = p_now, dropped = true
   where q.sent_at is null and q.kind = 'lm_confirm'
     and exists (select 1 from public.lm_ch_links l where l.challenge_id = c.id and l.kind = 'confirm'
                  and l.token_hash = encode(extensions.digest(substring(q.messages::text from '[?&]t=([0-9a-f]{48})'), 'sha256'), 'hex'));
  select coalesce(jsonb_agg(jsonb_build_object('name', public.lm_ch_gname(c.id, r.member_id), 'days', r.confirmed_days, 'score', r.total_score,
           'success', r.success, 'xp', r.xp_awarded, 'wait', case when c.lm_rules = 1 then
             (select count(*) from public.lm_challenge_checkins k where k.challenge_id = c.id and k.member_id = r.member_id and k.confirmed_by is null) else 0 end)
           order by r.total_score desc, r.confirmed_days desc, m.accepted_at, m.id), '[]') into v_scores
    from public.lm_challenge_results r join public.lm_challenge_members m on m.challenge_id = r.challenge_id and m.member_id = r.member_id
   where r.challenge_id = c.id and r.role <> 'supervisor';
  return jsonb_build_object('ok', true, 'goal', c.goal, 'day_no', v_day, 'rules', c.lm_rules, 'scores', v_scores,
    'view_until', c.end_date + 3,
    'view', public.lm_ch_new_link(c.id, p_member, 'gview', null, ((c.end_date + 4)::timestamp) at time zone 'Asia/Taipei'));
end $function$;

-- 續輪：提早結束的從隔天接（其他和 20261227000100 一樣）。
create or replace function public.lm_ch_renew(p_ch uuid, p_member text, p jsonb default '{}'::jsonb, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; m record; n record; h record; v_today date := public.lm_tw_date(p_now); v_id uuid := gen_random_uuid();
  v_target numeric := nullif(p->>'target','')::numeric; v_goal text := nullif(left(coalesce(p->>'goal',''),200),'');
  v_base numeric; v_start date; v_cnt int;
begin
  select * into c from public.lm_challenges where id = p_ch;
  if not found or c.lm_rules <> 2 or c.status not in ('active','done') then return jsonb_build_object('error','not_active'); end if;
  select * into m from public.lm_challenge_members where challenge_id = p_ch and member_id = p_member and role in ('owner','partner') and status = 'accepted';
  if not found then return jsonb_build_object('error','not_player'); end if;
  if c.status = 'active' and v_today < c.end_date then return jsonb_build_object('error','not_yet'); end if;
  if v_target is not null and (v_target <= 0 or v_target > 1000000) then return jsonb_build_object('error','bad_target'); end if;
  if not public.lm_hb_member(p_member, p_now) then return jsonb_build_object('error','need_member'); end if;
  if c.lm_mode = 'weight' then
    select * into h from public.lm_health_profiles where lm_user_id = p_member;
    if not found then return jsonb_build_object('error','no_health'); end if;
    if h.lm_gate_at < p_now - interval '27 days' then return jsonb_build_object('error','need_gate'); end if;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c.lm_chain::text, 66));
  -- 隊友已經開了下一輪就加入同一組。
  select * into n from public.lm_challenges where lm_chain = c.lm_chain and lm_round > c.lm_round and status in ('pending','active')
   order by lm_round desc limit 1;
  if found then
    if exists (select 1 from public.lm_challenge_members where challenge_id = n.id and member_id = p_member and status = 'accepted') then
      return jsonb_build_object('ok', true, 'already', true, 'challenge_id', n.id, 'round', n.lm_round, 'start_date', n.start_date); end if;
    select count(*) into v_cnt from public.lm_challenge_members where challenge_id = n.id and status <> 'declined';
    if v_cnt >= 10 then return jsonb_build_object('error','full'); end if;
    insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at, accepted_at, display_name, lm_remind, lm_target, lm_muted)
    values (n.id, p_member, 'partner', 'accepted', p_now, p_now, m.display_name, m.lm_remind, coalesce(v_target, m.lm_target), false)
    on conflict (challenge_id, member_id) do update set status = 'accepted', accepted_at = p_now, lm_left_at = null;
    return jsonb_build_object('ok', true, 'joined', true, 'challenge_id', n.id, 'round', n.lm_round, 'start_date', n.start_date);
  end if;
  -- 「挑戰結束」提早停的：從停下來的隔天接，不用等原本的第 7 天。
  v_start := greatest(least(c.end_date, coalesce(public.lm_tw_date(c.lm_ended_at), c.end_date)) + 1, v_today);
  -- 改人數時連目標一起改（v_goal）；只是加減量就記在這個人身上，挑戰的目標不變。
  v_base := case when v_goal is not null and v_target is not null then v_target else c.daily_target end;
  select coalesce(max(lm_round), c.lm_round) + 1 into v_cnt from public.lm_challenges where lm_chain = c.lm_chain;
  insert into public.lm_challenges (id, tenant_id, owner_id, category, goal, process, restrict_rules, metric_name, metric_unit, daily_target,
     direction, ai_draft, start_date, status, invite_expires_at, lm_rules, lm_mode, lm_setup, lm_chain, lm_round)
  values (v_id, c.tenant_id, p_member, c.category, coalesce(v_goal, c.goal), coalesce(nullif(p->>'process',''), c.process), c.restrict_rules,
     c.metric_name, c.metric_unit, v_base, c.direction, c.ai_draft, v_start, case when v_start <= v_today then 'active' else 'pending' end,
     p_now, 2, c.lm_mode, c.lm_setup || case when jsonb_typeof(p->'setup') = 'object' then p->'setup' else '{}'::jsonb end, c.lm_chain, v_cnt);
  insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at, accepted_at, display_name, lm_remind, lm_target)
  values (v_id, p_member, 'owner', 'accepted', p_now, p_now, m.display_name, m.lm_remind,
     case when v_goal is not null and v_target is not null then null else coalesce(v_target, m.lm_target) end);
  return jsonb_build_object('ok', true, 'challenge_id', v_id, 'round', v_cnt, 'start_date', v_start);
end $function$;

-- 提醒和「繼續挑戰」用的資料：提早結束的停在結束那天（其他和 20261227000100 一樣）。
create or replace function public.lm_habit_load(p_users text[], p_now timestamptz default now(), p_ended boolean default false)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'member', m.member_id, 'role', m.role, 'goal', c.goal, 'category', c.category, 'mode', c.lm_mode, 'setup', c.lm_setup,
    'process', c.process, 'metric', c.metric_name, 'unit', coalesce(c.metric_unit,''), 'base', c.daily_target, 'target', coalesce(m.lm_target, c.daily_target),
    'direction', c.direction, 'status', c.status, 'round', c.lm_round, 'start', c.start_date, 'end', c.end_date,
    'day', least(public.lm_tw_date(p_now), coalesce(public.lm_tw_date(c.lm_ended_at), public.lm_tw_date(p_now))) - c.start_date + 1,
    'joined', greatest(1, public.lm_tw_date(coalesce(m.accepted_at, c.created_at)) - c.start_date + 1),
    'paused', c.lm_paused_on is not null, 'muted', m.lm_muted, 'remind', m.lm_remind, 'asked', m.lm_asked_at is not null,
    'players', (select count(*) from public.lm_challenge_members x where x.challenge_id = c.id and x.status = 'accepted' and x.role in ('owner','partner')),
    'total', public.lm_hb_total(c.lm_chain, m.member_id),
    'rounds', (select jsonb_agg(jsonb_build_object('r', r.lm_round, 's', r.start_date - r.lm_paused_days, 'e', least(r.end_date, coalesce(public.lm_tw_date(r.lm_ended_at), r.end_date))) order by r.lm_round)
                 from public.lm_challenges r join public.lm_challenge_members rm on rm.challenge_id = r.id and rm.member_id = m.member_id
                where r.lm_chain = c.lm_chain and r.lm_round <= c.lm_round and rm.status = 'accepted'),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('r', r.lm_round, 'd', k.day_no, 'v', k.value, 'ok', coalesce(k.lm_done, false)) order by r.lm_round, k.day_no), '[]')
               from public.lm_challenge_checkins k join public.lm_challenges r on r.id = k.challenge_id
              where r.lm_chain = c.lm_chain and k.member_id = m.member_id),
    'rv', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'r', r.lm_round, 'd', v.lm_day_no, 'k', v.lm_kind, 'a', v.lm_answers) order by r.lm_round, v.lm_day_no), '[]')
             from public.lm_reviews v join public.lm_challenges r on r.id = v.challenge_id
            where r.lm_chain = c.lm_chain and r.lm_round >= c.lm_round - 1 and v.lm_member_id = m.member_id)
  ) order by c.created_at), '[]'::jsonb)
  from public.lm_challenge_members m join public.lm_challenges c on c.id = m.challenge_id
  where m.member_id = any(p_users) and m.status = 'accepted' and m.role in ('owner','partner') and c.lm_rules = 2
    and (c.status = 'active'
         or (p_ended and c.status = 'done' and not exists (
               select 1 from public.lm_challenges n join public.lm_challenge_members nm on nm.challenge_id = n.id
                where n.lm_chain = c.lm_chain and n.lm_round > c.lm_round and nm.member_id = m.member_id and nm.status = 'accepted')))
$function$;

-- ---------- 健康資料 ----------
create or replace function public.lm_health_open(p_user text, p jsonb, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if p_user is null or p_user !~ '^U[0-9a-f]{32}$' or p->>'consent_at' is null then return jsonb_build_object('error','bad_input'); end if;
  if coalesce(p->>'band','') not in ('keep','lose','lose27') then return jsonb_build_object('error','not_fit'); end if;
  insert into public.lm_health_profiles (lm_user_id, lm_height_cm, lm_metric, lm_band, lm_consent_ver, lm_consent_at, lm_gate_at, updated_at)
  values (p_user, (p->>'height')::numeric, p->>'metric', p->>'band', coalesce((p->>'consent_ver')::int, 1), (p->>'consent_at')::timestamptz, p_now, p_now)
  on conflict (lm_user_id) do update set lm_height_cm = excluded.lm_height_cm, lm_metric = excluded.lm_metric, lm_band = excluded.lm_band,
    lm_consent_ver = excluded.lm_consent_ver, lm_consent_at = excluded.lm_consent_at, lm_gate_at = p_now, updated_at = p_now;
  if p->>'metric' = 'weight' and p->>'weight' is not null then
    insert into public.lm_health_logs (lm_user_id, lm_day, lm_metric, lm_value)
    values (p_user, public.lm_tw_date(p_now), 'weight', (p->>'weight')::numeric)
    on conflict (lm_user_id, lm_metric, lm_day) do update set lm_value = excluded.lm_value;
  end if;
  return jsonb_build_object('ok', true);
end $function$;

-- 圖表頁：多給 lm_ended、每人總分，和群組用的連結（其他和 20261227000100 一樣）。
create or replace function public.lm_ch_board(p_view text, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare l record; c record; v_today date := public.lm_tw_date(p_now); v_all boolean;
begin
  if p_view is null or p_view !~ '^[0-9a-f]{48}$' then return jsonb_build_object('error','link_invalid'); end if;
  select * into l from public.lm_ch_links
   where token_hash = encode(extensions.digest(p_view, 'sha256'), 'hex') and kind in ('view', 'gview') and expires_at > p_now;
  if not found then return jsonb_build_object('error','link_invalid'); end if;
  select * into c from public.lm_challenges where id = l.challenge_id;
  if not found or c.status not in ('pending','active','done') then return jsonb_build_object('error','challenge_closed'); end if;
  -- gview：群組成績卡上的「看分數」，誰打開都一樣，沒有「我」。
  v_all := l.kind = 'gview';
  if v_all and c.lm_ended_at is null then return jsonb_build_object('error','link_invalid'); end if;
  if not v_all and not exists (select 1 from public.lm_challenge_members m
                  where m.challenge_id = c.id and m.member_id = l.member_id and m.status = 'accepted') then
    return jsonb_build_object('error','link_invalid'); end if;
  -- 提早結束的停在結束那天。
  if c.lm_ended_at is not null then v_today := least(v_today, public.lm_tw_date(c.lm_ended_at)); end if;
  return jsonb_build_object(
    'lmb_challenge', jsonb_build_object(
      'goal', c.goal, 'category', c.category, 'metric_name', c.metric_name, 'metric_unit', c.metric_unit,
      'daily_target', c.daily_target, 'direction', c.direction, 'start_date', c.start_date, 'end_date', c.end_date,
      'status', c.status, 'days', coalesce(c.days, 7), 'lm_rules', c.lm_rules, 'lm_round', c.lm_round, 'lm_ended', c.lm_ended_at is not null,
      'day_no', least(coalesce(c.days, 7), greatest(0, v_today - c.start_date + 1))),
    'lmb_members', (select coalesce(jsonb_agg(x.j order by x.me desc, x.role <> 'owner', x.label), '[]') from (
      select m.role, (not v_all and m.member_id = l.member_id) as me,
        case when v_all then public.lm_ch_gname(c.id, m.member_id) when m.member_id = l.member_id then '我' else public.lm_ch_name(l.member_id, m.member_id) end as label,
        jsonb_build_object(
          'label', case when v_all then public.lm_ch_gname(c.id, m.member_id) when m.member_id = l.member_id then '我' else public.lm_ch_name(l.member_id, m.member_id) end,
          'role', m.role, 'me', not v_all and m.member_id = l.member_id,
          'days', (select coalesce(jsonb_agg(jsonb_build_object('day', k.day_no, 'value', k.value,
                     'confirmed', case when c.lm_rules = 2 then coalesce(k.lm_done, false) else k.confirmed_by is not null end)
                     || case when c.lm_rules = 2 then jsonb_build_object('done', coalesce(k.lm_done, false)) else '{}'::jsonb end order by k.day_no), '[]')
                   from public.lm_challenge_checkins k where k.challenge_id = c.id and k.member_id = m.member_id),
          'result', (select jsonb_build_object('confirmed_days', r.confirmed_days, 'success', r.success, 'xp', r.xp_awarded, 'total_score', r.total_score)
                     from public.lm_challenge_results r where r.challenge_id = c.id and r.member_id = m.member_id)
        ) as j
      from public.lm_challenge_members m where m.challenge_id = c.id and m.status = 'accepted') x),
    'lmb_now', p_now);
end $function$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('lm_ch_gname','lm_ch_group_end','lm_ch_renew','lm_habit_load','lm_ch_board') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

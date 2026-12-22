-- 群組挑戰（2026-12-22）：發起人在群組說「發起挑戰」，送出後皮可在群組貼招募卡，
-- Aprico 付費會員回「+1」就以「一起挑戰」加入（不用先串接）。
-- 規則：送出後 24 小時內可以 +1；整組（含發起人，婉拒的不算）最多 10 人；
--       24 小時內沒人 +1 就自動取消（私訊發起的挑戰維持 48 小時）。
-- 名字：群組加入的人沒有串接暱稱，記下他在群組的顯示名稱（display_name），只給同一個挑戰的人看。
-- 只給 service_role（lm-challenge 呼叫）。

alter table public.lm_challenges add column if not exists group_id text;
alter table public.lm_challenges drop constraint if exists lm_challenges_group_id_check;
alter table public.lm_challenges add constraint lm_challenges_group_id_check
  check (group_id is null or group_id ~ '^[CR][0-9a-f]{32}$');
create index if not exists lm_challenges_group_idx on public.lm_challenges (group_id) where group_id is not null;
alter table public.lm_challenge_members add column if not exists display_name text;

-- 群組發起：不用先選人，invite_expires_at = 24 小時。
create or replace function public.lm_ch_group_create(p jsonb, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_owner text := p->>'owner';
  v_group text := p->>'group_id';
  v_today date := public.lm_tw_date(p_now);
  v_start date := coalesce((p->>'start_date')::date, v_today + 1);
  v_ch uuid; v_exp timestamptz := p_now + interval '24 hours';
  v_proc text; v_rest text;
begin
  if v_owner is null or v_owner !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('error','bad_owner'); end if;
  if v_group is null or v_group !~ '^[CR][0-9a-f]{32}$' then return jsonb_build_object('error','bad_group'); end if;
  if coalesce(p->>'category','') not in ('contacts','health','assets','skills') then return jsonb_build_object('error','bad_category'); end if;
  if length(coalesce(p->>'goal','')) not between 1 and 200 then return jsonb_build_object('error','bad_goal'); end if;
  if length(coalesce(p->>'metric_name','')) not between 1 and 40 then return jsonb_build_object('error','bad_metric'); end if;
  if coalesce((p->>'daily_target')::numeric, 0) <= 0 then return jsonb_build_object('error','bad_target'); end if;
  if coalesce(p->>'direction','up') not in ('up','down') then return jsonb_build_object('error','bad_direction'); end if;
  if v_start < v_today or v_start > v_today + 7 then return jsonb_build_object('error','bad_start_date'); end if;
  select string_agg(x, E'\n') into v_proc from jsonb_array_elements_text(case when jsonb_typeof(p->'process')='array' then p->'process' else '[]' end) x;
  select string_agg(x, E'\n') into v_rest from jsonb_array_elements_text(case when jsonb_typeof(p->'restrict_rules')='array' then p->'restrict_rules' else '[]' end) x;
  insert into public.lm_challenges (owner_id, category, goal, process, restrict_rules, metric_name, metric_unit,
     daily_target, direction, ai_draft, start_date, status, invite_expires_at, group_id)
  values (v_owner, p->>'category', left(p->>'goal',200), coalesce(v_proc, p->>'process'), coalesce(v_rest, p->>'restrict_rules'),
     left(p->>'metric_name',40), left(p->>'metric_unit',10), (p->>'daily_target')::numeric, coalesce(p->>'direction','up'),
     p->'ai_draft', v_start, 'pending', v_exp, v_group)
  returning id into v_ch;
  insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at, accepted_at, display_name)
  values (v_ch, v_owner, 'owner', 'accepted', p_now, p_now, nullif(left(btrim(coalesce(p->>'owner_name','')), 40), ''));
  return jsonb_build_object('challenge_id', v_ch, 'goal', left(p->>'goal',200), 'start_date', v_start,
    'invite_expires_at', v_exp, 'created_at', p_now);
end $function$;

-- 群組 +1：同一個群組的挑戰、送出後 24 小時內、付費會員、整組最多 10 人。
create or replace function public.lm_ch_group_join(p_ch uuid, p_group text, p_member text, p_name text,
  p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; m record; v_had boolean; v_n int; v_day int; v_name text := nullif(left(btrim(coalesce(p_name,'')), 40), '');
begin
  if p_member is null or p_member !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('error','bad_member'); end if;
  select * into c from public.lm_challenges where id = p_ch for update;
  if not found or c.group_id is null or c.group_id is distinct from p_group then return jsonb_build_object('error','not_found'); end if;
  if c.status not in ('pending','active') then return jsonb_build_object('error','challenge_closed'); end if;
  if p_now >= c.created_at + interval '24 hours' then return jsonb_build_object('error','add_closed'); end if;
  if p_member = c.owner_id then return jsonb_build_object('error','owner'); end if;
  select * into m from public.lm_challenge_members where challenge_id = c.id and member_id = p_member;
  v_had := found;
  if v_had and m.status = 'accepted' then return jsonb_build_object('error','already_in'); end if;
  if not pico.pico_paid(p_member) then return jsonb_build_object('error','not_paid'); end if;
  select count(*) into v_n from public.lm_challenge_members
   where challenge_id = c.id and status <> 'declined' and member_id <> p_member;
  if v_n >= 10 then return jsonb_build_object('error','full'); end if;
  if v_had then
    -- 之前被私訊邀請（還沒回）或婉拒過：+1 就算加入，角色照邀請的；婉拒過的改成一起挑戰。
    update public.lm_challenge_members
       set status = 'accepted', accepted_at = p_now,
           role = case when status = 'declined' then 'partner' else role end,
           display_name = coalesce(v_name, display_name)
     where id = m.id;
    update public.lm_ch_links set used_at = p_now
     where challenge_id = c.id and member_id = p_member and kind = 'invite' and used_at is null;
  else
    insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at, accepted_at, display_name)
    values (c.id, p_member, 'partner', 'accepted', p_now, p_now, v_name);
  end if;
  if c.status = 'pending' and c.start_date <= public.lm_tw_date(p_now) then
    update public.lm_challenges set status = 'active', updated_at = p_now where id = c.id;
    c.status := 'active';
  end if;
  v_day := case when c.status = 'active' then greatest(1, least(7, (public.lm_tw_date(p_now) - c.start_date) + 1)) end;
  return jsonb_build_object('ok', true, 'challenge_id', c.id, 'goal', c.goal, 'status', c.status, 'day_no', v_day,
    'start_date', c.start_date, 'count', v_n + 1,
    'notify', jsonb_build_array(jsonb_build_object('to', c.owner_id, 'text',
      coalesce(v_name, public.lm_ch_name(c.owner_id, p_member)) || ' 在群組 +1，加入了你的挑戰「' || c.goal || '」')));
end $function$;

-- 名字：串接暱稱優先；沒有的話，用他在同一個挑戰裡（群組加入時）留下的顯示名稱。
create or replace function public.lm_ch_name(p_viewer text, p_other text)
 returns text
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(
    (select coalesce(nullif(l.nickname,''), nullif(l.their_name,''))
       from pico.pico_links l where l.owner = p_viewer and l.friend = p_other
      order by (l.status = 'active') desc, l.id desc limit 1),
    (select m.display_name from public.lm_challenge_members m
      where m.member_id = p_other and coalesce(m.display_name, '') <> ''
        and exists (select 1 from public.lm_challenge_members v where v.challenge_id = m.challenge_id and v.member_id = p_viewer)
      order by m.accepted_at desc nulls last limit 1),
    '朋友')
$function$;

-- tick：群組挑戰的取消訊息寫「24 小時內沒有人 +1」；其他照舊（正式版 2026-12-22 內容）。
create or replace function public.lm_ch_tick(p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; v_notify jsonb := '[]'; v_today date := public.lm_tw_date(p_now);
begin
  for c in select * from public.lm_challenges ch where ch.status = 'pending' and ch.invite_expires_at <= p_now
            and not exists (select 1 from public.lm_challenge_members m where m.challenge_id = ch.id and m.role <> 'owner' and m.status = 'accepted') loop
    update public.lm_challenges set status = 'cancelled', updated_at = p_now where id = c.id;
    update public.lm_ch_links set used_at = p_now where challenge_id = c.id and used_at is null;
    v_notify := v_notify || jsonb_build_object('to', c.owner_id, 'text',
      case when c.group_id is not null
           then '挑戰「' || c.goal || '」24 小時內沒有人 +1，已自動取消。'
           else '挑戰「' || c.goal || '」48 小時內沒有人接受，已自動取消。' end);
  end loop;
  for c in select * from public.lm_challenges ch where ch.status = 'pending' and ch.start_date <= v_today
            and exists (select 1 from public.lm_challenge_members m where m.challenge_id = ch.id and m.role <> 'owner' and m.status = 'accepted') loop
    update public.lm_challenges set status = 'active', updated_at = p_now where id = c.id;
    v_notify := v_notify || (select coalesce(jsonb_agg(jsonb_build_object('to', m.member_id, 'text', '挑戰「' || c.goal || '」今天開始，第 1 天記得打卡。')), '[]')
                             from public.lm_challenge_members m where m.challenge_id = c.id and m.status = 'accepted');
  end loop;
  for c in select * from public.lm_challenges ch where ch.status = 'active'
            and (p_now >= ((ch.end_date + 3)::timestamp) at time zone 'Asia/Taipei'
                 or (p_now >= ((ch.end_date + 1)::timestamp + interval '12 hours') at time zone 'Asia/Taipei'
                     and not exists (select 1 from public.lm_challenge_checkins k where k.challenge_id = ch.id
                                      and k.confirmed_by is null and k.reported_at + interval '36 hours' > p_now))) loop
    v_notify := v_notify || public.lm_ch_settle(c.id, p_now);
  end loop;
  return v_notify;
end $function$;

revoke all on function public.lm_ch_group_create(jsonb, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.lm_ch_group_create(jsonb, timestamp with time zone) to service_role;
revoke all on function public.lm_ch_group_join(uuid, text, text, text, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.lm_ch_group_join(uuid, text, text, text, timestamp with time zone) to service_role;
revoke all on function public.lm_ch_name(text, text) from public, anon, authenticated;
grant execute on function public.lm_ch_name(text, text) to service_role;
revoke all on function public.lm_ch_tick(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.lm_ch_tick(timestamp with time zone) to service_role;

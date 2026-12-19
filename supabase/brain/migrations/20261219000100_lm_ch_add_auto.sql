-- 7 天挑戰「加入挑戰」：發起人在送出邀請後 24 小時內追加邀請串接的朋友。
-- 整組（發起人、一起挑戰、監督者、還沒回覆的人；婉拒的不算）最多 10 人。
-- lm_ch_create：一次邀請從 1–5 位放寬到 1–9 位（加上發起人剛好 10 人），其餘和正式版一樣。

create or replace function public.lm_ch_create(p jsonb, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_owner text := p->>'owner';
  v_today date := public.lm_tw_date(p_now);
  v_start date := coalesce((p->>'start_date')::date, v_today + 1);
  v_ch uuid; v_exp timestamptz := p_now + interval '48 hours';
  v_inv jsonb; v_out jsonb := '[]'; v_m text; v_role text; v_seen text[] := '{}';
  v_proc text; v_rest text;
begin
  if v_owner is null or v_owner !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('error','bad_owner'); end if;
  if coalesce(p->>'category','') not in ('contacts','health','assets','skills') then return jsonb_build_object('error','bad_category'); end if;
  if length(coalesce(p->>'goal','')) not between 1 and 200 then return jsonb_build_object('error','bad_goal'); end if;
  if length(coalesce(p->>'metric_name','')) not between 1 and 40 then return jsonb_build_object('error','bad_metric'); end if;
  if coalesce((p->>'daily_target')::numeric, 0) <= 0 then return jsonb_build_object('error','bad_target'); end if;
  if coalesce(p->>'direction','up') not in ('up','down') then return jsonb_build_object('error','bad_direction'); end if;
  if v_start < v_today or v_start > v_today + 7 then return jsonb_build_object('error','bad_start_date'); end if;
  if jsonb_typeof(p->'invitees') is distinct from 'array' or jsonb_array_length(p->'invitees') not between 1 and 9 then
    return jsonb_build_object('error','need_1_to_9_invitees'); end if;
  for v_inv in select * from jsonb_array_elements(p->'invitees') loop
    v_m := v_inv->>'member_id'; v_role := coalesce(v_inv->>'role','');
    if v_role not in ('partner','supervisor') then return jsonb_build_object('error','bad_role'); end if;
    if v_m is null or v_m = v_owner or v_m = any(v_seen) then return jsonb_build_object('error','bad_invitee'); end if;
    if not exists (select 1 from pico.pico_links l where l.status = 'active'
                    and ((l.owner = v_owner and l.friend = v_m) or (l.owner = v_m and l.friend = v_owner))) then
      return jsonb_build_object('error','not_linked'); end if;
    v_seen := v_seen || v_m;
  end loop;
  select string_agg(x, E'\n') into v_proc from jsonb_array_elements_text(case when jsonb_typeof(p->'process')='array' then p->'process' else '[]' end) x;
  select string_agg(x, E'\n') into v_rest from jsonb_array_elements_text(case when jsonb_typeof(p->'restrict_rules')='array' then p->'restrict_rules' else '[]' end) x;
  insert into public.lm_challenges (owner_id, category, goal, process, restrict_rules, metric_name, metric_unit,
     daily_target, direction, ai_draft, start_date, status, invite_expires_at)
  values (v_owner, p->>'category', left(p->>'goal',200), coalesce(v_proc, p->>'process'), coalesce(v_rest, p->>'restrict_rules'),
     left(p->>'metric_name',40), left(p->>'metric_unit',10), (p->>'daily_target')::numeric, coalesce(p->>'direction','up'),
     p->'ai_draft', v_start, 'pending', v_exp)
  returning id into v_ch;
  insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at, accepted_at)
  values (v_ch, v_owner, 'owner', 'accepted', p_now, p_now);
  for v_inv in select * from jsonb_array_elements(p->'invitees') loop
    insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at)
    values (v_ch, v_inv->>'member_id', v_inv->>'role', 'invited', p_now);
    v_out := v_out || jsonb_build_object('to', v_inv->>'member_id', 'role', v_inv->>'role',
      'from_name', public.lm_ch_name(v_inv->>'member_id', v_owner),
      'token', public.lm_ch_new_link(v_ch, v_inv->>'member_id', 'invite', null, v_exp));
  end loop;
  return jsonb_build_object('challenge_id', v_ch, 'goal', left(p->>'goal',200), 'start_date', v_start, 'invite_expires_at', v_exp, 'invites', v_out);
end $function$;

-- 加人：只有發起人；挑戰在等待或進行中；送出邀請（created_at）後 24 小時內；整組最多 10 人；
-- 只能邀串接中的朋友；已在名單裡的（含婉拒過的）不能再邀。
-- 邀請連結 48 小時有效，但不超過挑戰第 7 天結束（台北時間）。
create or replace function public.lm_ch_add(p_owner text, p_ch uuid, p_invitees jsonb, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  c record; v_n int; v_inv jsonb; v_m text; v_role text; v_seen text[] := '{}'; v_out jsonb := '[]';
  v_exp timestamptz; v_day int;
begin
  if p_owner is null or p_owner !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('error','bad_owner'); end if;
  select * into c from public.lm_challenges where id = p_ch for update;
  if not found or c.owner_id <> p_owner then return jsonb_build_object('error','not_owner'); end if;
  if c.status not in ('pending','active') then return jsonb_build_object('error','challenge_closed'); end if;
  if p_now >= c.created_at + interval '24 hours' then return jsonb_build_object('error','add_closed'); end if;
  if jsonb_typeof(p_invitees) is distinct from 'array' or jsonb_array_length(p_invitees) not between 1 and 9 then
    return jsonb_build_object('error','need_1_to_9_invitees'); end if;
  select count(*) into v_n from public.lm_challenge_members where challenge_id = p_ch and status <> 'declined';
  if v_n + jsonb_array_length(p_invitees) > 10 then
    return jsonb_build_object('error','full', 'left', greatest(0, 10 - v_n)); end if;
  for v_inv in select * from jsonb_array_elements(p_invitees) loop
    v_m := v_inv->>'member_id'; v_role := coalesce(v_inv->>'role','');
    if v_role not in ('partner','supervisor') then return jsonb_build_object('error','bad_role'); end if;
    if v_m is null or v_m !~ '^U[0-9a-f]{32}$' or v_m = p_owner or v_m = any(v_seen) then return jsonb_build_object('error','bad_invitee'); end if;
    if exists (select 1 from public.lm_challenge_members where challenge_id = p_ch and member_id = v_m) then
      return jsonb_build_object('error','already_in'); end if;
    if not exists (select 1 from pico.pico_links l where l.status = 'active'
                    and ((l.owner = p_owner and l.friend = v_m) or (l.owner = v_m and l.friend = p_owner))) then
      return jsonb_build_object('error','not_linked'); end if;
    v_seen := v_seen || v_m;
  end loop;
  v_exp := least(p_now + interval '48 hours', ((c.start_date + 7)::timestamp) at time zone 'Asia/Taipei');
  v_day := case when c.status = 'active' then greatest(1, least(7, (public.lm_tw_date(p_now) - c.start_date) + 1)) end;
  for v_inv in select * from jsonb_array_elements(p_invitees) loop
    insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at)
    values (p_ch, v_inv->>'member_id', v_inv->>'role', 'invited', p_now);
    v_out := v_out || jsonb_build_object('to', v_inv->>'member_id', 'role', v_inv->>'role',
      'from_name', public.lm_ch_name(v_inv->>'member_id', p_owner),
      'token', public.lm_ch_new_link(p_ch, v_inv->>'member_id', 'invite', null, v_exp));
  end loop;
  return jsonb_build_object('challenge_id', p_ch, 'goal', c.goal, 'start_date', c.start_date, 'status', c.status,
    'day_no', v_day, 'invites', v_out);
end $function$;

revoke all on function public.lm_ch_create(jsonb, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.lm_ch_create(jsonb, timestamp with time zone) to service_role;
revoke all on function public.lm_ch_add(text, uuid, jsonb, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.lm_ch_add(text, uuid, jsonb, timestamp with time zone) to service_role;

-- 聊天自動打卡：AI 判斷的費用記成 purpose challenge_auto，會員／試用者扣每月額度（pico_take 只排除 backfill、embed）。
alter table pico.pico_ai_usage drop constraint if exists pico_ai_usage_purpose_check;
alter table pico.pico_ai_usage add constraint pico_ai_usage_purpose_check
  check (purpose in ('chat','question','record','organize','image','backfill','embed','group','group_digest','challenge','challenge_auto'));

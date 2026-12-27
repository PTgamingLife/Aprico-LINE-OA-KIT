-- 挑戰改版第一版（2026-12-27）：一輪 7 天、可以續輪、累積「有做的天數」到 66 天。
-- 規則：
--   * 新發起的挑戰 lm_rules = 2；改版前的（lm_rules = 1）照舊規則跑完，不受影響。
--   * lm_rules = 2：自己打卡就算數，朋友確認是加分（+5 XP）；一輪做到 5 天算成功；一個人也能做。
--   * 續輪只給會員和試用中的人；第一輪所有人都能做。中斷不歸零。
--   * 每晚復盤的答案、身體數值另外存（lm_reviews、lm_health_*），只有本人看得到，不進皮可大腦。
--   * 健康資料：同意才存；減重挑戰結束 30 天後自動刪，也可以隨時自己刪。
-- 只給 service_role；新的表 RLS 開著、沒有 policy。

-- ---------- 欄位 ----------
alter table public.lm_challenges
  add column if not exists lm_rules int not null default 1,
  add column if not exists lm_mode text,
  add column if not exists lm_setup jsonb not null default '{}'::jsonb,
  add column if not exists lm_chain uuid,
  add column if not exists lm_round int not null default 1,
  add column if not exists lm_paused_on date,
  add column if not exists lm_paused_days int not null default 0;
alter table public.lm_challenges drop constraint if exists lm_challenges_lm_rules_check;
alter table public.lm_challenges add constraint lm_challenges_lm_rules_check check (lm_rules in (1, 2));
-- lm_mode：同一類裡的做法（weight 減重瘦身、habit 一般習慣…）；以後的專長做法直接用新的名字接上來。
alter table public.lm_challenges drop constraint if exists lm_challenges_lm_mode_check;
alter table public.lm_challenges add constraint lm_challenges_lm_mode_check check (lm_mode is null or lm_mode ~ '^[a-z_]{1,20}$');
alter table public.lm_challenges drop constraint if exists lm_challenges_lm_round_check;
alter table public.lm_challenges add constraint lm_challenges_lm_round_check check (lm_round between 1 and 999);
create unique index if not exists lm_challenges_chain_idx on public.lm_challenges (lm_chain, lm_round) where lm_chain is not null;

alter table public.lm_challenge_members
  add column if not exists lm_remind text not null default 'both',
  add column if not exists lm_target numeric,
  add column if not exists lm_muted boolean not null default false,
  add column if not exists lm_asked_at timestamptz,
  add column if not exists lm_left_at timestamptz;
alter table public.lm_challenge_members drop constraint if exists lm_challenge_members_lm_remind_check;
alter table public.lm_challenge_members add constraint lm_challenge_members_lm_remind_check
  check (lm_remind in ('both', 'morning', 'night', 'none'));
alter table public.lm_challenge_members drop constraint if exists lm_challenge_members_lm_target_check;
alter table public.lm_challenge_members add constraint lm_challenge_members_lm_target_check check (lm_target is null or lm_target > 0);

alter table public.lm_challenge_checkins add column if not exists lm_done boolean;

-- 朋友確認的加分。
alter table public.lm_xp_events drop constraint if exists lm_xp_events_source_check;
alter table public.lm_xp_events add constraint lm_xp_events_source_check
  check (source in ('brain', 'challenge', 'supervise', 'confirm'));

-- 發起流程多了幾步。
alter table public.lm_ch_drafts drop constraint if exists lm_ch_drafts_step_check;
alter table public.lm_ch_drafts add constraint lm_ch_drafts_step_check
  check (step in ('cat', 'goal', 'draft', 'friends', 'role', 'date', 'confirm',
                  'count', 'purpose', 'mode', 'consent', 'metric', 'body', 'safe', 'gate'));

-- ---------- 新的表 ----------
create table if not exists public.lm_reviews (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.lm_challenges (id) on delete cascade,
  lm_member_id text not null check (lm_member_id ~ '^U[0-9a-f]{32}$'),
  lm_day_no int not null check (lm_day_no between 1 and 7),
  lm_kind text not null default 'night' check (lm_kind in ('night', 'week')),
  lm_answers jsonb not null default '{}'::jsonb check (jsonb_typeof(lm_answers) = 'object' and pg_column_size(lm_answers) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (challenge_id, lm_member_id, lm_day_no, lm_kind)
);
create index if not exists lm_reviews_member_idx on public.lm_reviews (lm_member_id, updated_at desc);
comment on table public.lm_reviews is '挑戰復盤答案：只有本人看得到，不給隊友、群組、圖表頁、皮可大腦或外部 AI';

create table if not exists public.lm_health_profiles (
  lm_user_id text primary key check (lm_user_id ~ '^U[0-9a-f]{32}$'),
  lm_height_cm numeric not null check (lm_height_cm between 100 and 250),
  lm_metric text not null check (lm_metric in ('weight', 'bodyfat', 'visceral')),
  lm_band text not null check (lm_band in ('keep', 'lose', 'lose27')),
  lm_consent_ver int not null,
  lm_consent_at timestamptz not null,
  lm_gate_at timestamptz not null,
  updated_at timestamptz not null default now()
);
comment on table public.lm_health_profiles is '減重瘦身：身高、選記的一項數值、BMI 範圍（不存算 BMI 用的那次體重）；本人同意才有';

create table if not exists public.lm_health_logs (
  id bigint generated always as identity primary key,
  lm_user_id text not null references public.lm_health_profiles (lm_user_id) on delete cascade,
  lm_day date not null,
  lm_metric text not null check (lm_metric in ('weight', 'bodyfat', 'visceral')),
  lm_value numeric not null check (lm_value > 0 and lm_value <= 300),
  created_at timestamptz not null default now(),
  unique (lm_user_id, lm_metric, lm_day)
);
comment on table public.lm_health_logs is '減重瘦身：體重、體脂或內臟脂肪其中一項，一天一筆；只有本人看得到';

alter table public.lm_reviews enable row level security;
alter table public.lm_health_profiles enable row level security;
alter table public.lm_health_logs enable row level security;
revoke all on public.lm_reviews, public.lm_health_profiles, public.lm_health_logs from public, anon, authenticated;
grant all on public.lm_reviews, public.lm_health_profiles, public.lm_health_logs to service_role;

-- ---------- 小工具 ----------
-- 這天算不算「有做」：越多越好的，大於 0 就算；越少越好的，不超過目標才算。
create or replace function public.lm_hb_done(p_direction text, p_value numeric, p_target numeric)
 returns boolean language sql immutable set search_path to ''
as $function$ select case when p_direction = 'down' then p_value <= p_target else p_value > 0 end $function$;

-- 這個人在這條習慣（跨輪）累積有做幾天。
create or replace function public.lm_hb_total(p_chain uuid, p_member text)
 returns int language sql stable security definer set search_path to ''
as $function$
  select count(*)::int from public.lm_challenge_checkins k join public.lm_challenges c on c.id = k.challenge_id
   where c.lm_chain = p_chain and k.member_id = p_member and k.lm_done
$function$;

-- 續輪資格：付費會員或試用中。
create or replace function public.lm_hb_member(p_user text, p_now timestamptz default now())
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select pico.pico_paid(p_user)
      or exists (select 1 from pico.pico_users u where u.line_user_id = p_user and u.trial_until >= p_now)
$function$;

-- ---------- 發起 ----------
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
  v_ch uuid := gen_random_uuid(); v_exp timestamptz := p_now + interval '48 hours';
  v_inv jsonb; v_out jsonb := '[]'; v_m text; v_role text; v_seen text[] := '{}';
  v_proc text; v_rest text;
  v_rules int := case when p->>'lm_rules' = '2' then 2 else 1 end;
  v_mode text := nullif(p->>'lm_mode', '');
  v_n int; v_status text := 'pending';
begin
  if v_owner is null or v_owner !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('error','bad_owner'); end if;
  if coalesce(p->>'category','') not in ('contacts','health','assets','skills') then return jsonb_build_object('error','bad_category'); end if;
  if length(coalesce(p->>'goal','')) not between 1 and 200 then return jsonb_build_object('error','bad_goal'); end if;
  if length(coalesce(p->>'metric_name','')) not between 1 and 40 then return jsonb_build_object('error','bad_metric'); end if;
  if coalesce((p->>'daily_target')::numeric, 0) <= 0 then return jsonb_build_object('error','bad_target'); end if;
  if coalesce(p->>'direction','up') not in ('up','down') then return jsonb_build_object('error','bad_direction'); end if;
  if v_mode is not null and v_mode !~ '^[a-z_]{1,20}$' then return jsonb_build_object('error','bad_mode'); end if;
  if v_start < v_today or v_start > v_today + 7 then return jsonb_build_object('error','bad_start_date'); end if;
  v_n := case when jsonb_typeof(p->'invitees') = 'array' then jsonb_array_length(p->'invitees') else 0 end;
  if v_rules = 1 and v_n not between 1 and 9 then return jsonb_build_object('error','need_1_to_9_invitees'); end if;
  if v_n > 9 then return jsonb_build_object('error','need_1_to_9_invitees'); end if;
  -- 減重只能自己做，而且要先同意、過安全題。
  if v_mode = 'weight' then
    if v_rules <> 2 or v_n > 0 then return jsonb_build_object('error','weight_solo'); end if;
    if not exists (select 1 from public.lm_health_profiles h where h.lm_user_id = v_owner) then
      return jsonb_build_object('error','need_gate'); end if;
  end if;
  if v_n > 0 then
  for v_inv in select * from jsonb_array_elements(p->'invitees') loop
    v_m := v_inv->>'member_id'; v_role := coalesce(v_inv->>'role','');
    if v_role not in ('partner','supervisor') then return jsonb_build_object('error','bad_role'); end if;
    if v_m is null or v_m = v_owner or v_m = any(v_seen) then return jsonb_build_object('error','bad_invitee'); end if;
    if not exists (select 1 from pico.pico_links l where l.status = 'active'
                    and ((l.owner = v_owner and l.friend = v_m) or (l.owner = v_m and l.friend = v_owner))) then
      return jsonb_build_object('error','not_linked'); end if;
    v_seen := v_seen || v_m;
  end loop;
  end if;
  -- 新規則不用等人接受：今天開始的馬上開始。
  if v_rules = 2 and v_start <= v_today then v_status := 'active'; end if;
  select string_agg(x, E'\n') into v_proc from jsonb_array_elements_text(case when jsonb_typeof(p->'process')='array' then p->'process' else '[]' end) x;
  select string_agg(x, E'\n') into v_rest from jsonb_array_elements_text(case when jsonb_typeof(p->'restrict_rules')='array' then p->'restrict_rules' else '[]' end) x;
  insert into public.lm_challenges (id, owner_id, category, goal, process, restrict_rules, metric_name, metric_unit,
     daily_target, direction, ai_draft, start_date, status, invite_expires_at, lm_rules, lm_mode, lm_setup, lm_chain)
  values (v_ch, v_owner, p->>'category', left(p->>'goal',200), coalesce(v_proc, p->>'process'), coalesce(v_rest, p->>'restrict_rules'),
     left(p->>'metric_name',40), left(p->>'metric_unit',10), (p->>'daily_target')::numeric, coalesce(p->>'direction','up'),
     p->'ai_draft', v_start, v_status, v_exp, v_rules, v_mode,
     case when jsonb_typeof(p->'lm_setup') = 'object' then p->'lm_setup' else '{}'::jsonb end,
     case when v_rules = 2 then v_ch end);
  insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at, accepted_at)
  values (v_ch, v_owner, 'owner', 'accepted', p_now, p_now);
  if v_n > 0 then
  for v_inv in select * from jsonb_array_elements(p->'invitees') loop
    insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at)
    values (v_ch, v_inv->>'member_id', v_inv->>'role', 'invited', p_now);
    v_out := v_out || jsonb_build_object('to', v_inv->>'member_id', 'role', v_inv->>'role',
      'from_name', public.lm_ch_name(v_inv->>'member_id', v_owner),
      'token', public.lm_ch_new_link(v_ch, v_inv->>'member_id', 'invite', null, v_exp));
  end loop;
  end if;
  return jsonb_build_object('challenge_id', v_ch, 'goal', left(p->>'goal',200), 'start_date', v_start, 'invite_expires_at', v_exp,
    'status', v_status, 'invites', v_out);
end $function$;

-- 群組發起：照舊（24 小時內沒人 +1 就取消），多記規則版本。群組不開減重。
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
  v_ch uuid := gen_random_uuid(); v_exp timestamptz := p_now + interval '24 hours';
  v_proc text; v_rest text;
  v_rules int := case when p->>'lm_rules' = '2' then 2 else 1 end;
  v_mode text := nullif(p->>'lm_mode', '');
begin
  if v_owner is null or v_owner !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('error','bad_owner'); end if;
  if v_group is null or v_group !~ '^[CR][0-9a-f]{32}$' then return jsonb_build_object('error','bad_group'); end if;
  if coalesce(p->>'category','') not in ('contacts','health','assets','skills') then return jsonb_build_object('error','bad_category'); end if;
  if length(coalesce(p->>'goal','')) not between 1 and 200 then return jsonb_build_object('error','bad_goal'); end if;
  if length(coalesce(p->>'metric_name','')) not between 1 and 40 then return jsonb_build_object('error','bad_metric'); end if;
  if coalesce((p->>'daily_target')::numeric, 0) <= 0 then return jsonb_build_object('error','bad_target'); end if;
  if coalesce(p->>'direction','up') not in ('up','down') then return jsonb_build_object('error','bad_direction'); end if;
  if v_mode = 'weight' then return jsonb_build_object('error','weight_solo'); end if;
  if v_mode is not null and v_mode !~ '^[a-z_]{1,20}$' then return jsonb_build_object('error','bad_mode'); end if;
  if v_start < v_today or v_start > v_today + 7 then return jsonb_build_object('error','bad_start_date'); end if;
  select string_agg(x, E'\n') into v_proc from jsonb_array_elements_text(case when jsonb_typeof(p->'process')='array' then p->'process' else '[]' end) x;
  select string_agg(x, E'\n') into v_rest from jsonb_array_elements_text(case when jsonb_typeof(p->'restrict_rules')='array' then p->'restrict_rules' else '[]' end) x;
  insert into public.lm_challenges (id, owner_id, category, goal, process, restrict_rules, metric_name, metric_unit,
     daily_target, direction, ai_draft, start_date, status, invite_expires_at, group_id, lm_rules, lm_mode, lm_setup, lm_chain)
  values (v_ch, v_owner, p->>'category', left(p->>'goal',200), coalesce(v_proc, p->>'process'), coalesce(v_rest, p->>'restrict_rules'),
     left(p->>'metric_name',40), left(p->>'metric_unit',10), (p->>'daily_target')::numeric, coalesce(p->>'direction','up'),
     p->'ai_draft', v_start, 'pending', v_exp, v_group, v_rules, v_mode,
     case when jsonb_typeof(p->'lm_setup') = 'object' then p->'lm_setup' else '{}'::jsonb end,
     case when v_rules = 2 then v_ch end);
  insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at, accepted_at, display_name)
  values (v_ch, v_owner, 'owner', 'accepted', p_now, p_now, nullif(left(btrim(coalesce(p->>'owner_name','')), 40), ''));
  return jsonb_build_object('challenge_id', v_ch, 'goal', left(p->>'goal',200), 'start_date', v_start,
    'invite_expires_at', v_exp, 'created_at', p_now);
end $function$;

-- 加邀朋友：減重只能自己做，其他照舊。
create or replace function public.lm_ch_add(p_owner text, p_ch uuid, p_invitees jsonb, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c record; v_n int; v_inv jsonb; v_m text; v_role text; v_seen text[] := '{}'; v_out jsonb := '[]';
  v_exp timestamptz; v_day int;
begin
  if p_owner is null or p_owner !~ '^U[0-9a-f]{32}$' then return jsonb_build_object('error','bad_owner'); end if;
  select * into c from public.lm_challenges where id = p_ch for update;
  if not found or c.owner_id <> p_owner then return jsonb_build_object('error','not_owner'); end if;
  if c.status not in ('pending','active') then return jsonb_build_object('error','challenge_closed'); end if;
  if c.lm_mode = 'weight' then return jsonb_build_object('error','weight_solo'); end if;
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

-- 回覆邀請：新規則的挑戰，大家都婉拒也不取消（發起人自己做）。
create or replace function public.lm_ch_respond(p_token text, p_accept boolean, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare l record; c record; v_left int; v_notify jsonb := '[]';
begin
  update public.lm_ch_links set used_at = p_now
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and kind = 'invite' and used_at is null and expires_at > p_now
  returning * into l;
  if not found then return jsonb_build_object('error','link_invalid'); end if;
  select * into c from public.lm_challenges where id = l.challenge_id for update;
  if c.status not in ('pending','active') then return jsonb_build_object('error','challenge_closed'); end if;
  update public.lm_challenge_members set status = case when p_accept then 'accepted' else 'declined' end,
         accepted_at = case when p_accept then p_now end
   where challenge_id = c.id and member_id = l.member_id and status = 'invited';
  if not found then return jsonb_build_object('error','already_answered'); end if;
  v_notify := v_notify || jsonb_build_object('to', c.owner_id, 'text',
    public.lm_ch_name(c.owner_id, l.member_id) || case when p_accept then ' 接受了' else ' 婉拒了' end || '你的挑戰「' || c.goal || '」');
  if p_accept and c.status = 'pending' and c.start_date <= public.lm_tw_date(p_now) then
    update public.lm_challenges set status = 'active', updated_at = p_now where id = c.id;
  end if;
  if not p_accept and c.status = 'pending' and not (c.lm_rules = 2 and c.group_id is null) then
    select count(*) into v_left from public.lm_challenge_members
     where challenge_id = c.id and role <> 'owner' and status in ('invited','accepted');
    if v_left = 0 then
      update public.lm_challenges set status = 'cancelled', updated_at = p_now where id = c.id;
      v_notify := v_notify || jsonb_build_object('to', c.owner_id, 'text', '大家都婉拒了，挑戰「' || c.goal || '」已取消。');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'challenge_id', c.id, 'accepted', p_accept, 'goal', c.goal, 'notify', v_notify);
end $function$;

-- ---------- 打卡與確認 ----------
create or replace function public.lm_ch_checkin(p_ch uuid, p_member text, p_value numeric, p_day integer default null::integer, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; m record; old record; v_today_no int; v_day int; v_score numeric; v_ck uuid; v_conf text[]; v_m text; v_notify jsonb := '[]';
  v_local timestamp := p_now at time zone 'Asia/Taipei'; v_exp timestamptz := p_now + interval '36 hours';
  v_target numeric; v_done boolean;
begin
  select * into c from public.lm_challenges where id = p_ch;
  if not found or c.status <> 'active' then return jsonb_build_object('error','not_active'); end if;
  select * into m from public.lm_challenge_members where challenge_id = p_ch and member_id = p_member
     and status = 'accepted' and role in ('owner','partner');
  if not found then return jsonb_build_object('error','not_player'); end if;
  if c.lm_paused_on is not null then return jsonb_build_object('error','paused'); end if;
  if p_value is null or p_value < 0 then return jsonb_build_object('error','bad_value'); end if;
  v_today_no := (v_local::date - c.start_date) + 1;
  v_day := coalesce(p_day, least(v_today_no, 7));
  if v_day < 1 or v_day > 7 then return jsonb_build_object('error','bad_day'); end if;
  if not (v_day = v_today_no or (v_day = v_today_no - 1 and extract(hour from v_local) < 12)) then
    return jsonb_build_object('error','day_closed'); end if;
  v_target := case when c.lm_rules = 2 then coalesce(m.lm_target, c.daily_target) else c.daily_target end;
  v_score := case when c.direction = 'up' then least(100, round(p_value / v_target * 100, 1))
                  when p_value <= v_target then 100 else round(v_target / p_value * 100, 1) end;
  v_done := case when c.lm_rules = 2 then public.lm_hb_done(c.direction, p_value, v_target) end;
  select * into old from public.lm_challenge_checkins where challenge_id = p_ch and member_id = p_member and day_no = v_day;
  if found and old.confirmed_by is not null then return jsonb_build_object('error','already_confirmed'); end if;
  insert into public.lm_challenge_checkins (challenge_id, member_id, day_no, value, score, source, reported_at, lm_done)
  values (p_ch, p_member, v_day, p_value, v_score, 'manual', p_now, v_done)
  on conflict (challenge_id, member_id, day_no) do update set value = excluded.value, score = excluded.score,
    reported_at = excluded.reported_at, lm_done = excluded.lm_done
  returning id into v_ck;
  if c.lm_rules = 2 then
    update public.lm_challenge_members set lm_asked_at = null where id = m.id and lm_asked_at is not null;
  end if;
  -- 新規則：沒做到不打擾朋友；同一天同一個數字不重複通知。
  if c.lm_rules = 1 or (v_done and old.value is distinct from p_value) then
    update public.lm_ch_links set used_at = p_now where checkin_id = v_ck and used_at is null;
    v_conf := public.lm_ch_confirmers(p_ch, p_member);
    foreach v_m in array v_conf loop
      v_notify := v_notify || jsonb_build_object('to', v_m, 'kind', 'confirm',
        'text', public.lm_ch_name(v_m, p_member) || ' 回報「' || c.goal || '」第 ' || v_day || ' 天：' || p_value || coalesce(c.metric_unit,'')
                || '（目標 ' || v_target || coalesce(c.metric_unit,'') || '）。'
                || case when c.lm_rules = 2 then '按確認幫忙加分（36 小時內）。' else '36 小時內按確認才算數。' end,
        'token', public.lm_ch_new_link(p_ch, v_m, 'confirm', v_ck, v_exp));
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'checkin_id', v_ck, 'day_no', v_day, 'score', v_score, 'notify', v_notify)
    || case when c.lm_rules = 2 then jsonb_build_object('rules', 2, 'done', v_done, 'total', public.lm_hb_total(c.lm_chain, p_member)) else '{}'::jsonb end;
end $function$;

create or replace function public.lm_ch_confirm(p_checkin uuid, p_by text, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare k record; c record;
begin
  select * into k from public.lm_challenge_checkins where id = p_checkin for update;
  if not found then return jsonb_build_object('error','not_found'); end if;
  if k.confirmed_by is not null then return jsonb_build_object('error','already_confirmed'); end if;
  if p_now > k.reported_at + interval '36 hours' then return jsonb_build_object('error','confirm_expired'); end if;
  if not (p_by = any(public.lm_ch_confirmers(k.challenge_id, k.member_id))) then return jsonb_build_object('error','not_confirmer'); end if;
  select * into c from public.lm_challenges where id = k.challenge_id;
  if c.status <> 'active' and not (c.lm_rules = 2 and c.status = 'done') then return jsonb_build_object('error','not_active'); end if;
  update public.lm_challenge_checkins set confirmed_by = p_by, confirmed_at = p_now where id = p_checkin;
  update public.lm_ch_links set used_at = p_now where checkin_id = p_checkin and used_at is null;
  if c.lm_rules = 2 then
    insert into public.lm_xp_events (tenant_id, user_id, source, points, ref_id)
    values (c.tenant_id, k.member_id, 'confirm', 5, p_checkin)
    on conflict (tenant_id, user_id, source, ref_id) where ref_id is not null do nothing;
    perform public.lm_recalc_profile(c.tenant_id, k.member_id);
  end if;
  return jsonb_build_object('ok', true, 'challenge_id', c.id, 'day_no', k.day_no, 'goal', c.goal, 'notify',
    jsonb_build_array(jsonb_build_object('to', k.member_id, 'text',
      public.lm_ch_name(k.member_id, p_by) || ' 確認了你「' || c.goal || '」第 ' || k.day_no || ' 天的打卡。'
      || case when c.lm_rules = 2 then '+5 XP' else '' end)));
end $function$;

-- ---------- 結算 ----------
create or replace function public.lm_ch_settle(p_ch uuid, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; m record; v_days int; v_total numeric; v_ok boolean; v_any boolean := false; v_xp int; v_sum int; v_next boolean; v_notify jsonb := '[]';
begin
  select * into c from public.lm_challenges where id = p_ch for update;
  if c.status <> 'active' then return '[]'; end if;
  for m in select * from public.lm_challenge_members where challenge_id = p_ch and status = 'accepted' and role in ('owner','partner') loop
    if c.lm_rules = 2 then
      select count(*), coalesce(sum(score),0) into v_days, v_total from public.lm_challenge_checkins
       where challenge_id = p_ch and member_id = m.member_id and lm_done;
      v_ok := v_days >= 5;
    else
      select count(*), coalesce(sum(score),0) into v_days, v_total from public.lm_challenge_checkins
       where challenge_id = p_ch and member_id = m.member_id and confirmed_by is not null;
      v_ok := v_days = 7;
    end if;
    v_xp := 0;
    if v_ok then v_any := true; v_xp := coalesce((public.lm_award(c.tenant_id, m.member_id, 'challenge', p_ch)->>'awarded')::int, 0); end if;
    insert into public.lm_challenge_results (challenge_id, tenant_id, member_id, role, confirmed_days, total_score, success, xp_awarded, settled_at)
    values (p_ch, c.tenant_id, m.member_id, m.role, v_days, v_total, v_ok, v_xp, p_now) on conflict (challenge_id, member_id) do nothing;
    if c.lm_rules = 2 then
      v_sum := public.lm_hb_total(c.lm_chain, m.member_id);
      -- 已經按了續輪的人不用再問一次。
      select exists (select 1 from public.lm_challenges n join public.lm_challenge_members nm on nm.challenge_id = n.id
                      where n.lm_chain = c.lm_chain and n.lm_round > c.lm_round and nm.member_id = m.member_id and nm.status = 'accepted') into v_next;
      if not v_next and exists (select 1 from public.lm_reviews v where v.challenge_id = p_ch and v.lm_member_id = m.member_id
                                 and v.lm_kind = 'week' and v.lm_answers->>'next' = 'stop') then
        v_notify := v_notify || jsonb_build_object('to', m.member_id, 'text',
          '「' || c.goal || '」第 ' || c.lm_round || ' 輪做到 ' || v_days || '/7 天' || case when v_ok then '，成功！+' || v_xp || ' XP' else '' end
          || '。累積 ' || v_sum || '/66 天會留著，想回來就打「繼續挑戰」。');
      elsif v_next then
        if v_ok then v_notify := v_notify || jsonb_build_object('to', m.member_id, 'text',
          '「' || c.goal || '」第 ' || c.lm_round || ' 輪做到 ' || v_days || '/7 天，成功！+' || v_xp || ' XP。累積 ' || v_sum || '/66 天。'); end if;
      else
        v_notify := v_notify || jsonb_build_object('to', m.member_id, 'kind', 'renew', 'challenge_id', p_ch, 'text',
          '「' || c.goal || '」第 ' || c.lm_round || ' 輪做到 ' || v_days || '/7 天'
          || case when v_ok then '，成功！+' || v_xp || ' XP' when v_days > 0 then '，做過的都算數' else '，沒關係，隨時可以再開始' end || '。累積 ' || v_sum || '/66 天，要續下一輪嗎？');
      end if;
    else
      v_notify := v_notify || jsonb_build_object('to', m.member_id, 'text', '挑戰「' || c.goal || '」結束：確認 ' || v_days || '/7 天，總分 ' || v_total
        || case when v_ok then '。成功！+' || v_xp || ' XP' else '。這次沒有全勤，下次再來。' end);
    end if;
  end loop;
  for m in select * from public.lm_challenge_members where challenge_id = p_ch and status = 'accepted' and role = 'supervisor' loop
    v_xp := 0;
    if v_any then v_xp := coalesce((public.lm_award(c.tenant_id, m.member_id, 'supervise', p_ch)->>'awarded')::int, 0); end if;
    insert into public.lm_challenge_results (challenge_id, tenant_id, member_id, role, confirmed_days, total_score, success, xp_awarded, settled_at)
    values (p_ch, c.tenant_id, m.member_id, 'supervisor', 0, 0, v_any, v_xp, p_now) on conflict (challenge_id, member_id) do nothing;
    v_notify := v_notify || jsonb_build_object('to', m.member_id, 'text', '你監督的挑戰「' || c.goal || '」結束了'
      || case when v_any then '，有人成功！監督 +' || v_xp || ' XP' else '。' end);
  end loop;
  update public.lm_challenges set status = 'done', lm_paused_on = null, updated_at = p_now where id = p_ch;
  -- 新規則的確認是加分，結束後到期前還能按；其他連結都失效。
  update public.lm_ch_links set used_at = p_now where challenge_id = p_ch and used_at is null
     and not (c.lm_rules = 2 and kind in ('confirm','view'));
  return v_notify;
end $function$;

-- ---------- 續輪、暫停、結束 ----------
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
  v_start := greatest(c.end_date + 1, v_today);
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

-- 暫停／繼續：只有自己一個人做的，整輪停住，繼續時從同一天接著算；有隊友的，只停自己的提醒。
create or replace function public.lm_ch_pause(p_ch uuid, p_member text, p_on boolean, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; v_today date := public.lm_tw_date(p_now); v_players int; v_from date; v_shift int;
begin
  select * into c from public.lm_challenges where id = p_ch for update;
  if not found or c.lm_rules <> 2 or c.status <> 'active' then return jsonb_build_object('error','not_active'); end if;
  if not exists (select 1 from public.lm_challenge_members where challenge_id = p_ch and member_id = p_member and role in ('owner','partner') and status = 'accepted') then
    return jsonb_build_object('error','not_player'); end if;
  select count(*) into v_players from public.lm_challenge_members where challenge_id = p_ch and role in ('owner','partner') and status = 'accepted';
  if p_on then
    if v_players > 1 then
      update public.lm_challenge_members set lm_muted = true where challenge_id = p_ch and member_id = p_member;
      return jsonb_build_object('ok', true, 'frozen', false);
    end if;
    if c.lm_paused_on is null then
      v_from := v_today + case when exists (select 1 from public.lm_challenge_checkins where challenge_id = p_ch and member_id = p_member
                                             and day_no = v_today - c.start_date + 1) then 1 else 0 end;
      if v_from > c.end_date then return jsonb_build_object('error','last_day'); end if;
      update public.lm_challenges set lm_paused_on = v_from, updated_at = p_now where id = p_ch;
    end if;
    return jsonb_build_object('ok', true, 'frozen', true);
  end if;
  update public.lm_challenge_members set lm_muted = false, lm_asked_at = null where challenge_id = p_ch and member_id = p_member;
  if c.lm_paused_on is not null then
    v_shift := greatest(0, v_today - c.lm_paused_on);
    update public.lm_challenges set start_date = start_date + v_shift, lm_paused_days = lm_paused_days + v_shift, lm_paused_on = null, updated_at = p_now
     where id = p_ch returning * into c;
  end if;
  return jsonb_build_object('ok', true, 'day_no', least(7, greatest(1, v_today - c.start_date + 1)));
end $function$;

-- 結束：只結束自己的；沒有別人在做就整個收起來。做過的天數保留。
create or replace function public.lm_ch_leave(p_ch uuid, p_member text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; m record; v_others int; v_notify jsonb := '[]'; v_total int;
begin
  select * into c from public.lm_challenges where id = p_ch for update;
  if not found or c.status not in ('pending','active') then return jsonb_build_object('error','not_active'); end if;
  select * into m from public.lm_challenge_members where challenge_id = p_ch and member_id = p_member and status = 'accepted';
  if not found then return jsonb_build_object('error','not_player'); end if;
  select count(*) into v_others from public.lm_challenge_members where challenge_id = p_ch and member_id <> p_member and role in ('owner','partner') and status = 'accepted';
  if v_others = 0 and m.role <> 'supervisor' then
    if c.status = 'active' then
      select coalesce(jsonb_agg(x), '[]') into v_notify from jsonb_array_elements(public.lm_ch_settle(p_ch, p_now)) x where x->>'to' <> p_member;
    else
      update public.lm_challenges set status = 'cancelled', updated_at = p_now where id = p_ch;
      update public.lm_ch_links set used_at = p_now where challenge_id = p_ch and used_at is null;
      select coalesce(jsonb_agg(jsonb_build_object('to', member_id, 'text', '挑戰「' || c.goal || '」已經取消了。')), '[]') into v_notify
        from public.lm_challenge_members where challenge_id = p_ch and member_id <> p_member and status = 'accepted';
    end if;
  else
    update public.lm_challenge_members set status = 'declined', lm_left_at = p_now where id = m.id;
    if m.role <> 'supervisor' then
      select coalesce(jsonb_agg(jsonb_build_object('to', member_id, 'text',
          public.lm_ch_name(member_id, p_member) || ' 結束了「' || c.goal || '」，其他人照常進行。')), '[]') into v_notify
        from public.lm_challenge_members where challenge_id = p_ch and member_id <> p_member and status = 'accepted';
    end if;
  end if;
  v_total := case when c.lm_chain is not null then public.lm_hb_total(c.lm_chain, p_member) end;
  return jsonb_build_object('ok', true, 'goal', c.goal, 'total', v_total, 'notify', v_notify);
end $function$;

-- ---------- 復盤 ----------
-- 把答案併進這一天的復盤。晚上那份到隔天中午前可以改；第 7 天總結到結束後 3 天。
create or replace function public.lm_rv_set(p_ch uuid, p_member text, p_day int, p_kind text, p_patch jsonb, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; r record; v_local timestamp := p_now at time zone 'Asia/Taipei'; v_date date;
begin
  select * into c from public.lm_challenges where id = p_ch;
  if not found or c.lm_rules <> 2 then return jsonb_build_object('error','not_found'); end if;
  if not exists (select 1 from public.lm_challenge_members where challenge_id = p_ch and member_id = p_member and role in ('owner','partner') and status = 'accepted') then
    return jsonb_build_object('error','not_player'); end if;
  if p_day is null or p_day not between 1 and 7 or p_kind not in ('night','week') or jsonb_typeof(p_patch) is distinct from 'object' then
    return jsonb_build_object('error','bad_input'); end if;
  v_date := c.start_date + p_day - 1;
  if v_local::date < v_date then return jsonb_build_object('error','closed'); end if;
  if p_kind = 'night' and v_local >= (v_date + 1)::timestamp + interval '12 hours' then return jsonb_build_object('error','closed'); end if;
  if p_kind = 'week' and v_local >= (v_date + 4)::timestamp then return jsonb_build_object('error','closed'); end if;
  insert into public.lm_reviews (challenge_id, lm_member_id, lm_day_no, lm_kind, lm_answers, created_at, updated_at)
  values (p_ch, p_member, p_day, p_kind, p_patch, p_now, p_now)
  on conflict (challenge_id, lm_member_id, lm_day_no, lm_kind) do update
    set lm_answers = public.lm_reviews.lm_answers || excluded.lm_answers, updated_at = p_now
  returning * into r;
  return jsonb_build_object('ok', true, 'id', r.id, 'answers', r.lm_answers);
end $function$;

-- 這些人正在做的挑戰（新規則）和到目前為止的紀錄：早上、晚上的提醒和指令都用這個。
-- p_ended：連剛結束、還沒開始下一輪的也給（「繼續挑戰」用）。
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
    'day', public.lm_tw_date(p_now) - c.start_date + 1,
    'joined', greatest(1, public.lm_tw_date(coalesce(m.accepted_at, c.created_at)) - c.start_date + 1),
    'paused', c.lm_paused_on is not null, 'muted', m.lm_muted, 'remind', m.lm_remind, 'asked', m.lm_asked_at is not null,
    'players', (select count(*) from public.lm_challenge_members x where x.challenge_id = c.id and x.status = 'accepted' and x.role in ('owner','partner')),
    'total', public.lm_hb_total(c.lm_chain, m.member_id),
    'rounds', (select jsonb_agg(jsonb_build_object('r', r.lm_round, 's', r.start_date - r.lm_paused_days, 'e', r.end_date) order by r.lm_round)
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

-- 刪除健康資料：身體數值全刪，進行中的減重挑戰一起結束。
create or replace function public.lm_health_delete(p_user text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; v_n int; v_ended int := 0;
begin
  select count(*) into v_n from public.lm_health_logs where lm_user_id = p_user;
  delete from public.lm_health_profiles where lm_user_id = p_user;
  delete from public.lm_ch_drafts where user_id = p_user and step in ('consent','metric','body','safe','gate');
  for c in select ch.id from public.lm_challenges ch where ch.owner_id = p_user and ch.lm_mode = 'weight' and ch.status in ('pending','active') loop
    perform public.lm_ch_leave(c.id, p_user, p_now);
    v_ended := v_ended + 1;
  end loop;
  return jsonb_build_object('ok', true, 'logs', v_n, 'ended', v_ended);
end $function$;

-- ---------- 每小時 ----------
create or replace function public.lm_ch_tick(p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; v_notify jsonb := '[]'; v_today date := public.lm_tw_date(p_now);
begin
  for c in select * from public.lm_challenges ch where ch.status = 'pending' and ch.invite_expires_at <= p_now
            and (ch.lm_rules = 1 or ch.group_id is not null)
            and not exists (select 1 from public.lm_challenge_members m where m.challenge_id = ch.id and m.role <> 'owner' and m.status = 'accepted') loop
    update public.lm_challenges set status = 'cancelled', updated_at = p_now where id = c.id;
    update public.lm_ch_links set used_at = p_now where challenge_id = c.id and used_at is null;
    v_notify := v_notify || jsonb_build_object('to', c.owner_id, 'text',
      case when c.group_id is not null
           then '挑戰「' || c.goal || '」24 小時內沒有人 +1，已自動取消。'
           else '挑戰「' || c.goal || '」48 小時內沒有人接受，已自動取消。' end);
  end loop;
  for c in select * from public.lm_challenges ch where ch.status = 'pending' and ch.start_date <= v_today
            and ((ch.lm_rules = 2 and ch.group_id is null)
                 or exists (select 1 from public.lm_challenge_members m where m.challenge_id = ch.id and m.role <> 'owner' and m.status = 'accepted')) loop
    update public.lm_challenges set status = 'active', updated_at = p_now where id = c.id;
    -- 續輪的人昨天才按過，不另外通知；新規則的會員和試用中的人，當天早安就會寫今天要做什麼。
    if c.lm_round = 1 then
      v_notify := v_notify || (select coalesce(jsonb_agg(jsonb_build_object('to', m.member_id, 'text', '挑戰「' || c.goal || '」今天開始，第 1 天記得打卡。')), '[]')
                               from public.lm_challenge_members m where m.challenge_id = c.id and m.status = 'accepted'
                                and (c.lm_rules = 1 or m.role = 'supervisor' or not public.lm_hb_member(m.member_id, p_now)));
    end if;
  end loop;
  for c in select * from public.lm_challenges ch where ch.status = 'active' and ch.lm_paused_on is null
            and (p_now >= ((ch.end_date + 3)::timestamp) at time zone 'Asia/Taipei'
                 or (p_now >= ((ch.end_date + 1)::timestamp + interval '12 hours') at time zone 'Asia/Taipei'
                     and (ch.lm_rules = 2
                          or not exists (select 1 from public.lm_challenge_checkins k where k.challenge_id = ch.id
                                          and k.confirmed_by is null and k.reported_at + interval '36 hours' > p_now)))) loop
    v_notify := v_notify || public.lm_ch_settle(c.id, p_now);
  end loop;
  -- 暫停超過 60 天的收起來（累積天數保留，之後說「繼續挑戰」還是能接回來）。
  for c in select * from public.lm_challenges ch where ch.status = 'active' and ch.lm_paused_on < v_today - 60 loop
    perform public.lm_ch_settle(c.id, p_now);
  end loop;
  -- 減重結束（或沒再開始）滿 30 天：身體數值自動刪除。過期的草稿也清掉。
  delete from public.lm_health_profiles h
   where h.updated_at < p_now - interval '30 days'
     and not exists (select 1 from public.lm_challenges ch where ch.owner_id = h.lm_user_id and ch.lm_mode = 'weight'
                      and (ch.status in ('pending','active') or ch.end_date > v_today - 30));
  delete from public.lm_ch_drafts where expires_at < p_now;
  return v_notify;
end $function$;

-- ---------- 查看 ----------
-- 新規則的「confirmed」就是有做到；另外給 done、rules 讓畫面知道不用等確認。
create or replace function public.lm_ch_view(p_ch uuid, p_viewer text default null::text)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  with c as (select * from public.lm_challenges where id = p_ch),
  mem as (
    select m.member_id, m.role, m.status,
      case when m.member_id = p_viewer then '我'
           when p_viewer is not null then public.lm_ch_name(p_viewer, m.member_id)
           when m.role = 'owner' then '發起人'
           else case m.role when 'supervisor' then '監督者' else '夥伴' end
                || row_number() over (partition by m.role order by m.invited_at, m.id) end as label
    from public.lm_challenge_members m where m.challenge_id = p_ch)
  select case when not exists (select 1 from c) then jsonb_build_object('error','not_found') else
  jsonb_build_object(
    'challenge', (select jsonb_build_object('id', id, 'category', category, 'goal', goal, 'metric_name', metric_name,
       'metric_unit', metric_unit, 'daily_target', daily_target, 'direction', direction, 'start_date', start_date,
       'end_date', end_date, 'status', status, 'lm_rules', lm_rules, 'lm_round', lm_round) from c),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'role', role, 'status', status,
       'me', coalesce(member_id = p_viewer, false),
       'days', (select coalesce(jsonb_agg(jsonb_build_object('day', k.day_no, 'score', k.score,
                    'confirmed', case when (select lm_rules from c) = 2 then coalesce(k.lm_done, false) else k.confirmed_by is not null end)
                 || case when (select lm_rules from c) = 2 then jsonb_build_object('done', coalesce(k.lm_done, false)) else '{}'::jsonb end
                 order by k.day_no), '[]') from public.lm_challenge_checkins k where k.challenge_id = p_ch and k.member_id = mem.member_id),
       'result', (select jsonb_build_object('confirmed_days', r.confirmed_days, 'total_score', r.total_score, 'success', r.success, 'xp', r.xp_awarded)
                  from public.lm_challenge_results r where r.challenge_id = p_ch and r.member_id = mem.member_id)
     ) order by role <> 'owner', label), '[]') from mem where status <> 'declined')) end
$function$;

create or replace function public.lm_ch_board(p_view text, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare l record; c record; v_today date := public.lm_tw_date(p_now);
begin
  if p_view is null or p_view !~ '^[0-9a-f]{48}$' then return jsonb_build_object('error','link_invalid'); end if;
  select * into l from public.lm_ch_links
   where token_hash = encode(extensions.digest(p_view, 'sha256'), 'hex') and kind = 'view' and expires_at > p_now;
  if not found then return jsonb_build_object('error','link_invalid'); end if;
  select * into c from public.lm_challenges where id = l.challenge_id;
  if not found or c.status not in ('pending','active','done') then return jsonb_build_object('error','challenge_closed'); end if;
  if not exists (select 1 from public.lm_challenge_members m
                  where m.challenge_id = c.id and m.member_id = l.member_id and m.status = 'accepted') then
    return jsonb_build_object('error','link_invalid'); end if;
  return jsonb_build_object(
    'lmb_challenge', jsonb_build_object(
      'goal', c.goal, 'category', c.category, 'metric_name', c.metric_name, 'metric_unit', c.metric_unit,
      'daily_target', c.daily_target, 'direction', c.direction, 'start_date', c.start_date, 'end_date', c.end_date,
      'status', c.status, 'days', coalesce(c.days, 7), 'lm_rules', c.lm_rules, 'lm_round', c.lm_round,
      'day_no', least(coalesce(c.days, 7), greatest(0, v_today - c.start_date + 1))),
    'lmb_members', (select coalesce(jsonb_agg(x.j order by x.me desc, x.role <> 'owner', x.label), '[]') from (
      select m.role, (m.member_id = l.member_id) as me,
        case when m.member_id = l.member_id then '我' else public.lm_ch_name(l.member_id, m.member_id) end as label,
        jsonb_build_object(
          'label', case when m.member_id = l.member_id then '我' else public.lm_ch_name(l.member_id, m.member_id) end,
          'role', m.role, 'me', m.member_id = l.member_id,
          'days', (select coalesce(jsonb_agg(jsonb_build_object('day', k.day_no, 'value', k.value,
                     'confirmed', case when c.lm_rules = 2 then coalesce(k.lm_done, false) else k.confirmed_by is not null end)
                     || case when c.lm_rules = 2 then jsonb_build_object('done', coalesce(k.lm_done, false)) else '{}'::jsonb end order by k.day_no), '[]')
                   from public.lm_challenge_checkins k where k.challenge_id = c.id and k.member_id = m.member_id),
          'result', (select jsonb_build_object('confirmed_days', r.confirmed_days, 'success', r.success, 'xp', r.xp_awarded)
                     from public.lm_challenge_results r where r.challenge_id = c.id and r.member_id = m.member_id)
        ) as j
      from public.lm_challenge_members m where m.challenge_id = c.id and m.status = 'accepted') x),
    'lmb_now', p_now);
end $function$;

-- ---------- 權限 ----------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('lm_hb_done','lm_hb_total','lm_hb_member','lm_ch_create','lm_ch_group_create','lm_ch_add','lm_ch_respond','lm_ch_checkin',
                                'lm_ch_confirm','lm_ch_settle','lm_ch_renew','lm_ch_pause','lm_ch_leave','lm_rv_set','lm_habit_load',
                                'lm_health_open','lm_health_delete','lm_ch_tick','lm_ch_view','lm_ch_board') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

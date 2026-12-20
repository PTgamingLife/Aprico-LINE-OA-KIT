-- 7 天挑戰圖表頁（challenge.html）：按「接受」「確認」後跳到網站上的即時圖表。
-- lm_ch_links 多一種 kind 'view'：只能看、可重複用（頁面每 10 秒讀一次），綁一位成員和一個挑戰，
-- 挑戰結束後 3 天（台灣時間當天結束）失效。圖表資料只給該挑戰已接受的成員，不回 LINE ID。

alter table public.lm_ch_links drop constraint if exists lm_ch_links_kind_check;
alter table public.lm_ch_links add constraint lm_ch_links_kind_check
  check (kind = any (array['invite'::text, 'confirm'::text, 'view'::text]));

-- 剛按過的邀請／確認連結 → 發一條看板連結給同一個人。
-- 只在原連結還有效或過期不到 1 天時發；同一人同一挑戰最多 30 條，避免被一直要。
create or replace function public.lm_ch_board_link(p_token text, p_now timestamp with time zone default now())
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare l record; c record; v_exp timestamptz; v_n int;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select * into l from public.lm_ch_links
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and kind in ('invite','confirm') and expires_at > p_now - interval '1 day';
  if not found then return null; end if;
  select * into c from public.lm_challenges where id = l.challenge_id;
  if not found or c.status not in ('pending','active','done') then return null; end if;
  if not exists (select 1 from public.lm_challenge_members m
                  where m.challenge_id = c.id and m.member_id = l.member_id and m.status = 'accepted') then
    return null; end if;
  v_exp := ((c.end_date + 4)::timestamp at time zone 'Asia/Taipei');
  if v_exp <= p_now then return null; end if;
  select count(*) into v_n from public.lm_ch_links
   where challenge_id = c.id and member_id = l.member_id and kind = 'view';
  if v_n >= 30 then return null; end if;
  return public.lm_ch_new_link(c.id, l.member_id, 'view', null, v_exp);
end $function$;

-- 圖表資料：挑戰設定、今天第幾天、每位成員每天的數字和確認狀態。名字用看的人自己的稱呼。
create or replace function public.lm_ch_board(p_view text, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 stable
 security definer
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
      'status', c.status, 'days', coalesce(c.days, 7),
      'day_no', least(coalesce(c.days, 7), greatest(0, v_today - c.start_date + 1))),
    'lmb_members', (select coalesce(jsonb_agg(x.j order by x.me desc, x.role <> 'owner', x.label), '[]') from (
      select m.role, (m.member_id = l.member_id) as me,
        case when m.member_id = l.member_id then '我' else public.lm_ch_name(l.member_id, m.member_id) end as label,
        jsonb_build_object(
          'label', case when m.member_id = l.member_id then '我' else public.lm_ch_name(l.member_id, m.member_id) end,
          'role', m.role, 'me', m.member_id = l.member_id,
          'days', (select coalesce(jsonb_agg(jsonb_build_object('day', k.day_no, 'value', k.value,
                     'confirmed', k.confirmed_by is not null) order by k.day_no), '[]')
                   from public.lm_challenge_checkins k where k.challenge_id = c.id and k.member_id = m.member_id),
          'result', (select jsonb_build_object('confirmed_days', r.confirmed_days, 'success', r.success, 'xp', r.xp_awarded)
                     from public.lm_challenge_results r where r.challenge_id = c.id and r.member_id = m.member_id)
        ) as j
      from public.lm_challenge_members m where m.challenge_id = c.id and m.status = 'accepted') x),
    'lmb_now', p_now);
end $function$;

revoke all on function public.lm_ch_board_link(text, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.lm_ch_board_link(text, timestamp with time zone) to service_role;
revoke all on function public.lm_ch_board(text, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.lm_ch_board(text, timestamp with time zone) to service_role;

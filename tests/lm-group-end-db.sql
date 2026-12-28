-- 群組「挑戰結束」的資料庫測試；全部回滾，不送 LINE。只在隔離的測試資料庫跑。
begin;
do $$
declare
  o text := 'U' || repeat('a', 32); f text := 'U' || repeat('b', 32); g text := 'U' || repeat('c', 32); s text := 'U' || repeat('d', 32);
  gid text := 'C' || repeat('1', 32); gid2 text := 'C' || repeat('2', 32);
  t0 timestamptz := '2027-01-04 10:00+08'; x jsonb; y jsonb; old uuid; nw uuid; pen uuid; tok text; mine text; lk text; r int;
  base jsonb := '{"category":"contacts","goal":"每天聯絡 3 個人","metric_name":"聯絡人數","metric_unit":"人","daily_target":3,"direction":"up","start_date":"2027-01-04","owner_name":"阿發"}';
begin
  if exists (select 1 from public.lm_challenges) then raise exception '只能在空的測試庫跑'; end if;
  insert into pico.pico_users (line_user_id, ref_code, trial_until) values (o, 'AAAA', '2027-06-01'), (f, 'BBBB', '2027-06-01'), (g, 'CCCC', null);
  insert into public.line_oa_kit_subscriptions (line_subject, status, paid_until) values (o, 'active', '2099-01-01'), (f, 'active', '2099-01-01'), (g, 'active', '2099-01-01');
  -- 舊規則和新規則各一個，都有三個人。
  for r in 1..2 loop
    x := public.lm_ch_group_create(base || jsonb_build_object('owner', o, 'group_id', gid, 'lm_rules', r, 'lm_mode', 'contacts'), t0 - interval '2 hours');
    update public.lm_challenges set created_at = t0 - interval '2 hours' where id = (x->>'challenge_id')::uuid;
    perform public.lm_ch_group_join((x->>'challenge_id')::uuid, gid, f, '小明', t0 - interval '1 hour');
    perform public.lm_ch_group_join((x->>'challenge_id')::uuid, gid, g, '小華', t0 - interval '1 hour');
    if r = 1 then old := (x->>'challenge_id')::uuid; else nw := (x->>'challenge_id')::uuid; end if;
  end loop;
  perform public.lm_ch_tick(t0);
  if (select count(*) from public.lm_challenges where status = 'active') <> 2 then raise exception '沒有開始'; end if;

  -- 舊規則：小明 2 天有 1 天確認；發起人 1 天確認；小華沒打卡。
  x := public.lm_ch_checkin(old, o, 3, null, t0);
  perform public.lm_ch_confirm((x->>'checkin_id')::uuid, f, t0);
  x := public.lm_ch_checkin(old, f, 2, null, t0);
  perform public.lm_ch_confirm((x->>'checkin_id')::uuid, o, t0);
  x := public.lm_ch_checkin(old, f, 3, null, t0 + interval '1 day');
  tok := x->'notify'->0->>'token';
  insert into public.ob_queue (to_user, kind, messages) values (o, 'lm_confirm', jsonb_build_array(jsonb_build_object('uri', 'https://x/lm-challenge?a=confirm&t=' || tok))), (o, 'lm_note', '[{"type":"text","text":"別的通知"}]');
  mine := public.lm_ch_board_issue(old, f, t0 + interval '1 day');

  -- 誰能結束、哪個群組。
  if public.lm_ch_group_end(old, gid, f, false, t0 + interval '1 day')->>'error' <> 'not_owner' then raise exception '別人不能結束'; end if;
  if public.lm_ch_group_end(old, gid2, o, false, t0 + interval '1 day')->>'error' <> 'not_found' then raise exception '別的群組不能結束'; end if;
  if public.lm_ch_group_end(old, null, o, false, t0 + interval '1 day')->>'error' <> 'not_found' then raise exception '沒給群組不能結束'; end if;
  -- 確認卡只看不動。
  x := public.lm_ch_group_end(old, gid, o, true, t0 + interval '1 day');
  if x->>'day_no' <> '2' or (select status from public.lm_challenges where id = old) <> 'active' then raise exception '確認卡不該動到挑戰 %', x; end if;
  if (public.lm_ch_board(mine, t0 + interval '1 day')->'lmb_challenge'->>'lm_ended')::boolean then raise exception '還沒結束'; end if;

  x := public.lm_ch_group_end(old, gid, o, false, t0 + interval '1 day 2 hours');
  if x->'scores'->0->>'name' <> '阿發' or (x->'scores'->0->>'score')::numeric <> 100
     or x->'scores'->1->>'name' <> '小明' or (x->'scores'->1->>'score')::numeric <> 66.7 or x->'scores'->1->>'wait' <> '1' or x->'scores'->1->>'days' <> '1'
     or x->'scores'->2->>'name' <> '小華' or (x->'scores'->2->>'score')::numeric <> 0 or x->>'day_no' <> '2' or x->>'view_until' <> '2027-01-13'
    then raise exception '舊規則分數不對 %', x; end if;
  if public.lm_ch_group_end(old, gid, o, false, t0 + interval '1 day 2 hours')->>'error' <> 'already_closed' then raise exception '不能結束兩次'; end if;
  if public.lm_ch_checkin(old, o, 3, null, t0 + interval '1 day 3 hours')->>'error' <> 'not_active' then raise exception '結束後不能打卡'; end if;
  if (select count(*) from public.ob_queue where sent_at is null) <> 1 or not (select dropped from public.ob_queue where kind = 'lm_confirm') then raise exception '排隊中的確認要收掉，別的不動'; end if;
  if jsonb_array_length(public.lm_ch_tick(t0 + interval '9 days')) <> 0 and exists (select 1 from public.lm_challenge_results where challenge_id = old group by member_id having count(*) > 1) then raise exception '不能再結算一次'; end if;

  -- 頁面：群組連結沒有「我」，日期停在結束那天；本人的連結照舊有「我」。
  lk := x->>'view';
  y := public.lm_ch_board(lk, t0 + interval '5 days');
  if not (y->'lmb_challenge'->>'lm_ended')::boolean or y->'lmb_challenge'->>'day_no' <> '2' or jsonb_array_length(y->'lmb_members') <> 3
     or y->'lmb_members' @> '[{"me":true}]' or not y->'lmb_members' @> '[{"label":"小明","result":{"total_score":66.7}}]' then raise exception '群組頁面不對 %', y; end if;
  if y::text ~ 'U[0-9a-f]{32}' then raise exception '頁面不能帶 LINE 編號'; end if;
  if not public.lm_ch_board(mine, t0 + interval '5 days')->'lmb_members' @> '[{"label":"我","me":true}]' then raise exception '本人的頁面要有我'; end if;
  if public.lm_ch_board(lk, '2027-01-14 00:01+08')->>'error' <> 'link_invalid' then raise exception '連結要過期'; end if;

  -- 上面的 tick 走到第 9 天，新規則那個自然結束了：沒有 lm_ended。
  if (select status from public.lm_challenges where id = nw) <> 'done' or (select lm_ended_at from public.lm_challenges where id = nw) is not null then raise exception '自然結束不該有 lm_ended_at'; end if;

  -- 新規則：做到 5 天結束算成功，照樣有 XP；續輪從隔天接，累積天數留著。
  x := public.lm_ch_group_create(base || jsonb_build_object('owner', o, 'group_id', gid, 'lm_rules', 2, 'lm_mode', 'contacts', 'start_date', '2027-02-01'), '2027-02-01 08:00+08');
  nw := (x->>'challenge_id')::uuid;
  update public.lm_challenges set created_at = '2027-02-01 08:00+08' where id = nw;
  perform public.lm_ch_group_join(nw, gid, f, '小明', '2027-02-01 09:00+08');
  for r in 0..4 loop perform public.lm_ch_checkin(nw, o, 3, null, '2027-02-01 10:00+08'::timestamptz + r * interval '1 day'); end loop;
  perform public.lm_ch_checkin(nw, f, 1, null, '2027-02-01 10:00+08');
  x := public.lm_ch_group_end(nw, gid, o, false, '2027-02-05 20:00+08');
  if not (x->'scores'->0->>'success')::boolean or (x->'scores'->0->>'score')::numeric <> 500 or (x->'scores'->0->>'xp')::int <= 0
     or (x->'scores'->1->>'score')::numeric <> 33.3 or (x->'scores'->1->>'success')::boolean or x->'scores'->1->>'wait' <> '0' then raise exception '新規則分數不對 %', x; end if;
  if jsonb_array_length(public.lm_habit_load(array[o, f], '2027-02-05 20:30+08')) <> 0 then raise exception '結束後不該再提醒'; end if;
  y := public.lm_habit_load(array[f], '2027-02-08 20:30+08', true);
  if y->-1->>'day' <> '5' or y->-1->'rounds'->0->>'e' <> '2027-02-05' or y->-1->>'total' <> '1' then raise exception '結束後的資料不對 %', y; end if;
  y := public.lm_ch_renew(nw, f, '{}', '2027-02-05 21:00+08');
  if y->>'start_date' <> '2027-02-06' or y->>'round' <> '2' then raise exception '續輪要從隔天接 %', y; end if;

  -- 還沒開始：直接取消，沒有分數。
  x := public.lm_ch_group_create(base || jsonb_build_object('owner', o, 'group_id', gid, 'lm_rules', 2, 'start_date', '2027-03-03'), '2027-03-01 08:00+08');
  pen := (x->>'challenge_id')::uuid;
  x := public.lm_ch_group_end(pen, gid, o, false, '2027-03-01 09:00+08');
  if not (x->>'cancelled')::boolean or (select status from public.lm_challenges where id = pen) <> 'cancelled' then raise exception '還沒開始要取消 %', x; end if;
  if has_function_privilege('anon', 'public.lm_ch_group_end(uuid,text,text,boolean,timestamptz)', 'execute') then raise exception 'anon 不能呼叫'; end if;
end $$;
select 'lm group end passed' as result;
rollback;

-- 挑戰改版（一輪 7 天、續輪、復盤、健康資料）的資料庫測試；全部回滾，不送 LINE。
-- 只在隔離的測試資料庫跑（lm_ch_tick 會掃整張表，不要對正式庫跑）。
begin;
do $$
declare
  o text := 'U' || repeat('a', 32); f text := 'U' || repeat('b', 32); g text := 'U' || repeat('c', 32); s text := 'U' || repeat('d', 32);
  t0 timestamptz := '2027-01-04 10:00+08'; -- 第 1 天早上
  x jsonb; y jsonb; ch uuid; ch2 uuid; ch3 uuid; old uuid; i int; n int; tok text;
  base jsonb := '{"category":"contacts","goal":"每天聯絡 3 個人","metric_name":"聯絡人數","metric_unit":"人","daily_target":3,"direction":"up"}';
begin
  if exists (select 1 from public.lm_challenges) then raise exception '只能在空的測試庫跑'; end if;
  insert into pico.pico_users (line_user_id, ref_code, trial_until) values (o, 'AAAA', '2027-06-01'), (f, 'BBBB', null), (s, 'DDDD', '2027-02-01');
  insert into pico.pico_links (owner, friend, line_user_id, status) values (o, f, f, 'active');

  -- 舊規則：一定要邀人、朋友確認才算數。
  x := public.lm_ch_create(base || jsonb_build_object('owner', o, 'start_date', '2027-01-04', 'invitees', '[]'::jsonb), t0);
  if x->>'error' <> 'need_1_to_9_invitees' then raise exception '舊規則不該能一個人做 %', x; end if;
  x := public.lm_ch_create(base || jsonb_build_object('owner', o, 'start_date', '2027-01-04', 'invitees', jsonb_build_array(jsonb_build_object('member_id', f, 'role', 'partner'))), t0);
  old := (x->>'challenge_id')::uuid;
  if (select status from public.lm_challenges where id = old) <> 'pending' then raise exception '舊規則要等人接受'; end if;
  perform public.lm_ch_respond(x->'invites'->0->>'token', true, t0);
  x := public.lm_ch_checkin(old, o, 3, null, t0);
  if x ? 'rules' or x->'notify'->0->>'text' not like '%按確認才算數%' then raise exception '舊規則打卡文字變了 %', x; end if;
  if (select lm_done from public.lm_challenge_checkins where challenge_id = old) is not null then raise exception '舊規則不該有 lm_done'; end if;
  if jsonb_array_length(public.lm_habit_load(array[o, f], t0)) <> 0 then raise exception '舊規則不進新提醒'; end if;
  if public.lm_ch_renew(old, o, '{}', t0)->>'error' <> 'not_active' then raise exception '舊規則不能續輪'; end if;

  -- 新規則：一個人就能開始，今天開始就馬上 active。
  x := public.lm_ch_create(base || jsonb_build_object('owner', o, 'start_date', '2027-01-04', 'lm_rules', 2, 'lm_mode', 'contacts', 'lm_setup', '{"purpose":"維繫"}'::jsonb), t0);
  ch := (x->>'challenge_id')::uuid;
  if x->>'status' <> 'active' or jsonb_array_length(x->'invites') <> 0 then raise exception '一個人發起失敗 %', x; end if;
  x := public.lm_ch_checkin(ch, o, 1, null, t0);
  if not (x->>'done')::boolean or (x->>'total')::int <> 1 or jsonb_array_length(x->'notify') <> 0 then raise exception '聯絡 1 人也算有做 %', x; end if;
  x := public.lm_ch_checkin(ch, o, 0, null, t0 + interval '1 day');
  if (x->>'done')::boolean or (x->>'total')::int <> 1 then raise exception '0 不算有做 %', x; end if;
  -- 補打卡：隔天中午前可以，中午後關門。
  if public.lm_ch_checkin(ch, o, 2, 2, t0 + interval '2 days')->>'total' <> '2' then raise exception '補打卡失敗'; end if;
  if public.lm_ch_checkin(ch, o, 2, 2, t0 + interval '2 days 3 hours')->>'error' <> 'day_closed' then raise exception '中午後不能補'; end if;
  -- 復盤：逐題併進去，隔天中午後關門，別人不能寫。
  perform public.lm_rv_set(ch, o, 3, 'night', '{"energy":5}', '2027-01-06 21:00+08');
  x := public.lm_rv_set(ch, o, 3, 'night', '{"circle":"core"}', '2027-01-07 09:00+08');
  if x->'answers' <> '{"energy":5,"circle":"core"}'::jsonb then raise exception '復盤沒有併起來 %', x; end if;
  if public.lm_rv_set(ch, o, 3, 'night', '{"energy":1}', '2027-01-07 12:00+08')->>'error' <> 'closed' then raise exception '復盤過期還能改'; end if;
  if public.lm_rv_set(ch, o, 5, 'night', '{"energy":1}', '2027-01-07 12:00+08')->>'error' <> 'closed' then raise exception '不能先寫明天的'; end if;
  if public.lm_rv_set(ch, f, 4, 'night', '{"energy":1}', '2027-01-07 12:00+08')->>'error' <> 'not_player' then raise exception '別人不能寫復盤'; end if;
  -- 暫停 3 天：第 4 天開始停，回來從第 4 天接著算。
  x := public.lm_ch_pause(ch, o, true, '2027-01-07 09:00+08');
  if not (x->>'frozen')::boolean then raise exception '一個人暫停要整輪停 %', x; end if;
  if public.lm_ch_checkin(ch, o, 3, null, '2027-01-08 09:00+08')->>'error' <> 'paused' then raise exception '暫停中不該能打卡'; end if;
  perform public.lm_ch_tick('2027-01-20 13:00+08');
  if (select status from public.lm_challenges where id = ch) <> 'active' then raise exception '暫停中不該結算'; end if;
  x := public.lm_ch_pause(ch, o, false, '2027-01-10 09:00+08');
  if x->>'day_no' <> '4' then raise exception '繼續後要是第 4 天 %', x; end if;
  for i in 4..6 loop perform public.lm_ch_checkin(ch, o, 3, null, ('2027-01-10 10:00+08'::timestamptz + (i - 4) * interval '1 day')); end loop;
  if public.lm_ch_renew(ch, o, '{}', '2027-01-12 20:00+08')->>'error' <> 'not_yet' then raise exception '最後一天前不能續'; end if;
  -- 第 7 天先按續輪：明天開始，結算時不再問。
  x := public.lm_ch_renew(ch, o, '{"target":2}', '2027-01-13 21:00+08');
  ch2 := (x->>'challenge_id')::uuid;
  if x->>'round' <> '2' or x->>'start_date' <> '2027-01-14' then raise exception '續輪失敗 %', x; end if;
  if (public.lm_ch_renew(ch, o, '{}', '2027-01-13 21:01+08')->>'already')::boolean is not true then raise exception '重複按不該開兩輪'; end if;
  y := public.lm_ch_tick('2027-01-14 13:00+08');
  if (select success from public.lm_challenge_results where challenge_id = ch) is not true then raise exception '5 天就算成功'; end if;
  if (select confirmed_days from public.lm_challenge_results where challenge_id = ch) <> 5 then raise exception '天數不對'; end if;
  if exists (select 1 from jsonb_array_elements(y) e where e->>'to' = o and e->>'kind' = 'renew') then raise exception '已續輪還在問 %', y; end if;
  if exists (select 1 from jsonb_array_elements(y) e where e->>'text' like '%今天開始%' and e->>'text' like '%3 個人%') then raise exception '續輪不用通知開始 %', y; end if;
  if (select status from public.lm_challenges where id = ch2) <> 'active' then raise exception '下一輪沒開始'; end if;
  x := public.lm_habit_load(array[o], '2027-01-14 13:00+08');
  if jsonb_array_length(x) <> 1 or x->0->>'round' <> '2' or x->0->>'total' <> '5' or x->0->>'target' <> '2' or x->0->>'base' <> '3'
     or jsonb_array_length(x->0->'days') <> 5 then raise exception '載入資料不對 %', x; end if;
  if (select sum(points) from public.lm_xp_events where user_id = o and ref_id = ch) <> 50 then raise exception 'XP 不對'; end if;

  -- 第二輪起要會員或試用。
  update pico.pico_users set trial_until = '2027-01-15' where line_user_id = o;
  y := public.lm_ch_tick('2027-01-21 13:00+08');
  if not exists (select 1 from jsonb_array_elements(y) e where e->>'to' = o and e->>'kind' = 'renew' and e->>'challenge_id' = ch2::text) then raise exception '沒問要不要續 %', y; end if;
  if public.lm_ch_renew(ch2, o, '{}', '2027-01-21 14:00+08')->>'error' <> 'need_member' then raise exception '到期還能續輪'; end if;
  if jsonb_array_length(public.lm_habit_load(array[o], '2027-01-21 14:00+08')) <> 0 then raise exception '結束的不該提醒'; end if;
  if jsonb_array_length(public.lm_habit_load(array[o], '2027-01-21 14:00+08', true)) <> 1 then raise exception '繼續挑戰找不到'; end if;
  insert into public.line_oa_kit_subscriptions (line_subject, status, paid_until) values (o, 'active', '2099-01-01');
  x := public.lm_ch_renew(ch2, o, '{"target":5,"goal":"每天聯絡 5 個人","setup":{"count":5}}', '2027-02-10 14:00+08');
  if x->>'round' <> '3' or x->>'start_date' <> '2027-02-10' then raise exception '隔很久再續失敗 %', x; end if;
  ch3 := (x->>'challenge_id')::uuid;
  if (select daily_target from public.lm_challenges where id = ch3) <> 5 or (select status from public.lm_challenges where id = ch3) <> 'active' then raise exception '改人數沒改到'; end if;
  if (select lm_setup from public.lm_challenges where id = ch3) <> '{"purpose":"維繫","count":5}'::jsonb then raise exception '設定沒帶過來'; end if;
  x := public.lm_ch_leave(ch3, o, '2027-02-11 09:00+08');
  if x->>'total' <> '5' or (select status from public.lm_challenges where id = ch3) <> 'done' then raise exception '結束失敗 %', x; end if;

  -- 有隊友：自己打卡就算，朋友按確認 +5 XP；暫停只停自己的提醒。
  x := public.lm_ch_create(base || jsonb_build_object('owner', o, 'goal', '每天存 100 元', 'category', 'assets', 'start_date', '2027-03-01', 'lm_rules', 2, 'lm_mode', 'assets',
        'invitees', jsonb_build_array(jsonb_build_object('member_id', f, 'role', 'partner'))), '2027-03-01 09:00+08');
  ch := (x->>'challenge_id')::uuid; tok := x->'invites'->0->>'token';
  if x->>'status' <> 'active' then raise exception '不用等人接受 %', x; end if;
  perform public.lm_ch_respond(tok, true, '2027-03-01 10:00+08');
  x := public.lm_ch_checkin(ch, o, 100, null, '2027-03-01 11:00+08');
  if jsonb_array_length(x->'notify') <> 1 or x->'notify'->0->>'text' not like '%按確認幫忙加分%' then raise exception '沒通知朋友 %', x; end if;
  tok := x->'notify'->0->>'token';
  if jsonb_array_length(public.lm_ch_checkin(ch, o, 100, null, '2027-03-01 11:05+08')->'notify') <> 0 then raise exception '同樣的數字重複通知'; end if;
  x := public.lm_ch_confirm_token(tok, '2027-03-01 12:00+08');
  if not (x->>'ok')::boolean or not exists (select 1 from public.lm_xp_events where user_id = o and source = 'confirm' and points = 5) then raise exception '確認沒加分 %', x; end if;
  x := public.lm_ch_pause(ch, o, true, '2027-03-02 09:00+08');
  if (x->>'frozen')::boolean or (select lm_paused_on from public.lm_challenges where id = ch) is not null then raise exception '有隊友不能整輪停'; end if;
  perform public.lm_ch_pause(ch, o, false, '2027-03-02 10:00+08');
  -- 朋友先續輪，自己再按就加入同一輪。
  insert into public.line_oa_kit_subscriptions (line_subject, status, paid_until) values (f, 'active', '2099-01-01');
  x := public.lm_ch_renew(ch, f, '{}', '2027-03-07 21:00+08');
  y := public.lm_ch_renew(ch, o, '{}', '2027-03-07 22:00+08');
  if y->>'challenge_id' <> x->>'challenge_id' or not (y->>'joined')::boolean then raise exception '沒加入同一輪 % %', x, y; end if;
  x := public.lm_ch_view(ch, o);
  if not (x->'members'->0->'days'->0->>'done')::boolean or x->'challenge'->>'lm_rules' <> '2' then raise exception '查看資料不對 %', x; end if;

  -- 減重：沒過安全題不能開、不能邀人；刪除健康資料連挑戰一起結束。
  y := base || jsonb_build_object('owner', s, 'category', 'health', 'goal', '減重瘦身', 'start_date', '2027-01-04', 'lm_rules', 2, 'lm_mode', 'weight', 'daily_target', 2);
  if public.lm_ch_create(y, t0)->>'error' <> 'need_gate' then raise exception '沒過安全題就開了'; end if;
  if public.lm_health_open(s, '{"height":170,"metric":"weight","band":"under","consent_at":"2027-01-04T10:00:00+08:00"}', t0)->>'error' <> 'not_fit' then raise exception '過輕還能開'; end if;
  x := public.lm_health_open(s, '{"height":170,"metric":"weight","weight":80,"band":"lose27","consent_at":"2027-01-04T10:00:00+08:00"}', t0);
  if not (x->>'ok')::boolean then raise exception '開健康資料失敗 %', x; end if;
  if public.lm_ch_create(y || jsonb_build_object('invitees', jsonb_build_array(jsonb_build_object('member_id', f, 'role', 'partner'))), t0)->>'error' <> 'weight_solo' then raise exception '減重不能邀人'; end if;
  if public.lm_ch_group_create(y || jsonb_build_object('group_id', 'C' || repeat('1', 32)), t0)->>'error' <> 'weight_solo' then raise exception '群組不能減重'; end if;
  x := public.lm_ch_create(y, t0); ch := (x->>'challenge_id')::uuid;
  if x->>'status' <> 'active' then raise exception '減重發起失敗 %', x; end if;
  if public.lm_ch_add(s, ch, jsonb_build_array(jsonb_build_object('member_id', f, 'role', 'partner')), t0)->>'error' <> 'weight_solo' then raise exception '減重不能加邀'; end if;
  if public.lm_ch_renew(ch, s, '{}', '2027-02-05 10:00+08')->>'error' <> 'need_member' then raise exception '試用到期不能續'; end if;
  update pico.pico_users set trial_until = '2027-12-01' where line_user_id = s;
  if public.lm_ch_renew(ch, s, '{}', '2027-02-05 10:00+08')->>'error' <> 'need_gate' then raise exception '每 4 輪要重問安全題'; end if;
  x := public.lm_health_delete(s, '2027-01-08 10:00+08');
  if x->>'logs' <> '1' or x->>'ended' <> '1' or exists (select 1 from public.lm_health_logs) or exists (select 1 from public.lm_health_profiles) then raise exception '健康資料沒刪乾淨 %', x; end if;
  -- 最後一次減重結束 30 天後自動刪。
  perform public.lm_health_open(s, '{"height":170,"metric":"bodyfat","band":"lose","consent_at":"2027-04-01T10:00:00+08:00"}', '2027-04-01 10:00+08');
  x := public.lm_ch_create(y || '{"start_date":"2027-04-01"}', '2027-04-01 10:00+08');
  perform public.lm_ch_tick('2027-05-05 13:00+08');
  if not exists (select 1 from public.lm_health_profiles) then raise exception '太早刪'; end if;
  perform public.lm_ch_tick('2027-05-08 13:00+08');
  if exists (select 1 from public.lm_health_profiles) then raise exception '30 天後沒刪'; end if;

  -- 群組：新規則一樣 24 小時沒人 +1 就取消。
  x := public.lm_ch_group_create(base || jsonb_build_object('owner', o, 'group_id', 'C' || repeat('1', 32), 'start_date', '2027-06-01', 'lm_rules', 2, 'lm_mode', 'contacts'), '2027-06-01 09:00+08');
  y := public.lm_ch_tick('2027-06-02 09:05+08');
  if (select status from public.lm_challenges where id = (x->>'challenge_id')::uuid) <> 'cancelled' then raise exception '群組沒取消'; end if;

  -- 權限：一般登入身分都讀不到。
  select count(*) into n from pg_catalog.pg_class c where c.oid in ('public.lm_reviews'::regclass, 'public.lm_health_profiles'::regclass, 'public.lm_health_logs'::regclass)
     and c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'select');
  if n <> 3 then raise exception '新表沒有鎖好'; end if;
  if has_function_privilege('anon', 'public.lm_habit_load(text[], timestamptz, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.lm_ch_add(text, uuid, jsonb, timestamptz)', 'execute') then raise exception '函式沒有鎖好'; end if;
end $$;
select 'lm habit rounds, reviews, health data and old rules passed' as result;
rollback;

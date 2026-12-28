-- 皮可職場英文（lm_vocab_）的資料庫測試；全部回滾，不送 LINE。只在隔離的測試資料庫跑（lm_ch_tick 會掃整張表）。
begin;
do $$
declare
  o text := 'U' || repeat('a', 32); g text := 'U' || repeat('c', 32);
  d1 timestamptz := '2027-01-04 20:00+08'; -- 開始那天晚上
  x jsonb; s jsonb; set1 bigint; set2 bigint; ch uuid; i int; n int;
  w1 text[] := array['airport','passport','luggage','suitcase','umbrella'];
begin
  if exists (select 1 from public.lm_challenges) then raise exception '只能在空的測試庫跑'; end if;
  insert into pico.pico_users (line_user_id, ref_code, trial_until) values (o, 'AAAA', '2027-12-01'), (g, 'CCCC', null);

  -- 還沒開始的人也看得到狀態；不是會員也不在試用不能開始。
  s := public.lm_vocab_state(array[o, g], d1);
  if jsonb_array_length(s) <> 2 or (s->0->>'on')::boolean or s->0->'set' <> 'null'::jsonb then raise exception '初始狀態 %', s; end if;
  if public.lm_vocab_open(g, 'low', 1, d1)->>'error' <> 'need_member' then raise exception '非會員不能開始'; end if;
  if public.lm_vocab_give(o, w1, null, 5, d1)->>'error' <> 'off' then raise exception '沒說開始不能送'; end if;
  if public.lm_vocab_stop(o, d1)->>'error' <> 'off' then raise exception '沒開始不能停'; end if;

  -- 開始：給第一組，接上挑戰，明天是第 1 天。
  perform public.lm_vocab_open(o, 'low', 1, d1);
  x := public.lm_vocab_give(o, w1, null, 5, d1); set1 := (x->>'id')::bigint;
  if public.lm_vocab_give(o, w1, null, 5, d1 + interval '1 hour')->>'error' <> 'today' then raise exception '一天只給一次'; end if;
  ch := (public.lm_vocab_round(o, d1)->>'id')::uuid;
  if (public.lm_vocab_round(o, d1)->>'id')::uuid <> ch then raise exception '重複接挑戰'; end if;
  if (select start_date from public.lm_challenges where id = ch) <> '2027-01-05' or (select lm_mode from public.lm_challenges where id = ch) <> 'english' then raise exception '挑戰開錯'; end if;
  perform public.lm_ch_tick('2027-01-05 00:05+08');
  if (select status from public.lm_challenges where id = ch) <> 'active' then raise exception '第 1 天沒開始'; end if;

  -- 當天不能答；隔天早上可以。沒問題目時的錄音不是作答。
  if public.lm_vocab_ask(o, set1, d1)->>'error' <> 'early' then raise exception '當天不該能答'; end if;
  if public.lm_vocab_claim(o, '2027-01-05 07:00+08') is not null then raise exception '沒問題目不該收錄音'; end if;
  x := public.lm_vocab_ask(o, set1, '2027-01-05 07:00+08');
  if x->>'word' <> 'airport' or x->>'slot' <> '1' then raise exception '第一題錯 %', x; end if;
  if public.lm_vocab_claim(o, '2027-01-05 07:16+08') is not null then raise exception '超過 15 分鐘不該收'; end if;
  x := public.lm_vocab_claim(o, '2027-01-05 07:01+08');
  if x->>'word' <> 'airport' then raise exception '收錄音錯 %', x; end if;
  if not (public.lm_vocab_claim(o, '2027-01-05 07:01:05+08')->>'busy')::boolean then raise exception '同時兩段要擋'; end if;
  -- 系統出錯不算；聽不清楚兩次可以重錄，第 3 次跳過。
  perform public.lm_vocab_answer(o, set1, 1, 'error', '', 'low', '2027-01-05 07:01:10+08');
  if (public.lm_vocab_claim(o, '2027-01-05 07:01:20+08')->>'tries')::int <> 0 then raise exception '出錯不該算次數'; end if;
  if public.lm_vocab_answer(o, set1, 1, 'unclear', '', 'low', '2027-01-05 07:01:30+08')->>'more' <> '2' then raise exception '還能重錄兩次'; end if;
  -- 重按「開始作答」不能把次數歸零。
  perform public.lm_vocab_ask(o, set1, '2027-01-05 07:02+08');
  if public.lm_vocab_answer(o, set1, 1, 'unclear', '', 'low', '2027-01-05 07:02+08')->>'more' <> '1' then raise exception '還能重錄一次'; end if;
  x := public.lm_vocab_answer(o, set1, 1, 'unclear', '', 'low', '2027-01-05 07:03+08');
  if x->>'result' <> 'skip' or x->>'left' <> '4' then raise exception '第 3 次要跳過 %', x; end if;
  -- 一題只記一次。
  if public.lm_vocab_answer(o, set1, 1, 'right', 'airport', 'low', '2027-01-05 07:03+08')->>'error' <> 'gone' then raise exception '不能重答'; end if;
  for i in 2..5 loop
    if (public.lm_vocab_ask(o, set1, '2027-01-05 07:05+08')->>'slot')::int <> i then raise exception '題號錯 %', i; end if;
    perform public.lm_vocab_claim(o, '2027-01-05 07:05+08');
    x := public.lm_vocab_answer(o, set1, i, case when i = 4 then 'wrong' else 'right' end, case when i = 4 then 'sweet case' else w1[i] end, 'low', '2027-01-05 07:05+08');
  end loop;
  if x->>'left' <> '0' or x->>'right' <> '3' then raise exception '結果錯 %', x; end if;
  if public.lm_vocab_ask(o, set1, '2027-01-05 07:06+08')->>'error' <> 'done' then raise exception '答完不能再答'; end if;
  x := public.lm_ch_checkin(ch, o, 5, null, '2027-01-05 07:06+08');
  if not (x->>'done')::boolean or x->>'total' <> '1' or jsonb_array_length(x->'notify') <> 0 then raise exception '自動打卡錯 %', x; end if;
  -- 我念對了：不計分，但照樣三天後複習。
  if public.lm_vocab_void(o, set1, 3, '2027-01-05 07:07+08')->>'error' <> 'closed' then raise exception '答對的不用改'; end if;
  if not (public.lm_vocab_void(o, set1, 4, '2027-01-05 07:07+08')->>'ok')::boolean then raise exception '改不計分失敗'; end if;
  s := public.lm_vocab_state(array[o], '2027-01-07 21:00+08')->0;
  if s->'due' <> '[]' then raise exception '還沒三天 %', s; end if;
  s := public.lm_vocab_state(array[o], '2027-01-08 21:00+08')->0;
  if s->'due' <> '["suitcase"]' or s->>'pos' <> '5' or (s->'set'->>'done')::boolean is not true then raise exception '複習錯 %', s; end if;

  -- 沒答完就再給同一組，進度不往前；答過的題目留著。
  x := public.lm_vocab_give(o, array['laptop','calendar','interview','sign','suitcase'], 'suitcase', 4, '2027-01-08 21:00+08'); set2 := (x->>'id')::bigint;
  if (public.lm_vocab_state(array[o], '2027-01-08 21:00+08')->0->'due') <> '[]' then raise exception '排過就不該再排'; end if;
  perform public.lm_vocab_ask(o, set2, '2027-01-09 07:00+08'); perform public.lm_vocab_claim(o, '2027-01-09 07:00+08');
  perform public.lm_vocab_answer(o, set2, 1, 'right', 'laptop', 'low', '2027-01-09 07:00+08');
  x := public.lm_vocab_give(o, array['x'], null, 1, '2027-01-09 21:00+08');
  if not (x->>'again')::boolean or (x->>'id')::bigint <> set2 then raise exception '要再給同一組 %', x; end if;
  if (public.lm_vocab_state(array[o], '2027-01-09 21:00+08')->0->>'pos')::int <> 9 then raise exception '進度不該往前'; end if;
  if public.lm_vocab_ask(o, set2, '2027-01-09 22:00+08')->>'error' <> 'early' then raise exception '晚上剛給不能答'; end if;
  if public.lm_vocab_ask(o, set1, '2027-01-10 07:00+08')->>'error' <> 'closed' then raise exception '舊的一組不能答'; end if;
  if (public.lm_vocab_ask(o, set2, '2027-01-10 07:00+08')->>'slot')::int <> 2 then raise exception '要接著第 2 題'; end if;

  -- 最後一天（1/11）晚上接下一輪，不重複開；結算不問要不要續。
  x := public.lm_vocab_round(o, '2027-01-11 21:00+08');
  if x->>'round' <> '2' or (select start_date from public.lm_challenges where id = (x->>'id')::uuid) <> '2027-01-12' then raise exception '接輪錯 %', x; end if;
  if public.lm_vocab_round(o, '2027-01-11 21:30+08')->>'id' <> x->>'id' then raise exception '重複接輪'; end if;
  s := public.lm_ch_tick('2027-01-12 12:05+08');
  if s::text like '%要續下一輪嗎%' then raise exception '不該問續輪 %', s; end if;

  -- 停止：挑戰停住；兩天後再開始，從同一天接著算，字也接得上。
  ch := (x->>'id')::uuid;
  perform public.lm_vocab_stop(o, '2027-01-13 15:00+08');
  if (select lm_paused_on from public.lm_challenges where id = ch) <> '2027-01-13' then raise exception '停止沒停住挑戰'; end if;
  if public.lm_vocab_ask(o, set2, '2027-01-13 16:00+08')->>'error' <> 'off' then raise exception '停了不該出題'; end if;
  perform public.lm_vocab_open(o, 'mid', null, '2027-01-15 20:00+08');
  if not (public.lm_vocab_give(o, array['x'], null, 1, '2027-01-15 20:00+08')->>'again')::boolean then raise exception '回來要接上次那組'; end if;
  perform public.lm_vocab_round(o, '2027-01-15 20:00+08');
  if (select '2027-01-16'::date - start_date + 1 from public.lm_challenges where id = ch and lm_paused_on is null) <> 2 then raise exception '回來要從第 2 天接'; end if;

  -- 開始當天就停：那一輪拿回來用，不跳號。
  perform public.lm_vocab_stop(o, '2027-01-16 08:00+08');
  perform public.lm_vocab_wipe(o, '2027-01-16 08:00+08');
  if exists (select 1 from public.lm_vocab_answers) or exists (select 1 from public.lm_vocab_users) then raise exception '沒刪乾淨'; end if;
  if exists (select 1 from public.lm_challenges where status = 'active') then raise exception '刪除後挑戰要結束'; end if;
  perform public.lm_vocab_open(o, 'low', 1, '2027-01-20 20:00+08');
  ch := (public.lm_vocab_round(o, '2027-01-20 20:00+08')->>'id')::uuid;
  perform public.lm_vocab_stop(o, '2027-01-20 20:05+08');
  perform public.lm_vocab_open(o, 'low', null, '2027-01-25 20:00+08');
  x := public.lm_vocab_round(o, '2027-01-25 20:00+08');
  if (x->>'id')::uuid <> ch or x->>'round' <> '1' or (select start_date from public.lm_challenges where id = ch) <> '2027-01-26' then raise exception '沒拿回同一輪 %', x; end if;

  -- 先不錄音：每晚都給新的，不考；後來同意，手上這組開始考。
  perform public.lm_vocab_wipe(o, '2027-02-01 08:00+08');
  perform public.lm_vocab_open(o, 'low', null, '2027-02-01 20:00+08');
  if public.lm_vocab_round(o, '2027-02-01 20:00+08')->>'error' <> 'off' then raise exception '沒同意不接挑戰'; end if;
  perform public.lm_vocab_give(o, w1, null, 5, '2027-02-01 20:00+08');
  x := public.lm_vocab_give(o, array['laptop','calendar','interview','sign','factory'], null, 5, '2027-02-02 21:00+08');
  if (x->>'again')::boolean then raise exception '不考就給新的'; end if;
  if public.lm_vocab_ask(o, (x->>'id')::bigint, '2027-02-03 07:00+08')->>'error' <> 'closed' then raise exception '沒同意不能考'; end if;
  perform public.lm_vocab_open(o, 'low', 1, '2027-02-03 08:00+08');
  if not (public.lm_vocab_ask(o, (x->>'id')::bigint, '2027-02-03 08:00+08')->>'ok')::boolean then raise exception '同意後要能考'; end if;

  -- 難度建議只看換難度之後的；最近兩組。
  for i in 1..5 loop
    perform public.lm_vocab_ask(o, (x->>'id')::bigint, '2027-02-03 08:00+08');
    perform public.lm_vocab_answer(o, (x->>'id')::bigint, i, 'right', 'ok', 'low', '2027-02-03 08:01+08');
  end loop;
  if public.lm_vocab_state(array[o], '2027-02-03 08:02+08')->0->'recent' <> '[{"n": 5, "right": 5}]' then raise exception '最近幾組 %', public.lm_vocab_state(array[o], '2027-02-03 08:02+08'); end if;
  perform public.lm_vocab_level(o, null, '2027-02-03 08:03+08');
  if public.lm_vocab_state(array[o], '2027-02-03 08:04+08')->0->'recent' <> '[]' then raise exception '問過要重新算'; end if;
  x := public.lm_vocab_stats(o, '2027-02-03', '2027-02-03');
  if x->>'n' <> '5' or x->>'right' <> '5' or x->'missed' <> '[]' then raise exception '統計 %', x; end if;

  -- 停止滿 30 天自動刪作答，進度留著；還在學的不刪。
  if public.lm_vocab_sweep('2027-05-01 04:00+08') <> 0 then raise exception '還在學不能刪'; end if;
  perform public.lm_vocab_stop(o, '2027-02-04 08:00+08');
  if public.lm_vocab_sweep('2027-03-01 04:00+08') <> 0 then raise exception '還沒 30 天'; end if;
  if public.lm_vocab_sweep('2027-03-07 04:00+08') = 0 then raise exception '30 天沒刪'; end if;
  if exists (select 1 from public.lm_vocab_answers) then raise exception '作答沒刪乾淨'; end if;
  if (public.lm_vocab_state(array[o], '2027-03-07 05:00+08')->0->>'pos')::int <> 10 then raise exception '進度要留著'; end if;

  -- 權限：一般登入身分都讀不到、叫不動。
  select count(*) into n from pg_catalog.pg_class c where c.oid in ('public.lm_vocab_users'::regclass, 'public.lm_vocab_sets'::regclass, 'public.lm_vocab_answers'::regclass)
     and c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'select') and not has_table_privilege('pico_app', c.oid, 'select');
  if n <> 3 then raise exception '新表沒有鎖好'; end if;
  select count(*) into n from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'lm\_vocab\_%'
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('pico_app', p.oid, 'execute') or not has_function_privilege('service_role', p.oid, 'execute'));
  if n <> 0 then raise exception '函式沒有鎖好 %', n; end if;
end $$;
select 'lm vocab passed' as result;
rollback;

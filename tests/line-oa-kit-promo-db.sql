-- 對話加值碼的資料庫測試；全部回滾。只在隔離的測試資料庫跑（碼都是假的）。
begin;
do $$
declare
  u text := 'U' || repeat('a', 32); v text := 'U' || repeat('b', 32); w text := 'U' || repeat('c', 32); n text := 'U' || repeat('d', 32);
  today date := (now() at time zone 'Asia/Taipei')::date; r jsonb; bad text; t timestamptz;
begin
  if exists (select 1 from public.line_oa_kit_subscriptions) then raise exception '只能在空的測試庫跑'; end if;
  -- 每組碼各自的時限和人數，沒有預設值；只存雜湊。
  begin perform public.line_oa_kit_promo_set('Test2099', null, 7); raise exception 'should fail';
  exception when others then if sqlerrm not like 'promo code needs%' then raise; end if; end;
  begin perform public.line_oa_kit_promo_set('Test2099', now() + interval '2 hours', null); raise exception 'should fail';
  exception when others then if sqlerrm not like 'promo code needs%' then raise; end if; end;
  if (select pronargdefaults from pg_proc where proname = 'line_oa_kit_promo_set') <> 2 then raise exception '只有說明和月數可以省略'; end if;
  r := public.line_oa_kit_promo_set('Mine2099', now() + interval '2 hours', 7);
  if r->>'maxUses' <> '7' or (r->>'validUntil')::timestamptz <> now() + interval '2 hours' then raise exception '各自設定 %', r; end if;
  r := public.line_oa_kit_promo_set('Test2099', now() + interval '20 days', 800);
  if r->>'months' <> '1' or r->>'maxUses' <> '800' or (r->>'existed')::boolean or r->>'used' <> '0'
     or (r->>'validUntil')::timestamptz <> now() + interval '20 days' then raise exception '設定不對 %', r; end if;
  if (select max_uses from public.line_oa_kit_promo_codes where valid_until = now() + interval '2 hours') <> 7 then raise exception '別組被改到'; end if;
  delete from public.line_oa_kit_promo_codes where max_uses = 7;
  if exists (select 1 from public.line_oa_kit_promo_codes c where c::text ilike '%test2099%') then raise exception '不能存原碼'; end if;
  foreach bad in array array['AB12', 'HELLOYOU', '20262027', '1000ml', 'APR-7K2M', 'has space1', '新年快樂2027'] loop
    begin perform public.line_oa_kit_promo_set(bad, now() + interval '1 day', 5); raise exception 'should fail';
    exception when others then if sqlerrm not like 'promo code must be%' then raise exception '% 應該不能設：%', bad, sqlerrm; end if; end;
  end loop;

  -- 新用戶從今天起算；還沒到期的從原到期日往後加；到期的從今天起算。
  insert into public.line_oa_kit_subscriptions (line_subject, status, started_on, paid_until, source) values
    (v, 'active', today - 20, today + 10, 'linepay'), (w, 'active', today - 60, today - 30, 'linepay');
  r := public.line_oa_kit_promo_redeem(u, ' tEST2099 ');
  if not (r->>'ok')::boolean or (r->>'paidUntil')::date <> (today + interval '1 month')::date then raise exception '新用戶 %', r; end if;
  r := public.line_oa_kit_promo_redeem(v, 'TEST2099');
  if (r->>'paidUntil')::date <> (today + 10 + interval '1 month')::date then raise exception '未到期 %', r; end if;
  r := public.line_oa_kit_promo_redeem(w, 'TEST2099');
  if (r->>'paidUntil')::date <> (today + interval '1 month')::date then raise exception '已到期 %', r; end if;
  -- 同一人再打一次不會再加。
  r := public.line_oa_kit_promo_redeem(u, 'TEST2099');
  if r->>'error' <> 'already' or (select paid_until from public.line_oa_kit_subscriptions where line_subject = u) <> (today + interval '1 month')::date then raise exception '重複 %', r; end if;
  -- 額滿。
  r := public.line_oa_kit_promo_set('TEST2099', now() + interval '20 days', 3);
  if not (r->>'existed')::boolean or r->>'used' <> '3' then raise exception '重設 %', r; end if;
  if public.line_oa_kit_promo_redeem(n, 'TEST2099')->>'error' <> 'full' then raise exception '額滿'; end if;
  -- 營運者的 15 分鐘指令不能縮短長期碼；別的碼照舊能做、能續。
  select valid_until into t from public.line_oa_kit_promo_codes;
  begin perform public.line_oa_kit_promo_create('test2099', 1, 50, 15, 'x'); raise exception 'should fail';
  exception when others then if sqlerrm <> 'promo code is live' then raise exception '長期碼被改了：%', sqlerrm; end if; end;
  if (select valid_until from public.line_oa_kit_promo_codes) <> t then raise exception '期限變了'; end if;
  perform public.line_oa_kit_promo_create('Quick1', 1, 50, 15, 'x');
  perform public.line_oa_kit_promo_create('Quick1', 1, 50, 15, 'x');
  if not (public.line_oa_kit_promo_redeem(n, 'quick1')->>'ok')::boolean then raise exception '15 分鐘碼'; end if;
  -- 停用。
  perform public.line_oa_kit_promo_set('TEST2099', now() - interval '1 second', 3);
  if public.line_oa_kit_promo_redeem(n, 'TEST2099')->>'error' <> 'expired' then raise exception '停用'; end if;
  -- 猜錯 10 次，當天連對的碼也不收。
  perform public.line_oa_kit_promo_set('OTHER2099', now() + interval '1 day', 5);
  for i in 1..10 loop
    if public.line_oa_kit_promo_redeem(n, 'guess' || i)->>'error' <> 'unknown' then raise exception '猜 %', i; end if;
  end loop;
  if public.line_oa_kit_promo_redeem(n, 'OTHER2099')->>'error' <> 'too_many' then raise exception '要擋住'; end if;
  if has_function_privilege('anon', 'public.line_oa_kit_promo_set(text,timestamptz,int,text,int)', 'execute')
     or has_function_privilege('authenticated', 'public.line_oa_kit_promo_set(text,timestamptz,int,text,int)', 'execute') then raise exception '權限'; end if;
end $$;
rollback;

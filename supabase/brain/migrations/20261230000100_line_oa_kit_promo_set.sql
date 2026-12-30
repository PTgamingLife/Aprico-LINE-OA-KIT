-- 加值碼：由營運者交代 Claude 設定的長期碼（幾天、幾個人），用戶在皮可私訊裡直接輸入就加值。
-- 沿用原本的 line_oa_kit_promo_codes／uses／tries 和 line_oa_kit_promo_redeem，不另做一套；一樣只存雜湊。
-- 設定（在 SQL 執行，碼不要寫進 repo）：
--   select public.line_oa_kit_promo_set('碼', p_days => 30, p_max => 50, p_note => '說明');
-- 停用：把同一組碼再設一次 p_days => -1（馬上過期，已經加值的不受影響）。

-- 單獨打在對話裡也認得的碼：6 到 40 個英文、數字、- 和 _，至少一個英文字母和一個數字；
-- 不是「數字＋單位」（1000ml），也不是會員碼（APR-XXXX）。和 aprico-promo-model.ts 的 promoBare 同一套規則。
create or replace function public.line_oa_kit_promo_set(
  p_code text, p_days int default 30, p_max int default 50, p_note text default '', p_months int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  code text := trim(normalize(coalesce(p_code, ''), NFKC));
  h text := encode(extensions.digest(lower(code), 'sha256'), 'hex');
  until timestamptz; had boolean;
begin
  if code !~ '^[A-Za-z0-9_-]{6,40}$' or code !~ '[A-Za-z]' or code !~ '[0-9]'
     or code ~* '^[0-9]+[a-z]{1,4}$' or code ~* '^apr-?[a-z0-9]{4}$' then
    raise exception 'promo code must be 6 to 40 letters and digits, with at least one of each';
  end if;
  if p_months is null or p_months not between 1 and 12 or p_max is null or p_max not between 1 and 500
     or p_days is null or p_days not between -1 and 366 then
    raise exception 'invalid promo settings';
  end if;
  -- 到台北時間那一天的 23:59:59；0 是今天，-1 是停用。
  until := case when p_days < 0 then now() - interval '1 second'
    else (((now() at time zone 'Asia/Taipei')::date + p_days + 1)::timestamp at time zone 'Asia/Taipei') - interval '1 second' end;
  had := exists (select 1 from public.line_oa_kit_promo_codes where code_hash = h);
  insert into public.line_oa_kit_promo_codes (code_hash, months, max_uses, valid_until, note, plan)
  values (h, p_months, p_max, until, left(coalesce(p_note, ''), 80), 'secretary')
  on conflict (code_hash) do update
    set months = excluded.months, max_uses = excluded.max_uses, valid_until = excluded.valid_until,
        note = excluded.note, plan = excluded.plan;
  return jsonb_build_object('months', p_months, 'maxUses', p_max, 'validUntil', until, 'existed', had,
    'used', (select count(*) from public.line_oa_kit_promo_uses where code_hash = h));
end;
$$;
revoke all on function public.line_oa_kit_promo_set(text, int, int, text, int) from public, anon, authenticated;
grant execute on function public.line_oa_kit_promo_set(text, int, int, text, int) to service_role;

-- 營運者在 LINE 打「加值碼 XXXX」會做一組 15 分鐘的碼：如果 XXXX 是還有效、期限更長的碼，
-- 不可以把它縮短成 15 分鐘。這時回錯誤，對話就把它當成要兌換。
create or replace function public.line_oa_kit_promo_create(
  p_code text, p_months int, p_max int, p_minutes int, p_note text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  h text := encode(extensions.digest(lower(trim(coalesce(p_code, ''))), 'sha256'), 'hex');
  until timestamptz := now() + make_interval(mins => p_minutes);
begin
  if length(trim(coalesce(p_code, ''))) not between 4 and 40 or p_months not between 1 and 12
     or p_max not between 1 and 500 or p_minutes not between 1 and 1440 then
    raise exception 'invalid promo code';
  end if;
  insert into public.line_oa_kit_promo_codes as c (code_hash, months, max_uses, valid_until, note)
  values (h, p_months, p_max, until, left(coalesce(p_note, ''), 80))
  on conflict (code_hash) do update
    set months = excluded.months, max_uses = excluded.max_uses, valid_until = excluded.valid_until, note = excluded.note
    where c.valid_until <= excluded.valid_until;
  if not found then raise exception 'promo code is live'; end if;
  return until;
end;
$$;
revoke all on function public.line_oa_kit_promo_create(text, int, int, int, text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_promo_create(text, int, int, int, text) to service_role;

-- 加值碼 made by the operator's 「加值碼」 command: valid for a few minutes, for a limited
-- number of accounts. Only the hash is stored, as before. Making the same code again renews
-- its deadline and limit (accounts that already used it still cannot use it twice).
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
  insert into public.line_oa_kit_promo_codes (code_hash, months, max_uses, valid_until, note)
  values (h, p_months, p_max, until, left(coalesce(p_note, ''), 80))
  on conflict (code_hash) do update
    set months = excluded.months, max_uses = excluded.max_uses, valid_until = excluded.valid_until, note = excluded.note;
  return until;
end;
$$;
revoke all on function public.line_oa_kit_promo_create(text, int, int, int, text) from public, anon, authenticated;
grant execute on function public.line_oa_kit_promo_create(text, int, int, int, text) to service_role;

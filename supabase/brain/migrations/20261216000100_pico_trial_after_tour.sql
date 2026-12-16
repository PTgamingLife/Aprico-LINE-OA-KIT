-- 皮可試用改為免推薦：五步教學（前 5 則）結束後，第一次再用秘書就自動開始 3 天試用（每天 20 則）。
-- 每人只送一次（trial_until 從沒設定過才送）；試用結束後回到免費，教學後的 10 則免費照舊。
-- 推薦 1 人的禮物光球改成「試用再加 3 天」：試用中就從到期日往後加，沒在試用就從現在起算。

CREATE OR REPLACE FUNCTION pico.pico_take(p_user text, p_commit boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u pico.pico_users; today date := (now() at time zone 'Asia/Taipei')::date;
  used int; kind text; lim int; spent int;
begin
  u := pico.pico_user(p_user);
  select * into u from pico.pico_users where line_user_id = p_user for update;
  used := case when u.day = today then u.day_used else 0 end;
  if exists (select 1 from public.line_oa_kit_subscriptions
             where line_subject = p_user and status = 'active' and paid_until >= today) then kind := 'member';
  else
    -- 教學 5 則已用完、從沒試用過：現在開始 3 天試用。
    if u.trial_until is null and u.free_used >= 5 then
      update pico.pico_users set trial_until = now() + interval '3 days'
        where line_user_id = p_user returning * into u;
    end if;
    if u.trial_until > now() then kind := 'trial'; else kind := 'free'; end if;
  end if;
  if kind = 'free' then lim := 15; spent := u.free_used; else lim := 20; spent := used; end if;
  if spent >= lim then return jsonb_build_object('allowed', false, 'kind', kind, 'left', 0, 'used', u.free_used); end if;
  if coalesce((select calls from pico.pico_budget where day = today), 0) >= 3000 then
    return jsonb_build_object('allowed', false, 'kind', 'busy', 'left', lim - spent, 'used', u.free_used);
  end if;
  if p_commit then
    insert into pico.pico_budget (day, calls) values (today, 1)
      on conflict (day) do update set calls = pico.pico_budget.calls + 1;
    if kind = 'free' then
      update pico.pico_users set free_used = free_used + 1 where line_user_id = p_user;
      u.free_used := u.free_used + 1;
    else
      update pico.pico_users set day = today, day_used = used + 1 where line_user_id = p_user;
    end if;
    spent := spent + 1;
  end if;
  return jsonb_build_object('allowed', true, 'kind', kind, 'left', lim - spent, 'used', u.free_used);
end;
$function$;
revoke all on function pico.pico_take(p_user text, p_commit boolean) from public, anon, authenticated, pico_app;
grant execute on function pico.pico_take(p_user text, p_commit boolean) to service_role;

CREATE OR REPLACE FUNCTION pico.pico_gift(p_user text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u pico.pico_users;
begin
  u := pico.pico_user(p_user);
  update pico.pico_users
    set gift_opened_at = now(),
        trial_until = greatest(coalesce(trial_until, now()), now()) + interval '3 days'
    where line_user_id = p_user and refs >= 1 and gift_opened_at is null
    returning * into u;
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'trial_until', u.trial_until);
end;
$function$;
revoke all on function pico.pico_gift(p_user text) from public, anon, authenticated, pico_app;
grant execute on function pico.pico_gift(p_user text) to service_role;

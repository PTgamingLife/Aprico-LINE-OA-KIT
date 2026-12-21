-- 「我的挑戰」的「看圖表」按鈕：替已接受的成員直接發一條看板連結（kind view，只能看，挑戰結束後 3 天失效）。
-- 只給 service_role（line-assistant 呼叫）；同一人同一挑戰最多 60 條，避免一直開卡片累積太多。
create or replace function public.lm_ch_board_issue(p_ch uuid, p_member text, p_now timestamp with time zone default now())
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; v_exp timestamptz; v_n int;
begin
  if p_member is null or p_member !~ '^U[0-9a-f]{32}$' then return null; end if;
  select * into c from public.lm_challenges where id = p_ch;
  if not found or c.status not in ('pending','active','done') then return null; end if;
  if not exists (select 1 from public.lm_challenge_members m
                  where m.challenge_id = c.id and m.member_id = p_member and m.status = 'accepted') then
    return null; end if;
  v_exp := ((c.end_date + 4)::timestamp at time zone 'Asia/Taipei');
  if v_exp <= p_now then return null; end if;
  select count(*) into v_n from public.lm_ch_links
   where challenge_id = c.id and member_id = p_member and kind = 'view';
  if v_n >= 60 then return null; end if;
  return public.lm_ch_new_link(c.id, p_member, 'view', null, v_exp);
end $function$;

revoke all on function public.lm_ch_board_issue(uuid, text, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.lm_ch_board_issue(uuid, text, timestamp with time zone) to service_role;

-- 好友分享、串接、群組的資料庫函式（security definer）。身分一律取自 pico.pico_caller()：
-- pico_app 的 JWT 本人；系統（service_role）只能用在群組整理存檔與清除。
-- 回傳 jsonb：成功 {ok:true,...}，失敗 {error:'代碼'}，由程式轉成中文訊息。

create or replace function pico.pico_link_request(p_code text, p_nickname text, p_my_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller(); code text; nick text; v_friend text;
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  code := upper(regexp_replace(coalesce(p_code, ''), '^\s*(APR-?)?', '', 'i'));
  nick := left(btrim(coalesce(p_nickname, '')), 12);
  if code !~ '^[A-Z0-9]{4,12}$' then return jsonb_build_object('error', 'bad_code'); end if;
  if nick = '' then return jsonb_build_object('error', 'bad_name'); end if;
  if not pico.pico_paid(me) then return jsonb_build_object('error', 'not_member'); end if;
  if exists (select 1 from pico.pico_links where owner = me and nickname = nick) then return jsonb_build_object('error', 'name_taken'); end if;
  if (select count(*) from pico.pico_links where owner = me) >= 20 then return jsonb_build_object('error', 'max'); end if;
  select line_user_id into v_friend from pico.pico_users where ref_code = code;
  if v_friend is null then return jsonb_build_object('error', 'unknown'); end if;
  if v_friend = me then return jsonb_build_object('error', 'self'); end if;
  if exists (select 1 from pico.pico_links where owner = me and pico_links.friend = v_friend) then return jsonb_build_object('error', 'exists'); end if;
  if not pico.pico_paid(v_friend) then return jsonb_build_object('error', 'friend_not_member'); end if;
  insert into pico.pico_links (owner, friend, status, nickname, their_name) values
    (me, v_friend, 'sent', nick, null),
    (v_friend, me, 'received', null, coalesce(nullif(left(btrim(coalesce(p_my_name, '')), 40), ''), 'Aprico 會員'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function pico.pico_link_accept(p_id bigint, p_nickname text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller(); l pico.pico_links; nick text := left(btrim(coalesce(p_nickname, '')), 12);
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  select * into l from pico.pico_links where id = p_id and owner = me and status = 'received' for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if nick = '' then return jsonb_build_object('error', 'bad_name'); end if;
  if not pico.pico_paid(me) then return jsonb_build_object('error', 'not_member'); end if;
  if exists (select 1 from pico.pico_links where owner = me and nickname = nick and id <> l.id) then return jsonb_build_object('error', 'name_taken'); end if;
  update pico.pico_links set status = 'active', nickname = nick where id = l.id;
  update pico.pico_links set status = 'active' where owner = l.friend and friend = me;
  return jsonb_build_object('ok', true);
end $$;

create or replace function pico.pico_link_remove(p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller(); other text;
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  select friend into other from pico.pico_links where id = p_id and owner = me;
  if other is null then return jsonb_build_object('error', 'not_found'); end if;
  delete from pico.pico_links where (owner = me and friend = other) or (owner = other and friend = me);
  return jsonb_build_object('ok', true);
end $$;

create or replace function pico.pico_invite_view(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller(); inv pico.pico_invites;
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  select * into inv from pico.pico_invites where token = p_token and expires_at > now();
  if not found then return jsonb_build_object('error', 'expired'); end if;
  if inv.owner = me then return jsonb_build_object('error', 'self'); end if;
  return jsonb_build_object('ok', true, 'from', inv.name, 'expiresAt', inv.expires_at, 'paid', pico.pico_paid(me),
    'linked', exists (select 1 from pico.pico_links where owner = me and friend = inv.owner and status = 'active'));
end $$;

create or replace function pico.pico_invite_accept(p_token text, p_nickname text, p_my_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller(); inv pico.pico_invites; nick text;
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  select * into inv from pico.pico_invites where token = p_token and expires_at > now();
  if not found then return jsonb_build_object('error', 'expired'); end if;
  if inv.owner = me then return jsonb_build_object('error', 'self'); end if;
  if not pico.pico_paid(me) then return jsonb_build_object('error', 'not_member'); end if;
  if exists (select 1 from pico.pico_links where owner = me and friend = inv.owner and status = 'active') then
    return jsonb_build_object('ok', true, 'linked', true); end if;
  if not pico.pico_paid(inv.owner) then return jsonb_build_object('error', 'friend_not_member'); end if;
  nick := coalesce(nullif(left(btrim(coalesce(p_nickname, '')), 12), ''), left(inv.name, 12));
  if exists (select 1 from pico.pico_links where owner = me and friend <> inv.owner and nickname = nick) then
    return jsonb_build_object('error', 'name_taken'); end if;
  if (select count(*) from pico.pico_links where owner = me and friend <> inv.owner) >= 20
     or (select count(*) from pico.pico_links where owner = inv.owner and friend <> me) >= 20 then
    return jsonb_build_object('error', 'max'); end if;
  delete from pico.pico_links where (owner = me and friend = inv.owner) or (owner = inv.owner and friend = me);
  insert into pico.pico_links (owner, friend, status, nickname, their_name) values
    (me, inv.owner, 'active', nick, coalesce(nullif(left(inv.name, 40), ''), 'Aprico 會員')),
    (inv.owner, me, 'active', null, coalesce(nullif(left(btrim(coalesce(p_my_name, '')), 40), ''), 'Aprico 會員'));
  return jsonb_build_object('ok', true, 'linked', true, 'name', nick);
end $$;

-- 傳給已串接的朋友：雙方都同意串接、都是會員；一次最多 20 筆，只能放進對方的收件匣。
create or replace function pico.pico_share_send(p_friend text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller(); r jsonb; n int := 0;
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  if not exists (select 1 from pico.pico_links where owner = me and friend = p_friend and status = 'active')
     or not exists (select 1 from pico.pico_links where owner = p_friend and friend = me and status = 'active') then
    return jsonb_build_object('error', 'not_linked'); end if;
  if not pico.pico_paid(me) then return jsonb_build_object('error', 'not_member'); end if;
  if not pico.pico_paid(p_friend) then return jsonb_build_object('error', 'friend_not_member'); end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 20 then
    return jsonb_build_object('error', 'bad_rows'); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(r ->> 'kind', '') not in ('event', 'todo', 'memo')
       or char_length(btrim(coalesce(r ->> 'title', ''))) not between 1 and 80
       or (r ->> 'day' is not null and r ->> 'day' !~ '^\d{4}-\d{2}-\d{2}$')
       or coalesce(r ->> 'time', '') !~ '^(|([01]\d|2[0-3]):[0-5]\d)$' then
      return jsonb_build_object('error', 'bad_rows'); end if;
  end loop;
  insert into pico.pico_inbox (from_user, to_user, kind, day, "time", title, status)
    select me, p_friend, x ->> 'kind', nullif(x ->> 'day', '')::date, coalesce(x ->> 'time', ''), btrim(x ->> 'title'), 'pending'
      from jsonb_array_elements(p_rows) x;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

-- 寄件人看過回覆：只標自己傳出、已回覆的列。
create or replace function pico.pico_inbox_mark_told(p_ids bigint[])
returns void language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller();
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  update pico.pico_inbox set told_at = now()
   where id = any (p_ids) and from_user = me and status <> 'pending' and told_at is null;
end $$;

-- 「皮可 加入」：只能綁自己；群組列由系統在收到群組事件時建立。
create or replace function pico.pico_group_join(p_group text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller();
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  if not exists (select 1 from pico.pico_groups where group_id = p_group) then return jsonb_build_object('error', 'no_group'); end if;
  if exists (select 1 from pico.pico_group_members where group_id = p_group and line_user_id = me) then
    return jsonb_build_object('ok', true, 'already', true); end if;
  if not pico.pico_paid(me) then return jsonb_build_object('error', 'not_member'); end if;
  insert into pico.pico_group_members (group_id, line_user_id, name, features, digested_at)
    values (p_group, me, left(coalesce(p_name, ''), 40), '{"ai": true, "todo": true, "calendar": true}'::jsonb, now());
  return jsonb_build_object('ok', true);
end $$;

-- 「皮可 退出」／會員中心解除：刪自己的綁定，以及自己那份群組訊息。
create or replace function pico.pico_group_leave(p_group text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller();
begin
  if me is null then raise exception 'pico_no_identity'; end if;
  delete from pico.pico_group_members where group_id = p_group and line_user_id = me;
  delete from pico.pico_group_msgs where group_id = p_group and line_user_id = me;
  return jsonb_build_object('ok', true);
end $$;

-- 群組整理結果：只放進「這位會員自己」的收件匣與整理結果。pico_app 只能存自己的；系統可代存。
create or replace function pico.pico_group_digest_save(p_group text, p_member text, p_rows jsonb, p_note_title text, p_note_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := pico.pico_caller(); r jsonb; n int := 0;
begin
  if me is not null and me <> p_member then raise exception 'pico_not_you'; end if;
  if not exists (select 1 from pico.pico_group_members where group_id = p_group and line_user_id = p_member) then
    return jsonb_build_object('error', 'not_member_of_group'); end if;
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 60 then
    return jsonb_build_object('error', 'bad_rows'); end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    if coalesce(r ->> 'kind', '') not in ('event', 'todo', 'memo')
       or char_length(btrim(coalesce(r ->> 'title', ''))) not between 1 and 80
       or (r ->> 'day' is not null and r ->> 'day' !~ '^\d{4}-\d{2}-\d{2}$')
       or coalesce(r ->> 'time', '') !~ '^(|([01]\d|2[0-3]):[0-5]\d)$'
       or coalesce(r ->> 'end_time', '') !~ '^(|([01]\d|2[0-3]):[0-5]\d)$' then
      return jsonb_build_object('error', 'bad_rows'); end if;
  end loop;
  insert into pico.pico_inbox (from_user, to_user, kind, day, "time", end_time, location, title, status)
    select p_group, p_member, x ->> 'kind', nullif(x ->> 'day', '')::date, coalesce(x ->> 'time', ''), coalesce(x ->> 'end_time', ''),
           left(coalesce(x ->> 'location', ''), 60), btrim(x ->> 'title'), 'pending'
      from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x;
  get diagnostics n = row_count;
  if char_length(btrim(coalesce(p_note_body, ''))) between 1 and 1500 then
    insert into pico.pico_group_notes (group_id, line_user_id, title, body)
      values (p_group, p_member, coalesce(nullif(left(btrim(coalesce(p_note_title, '')), 60), ''), '整理結果'), btrim(p_note_body));
  end if;
  return jsonb_build_object('ok', true, 'items', n);
end $$;

-- 系統清除：每位會員自己那份群組訊息，依自己的設定 24 小時或 7 天；整理結果 30 天。
create or replace function pico.pico_group_cleanup()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if pico.pico_caller() is not null then raise exception 'pico_system_only'; end if;
  delete from pico.pico_group_msgs where created_at < now() - interval '7 days';
  delete from pico.pico_group_msgs g where created_at < now() - interval '24 hours'
    and not exists (select 1 from pico.pico_group_members m where m.group_id = g.group_id and m.line_user_id = g.line_user_id and m.keep7);
  delete from pico.pico_group_notes where created_at < now() - interval '30 days';
end $$;

do $$
declare f text;
begin
  foreach f in array array['pico_link_request(text,text,text)','pico_link_accept(bigint,text)','pico_link_remove(bigint)',
    'pico_invite_view(text)','pico_invite_accept(text,text,text)','pico_share_send(text,jsonb)','pico_inbox_mark_told(bigint[])',
    'pico_group_join(text,text)','pico_group_leave(text)','pico_group_digest_save(text,text,jsonb,text,text)'] loop
    execute format('revoke all on function pico.%s from public, anon, authenticated', f);
    execute format('grant execute on function pico.%s to pico_app, service_role', f);
  end loop;
end $$;
revoke all on function pico.pico_group_cleanup() from public, anon, authenticated, pico_app;
grant execute on function pico.pico_group_cleanup() to service_role;

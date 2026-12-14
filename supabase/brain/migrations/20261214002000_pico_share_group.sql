-- 好友分享與群組改為資料庫層隔離（2026-12-14）。
-- 跨兩人的動作只能透過下面的 security definer 函式，函式只認 JWT 上的身分（pico.pico_me()），
-- 不接受程式傳入的使用者 ID。群組訊息改成「每位綁定會員各存一份」：line_user_id = 擁有這份的會員，
-- sender_id = 發言者。收群組訊息、整理時間、到期清除屬系統工作（service_role）。

-- ── 呼叫者身分 ──────────────────────────────────────────────────────────────
-- pico_app → 本人 LINE ID；service_role → null（系統）；其他 → 拒絕。
create or replace function pico.pico_caller()
returns text language plpgsql stable set search_path = '' as $$
declare r text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
begin
  if r = 'pico_app' then
    if pico.pico_me() is null or pico.pico_me() !~ '^U[0-9a-f]{32}$' then raise exception 'pico_no_identity'; end if;
    return pico.pico_me();
  end if;
  if r = 'service_role' then return null; end if;
  raise exception 'pico_no_identity';
end $$;
revoke all on function pico.pico_caller() from public, anon, authenticated;
grant execute on function pico.pico_caller() to pico_app, service_role;

create or replace function pico.pico_paid(p_user text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.line_oa_kit_subscriptions where line_subject = p_user and status = 'active'
                 and paid_until >= (now() at time zone 'Asia/Taipei')::date);
$$;
revoke all on function pico.pico_paid(text) from public, anon, authenticated, pico_app;

-- ── 群組訊息：每位會員一份 ───────────────────────────────────────────────────
alter table pico.pico_group_msgs rename column line_user_id to sender_id;
alter table pico.pico_group_msgs add column line_user_id text;
alter table pico.pico_group_msgs drop constraint if exists pico_group_msgs_message_id_key;
-- 既有訊息複製給該群組每位綁定會員，原列（無擁有者）刪除。
insert into pico.pico_group_msgs (group_id, message_id, sender_id, line_user_id, sender, text, created_at)
  select g.group_id, g.message_id, g.sender_id, m.line_user_id, g.sender, g.text, g.created_at
    from pico.pico_group_msgs g join pico.pico_group_members m on m.group_id = g.group_id
   where g.line_user_id is null;
delete from pico.pico_group_msgs where line_user_id is null;
alter table pico.pico_group_msgs alter column line_user_id set not null;
alter table pico.pico_group_msgs add constraint pico_group_msgs_line_user_id_check check (line_user_id ~ '^U[0-9a-f]{32}$');
alter table pico.pico_group_msgs add constraint pico_group_msgs_owner_message unique (line_user_id, message_id);
drop index if exists pico.pico_group_msgs_at;
create index pico_group_msgs_at on pico.pico_group_msgs (line_user_id, group_id, created_at);
comment on table pico.pico_group_msgs is '群組訊息（每位綁定會員各一份，供整理用，依各自設定 24 小時或 7 天清除）';
comment on column pico.pico_group_msgs.line_user_id is '這份訊息屬於哪位會員（綁定群組的人）';
comment on column pico.pico_group_msgs.sender_id is '發言者 LINE ID（可能不是會員）';

-- ── 收緊規則：只看得到自己的；跨兩人的寫入改走函式 ─────────────────────────────
drop policy if exists pico_group_msgs_member on pico.pico_group_msgs;
create policy pico_group_msgs_own on pico.pico_group_msgs for select to pico_app using (line_user_id = pico.pico_me());
drop policy if exists pico_group_members_read on pico.pico_group_members;
create policy pico_group_members_read on pico.pico_group_members for select to pico_app using (line_user_id = pico.pico_me());
drop policy if exists pico_group_notes_read on pico.pico_group_notes;
create policy pico_group_notes_read on pico.pico_group_notes for select to pico_app using (line_user_id = pico.pico_me());
drop policy if exists pico_group_notes_add on pico.pico_group_notes;
revoke insert on table pico.pico_group_notes from pico_app;

drop policy if exists pico_inbox_send on pico.pico_inbox;
revoke insert on table pico.pico_inbox from pico_app;
drop policy if exists pico_links_add on pico.pico_links;
drop policy if exists pico_links_drop on pico.pico_links;
drop policy if exists pico_links_edit on pico.pico_links;
revoke insert, delete on table pico.pico_links from pico_app;
create policy pico_links_rename on pico.pico_links for update to pico_app
  using (line_user_id = pico.pico_me()) with check (line_user_id = pico.pico_me());
drop policy if exists pico_links_read on pico.pico_links;
create policy pico_links_read on pico.pico_links for select to pico_app using (line_user_id = pico.pico_me());
-- 欄位層級：自己的列也只能改特定欄位（不能改 friend／group_id 等關聯欄位）。
revoke update on table pico.pico_links from pico_app;
grant update (nickname) on table pico.pico_links to pico_app;
revoke update on table pico.pico_group_members from pico_app;
grant update (features, tally, keep7, digested_at) on table pico.pico_group_members to pico_app;
revoke update on table pico.pico_inbox from pico_app;
grant update (status, decided_at) on table pico.pico_inbox to pico_app;
revoke select on table pico.pico_group_msgs from pico_app;
grant select on table pico.pico_group_msgs to pico_app;

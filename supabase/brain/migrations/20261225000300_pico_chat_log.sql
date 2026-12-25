-- 皮可對話紀錄（程式代號 pcl_）：每天檢查皮可答錯、答不知道、前後矛盾、用戶抱怨、封鎖。
-- 規則（Poting 12/22–12/25 確認）：後台（管理員發送中心）總開關，預設關；開著才記 1 對 1 私訊，
-- 群組不記；每筆 3 天後自動刪除（關掉開關後，已記的照樣 3 天後刪）。用戶讀不到（系統表）。

create table if not exists pico.pico_chatlog_control (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into pico.pico_chatlog_control (id) values (true) on conflict do nothing;
comment on table pico.pico_chatlog_control is '系統表：皮可對話紀錄總開關（一列；後台管理員發送中心切換）';

create table if not exists pico.pico_chat_log (
  id bigint generated always as identity primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  at timestamptz not null default now(),
  dir text not null check (dir in ('in', 'out', 'event')),
  kind text not null default '' check (char_length(kind) <= 40),
  text text not null default '' check (char_length(text) <= 1000),
  flag text check (flag is null or flag in ('fail', 'unsure', 'complain', 'unfollow'))
);
create index if not exists pico_chat_log_at on pico.pico_chat_log (at);
create index if not exists pico_chat_log_user on pico.pico_chat_log (line_user_id, at);
comment on table pico.pico_chat_log is '系統表：皮可 1 對 1 私訊紀錄（in 用戶／out 皮可／event 加好友封鎖），3 天後自動刪，供每日檢查找錯';
comment on column pico.pico_chat_log.flag is '寫入時粗判：fail 皮可說做不到、unsure 答不出、complain 用戶不滿、unfollow 封鎖';

-- 只有 service_role 能碰（RLS 開著、沒有任何 policy）。
alter table pico.pico_chatlog_control enable row level security;
alter table pico.pico_chatlog_control force row level security;
alter table pico.pico_chat_log enable row level security;
alter table pico.pico_chat_log force row level security;
revoke all on table pico.pico_chatlog_control from public, anon, authenticated, pico_app;
revoke all on table pico.pico_chat_log from public, anon, authenticated, pico_app;
grant all on table pico.pico_chatlog_control to service_role;
grant all on table pico.pico_chat_log to service_role;
grant usage on all sequences in schema pico to service_role;

-- 每小時刪掉超過 3 天的紀錄。
select cron.schedule('pico-chat-log-purge', '41 * * * *', $$delete from pico.pico_chat_log where at < now() - interval '3 days';$$);

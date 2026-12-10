-- 行事曆 ← Google 行事曆（付費會員）：會員貼上 Google 行事曆的 iCal 私密網址，每小時讀一次，
-- 變成唯讀的行程（source_kind = 'google'，ext_uid = Google 的事件編號＋日期，用來對應同一筆）。
--   * line_oa_kit_sec_gcal: 每人一個網址（等於鑰匙，只給 service_role，頁面只看得到遮住的網址）。
create table if not exists public.line_oa_kit_sec_gcal (
  line_user_id text primary key check (line_user_id ~ '^U[0-9a-f]{32}$'),
  url text not null check (url ~ '^https://calendar\.google\.com/calendar/ical/' and char_length(url) <= 400),
  synced_at timestamptz not null default to_timestamp(0),
  error text not null default '' check (char_length(error) <= 120),
  count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists line_oa_kit_sec_gcal_due_idx on public.line_oa_kit_sec_gcal (synced_at);
alter table public.line_oa_kit_sec_gcal enable row level security;
revoke all on public.line_oa_kit_sec_gcal from public, anon, authenticated;
grant select, insert, update, delete on public.line_oa_kit_sec_gcal to service_role;

alter table public.line_oa_kit_sec_events add column if not exists ext_uid text check (ext_uid is null or char_length(ext_uid) <= 300);
create unique index if not exists line_oa_kit_sec_events_ext_uid on public.line_oa_kit_sec_events (line_user_id, ext_uid);
alter table public.line_oa_kit_sec_events drop constraint if exists line_oa_kit_sec_events_detail_check;
alter table public.line_oa_kit_sec_events
  add constraint line_oa_kit_sec_events_detail_check check (
    length(location) <= 60 and length(note) <= 300 and length(source_name) <= 40
    and source_kind in ('self', 'group', 'friend', 'google'));

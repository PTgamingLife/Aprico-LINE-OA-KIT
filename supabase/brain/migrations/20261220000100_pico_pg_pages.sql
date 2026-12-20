-- 限時頁（程式代號 pg）：會員中心「📄 限時頁」。每位會員／試用者自己開 1～5 天的頁面，
-- 把想看的紀錄或統計放在同一頁。表裡只存「設定」，每次打開都即時讀 pico_events，不另存資料副本。
-- 到期後設定保留 30 天，讓使用者「沿用設定再開一頁」，之後由每日排程刪除。
-- 擁有者欄位沿用 pico 慣例叫 line_user_id（隔離測試與 RLS 都靠它），其餘欄位加 pg_ 前綴。

create table if not exists pico.pico_pg_pages (
  pg_id bigint generated always as identity primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  pg_title text not null check (char_length(pg_title) between 1 and 20),
  pg_template text not null check (pg_template in ('week_events', 'todo_sprint', 'expense', 'custom')),
  pg_modules jsonb not null check (jsonb_typeof(pg_modules) = 'array' and jsonb_array_length(pg_modules) between 1 and 6),
  pg_range_kind text not null check (pg_range_kind in ('today', 'this_week', 'next_week', 'last7', 'custom')),
  pg_range_from date not null,
  pg_range_to date not null,
  pg_days smallint not null check (pg_days between 1 and 5),
  pg_theme text not null default 'lavender' check (pg_theme in ('lavender')),
  pg_cover text not null default 'calendar' check (pg_cover in ('calendar', 'check', 'coin', 'star')),
  pg_created_at timestamptz not null default now(),
  pg_expires_at timestamptz not null,
  pg_share_token text check (pg_share_token is null or pg_share_token ~ '^[0-9a-f]{48}$'),
  pg_view_count integer not null default 0,
  pg_deleted_at timestamptz,
  check (pg_range_to >= pg_range_from and pg_range_to - pg_range_from <= 30),
  check (pg_expires_at > pg_created_at)
);
create index if not exists pico_pg_pages_owner on pico.pico_pg_pages (line_user_id, pg_expires_at desc);
create unique index if not exists pico_pg_pages_share on pico.pico_pg_pages (pg_share_token) where pg_share_token is not null;

comment on table pico.pico_pg_pages is '限時頁：會員自己開的 1～5 天頁面設定（不存紀錄副本）';
comment on column pico.pico_pg_pages.line_user_id is '擁有者 LINE 使用者 ID';
comment on column pico.pico_pg_pages.pg_modules is '模組陣列，例 [{"type":"events"},{"type":"stats"}]，最多 6 個';
comment on column pico.pico_pg_pages.pg_range_kind is '資料範圍種類，重開時依此重算日期';
comment on column pico.pico_pg_pages.pg_expires_at is '到期時間 = 建立時間 + pg_days × 24 小時';
comment on column pico.pico_pg_pages.pg_share_token is '分享連結鑰匙（第二版才用，第一版一律 null）';
comment on column pico.pico_pg_pages.pg_view_count is '分享頁被打開次數（第二版）';
comment on column pico.pico_pg_pages.pg_deleted_at is '使用者手動刪除的時間';

-- 隔離：只有 service_role 與「本人」的 pico_app 能碰。
alter table pico.pico_pg_pages enable row level security;
alter table pico.pico_pg_pages force row level security;
revoke all on table pico.pico_pg_pages from public, anon, authenticated, pico_app;
grant all on table pico.pico_pg_pages to service_role;
grant select, insert, update, delete on table pico.pico_pg_pages to pico_app;
drop policy if exists pico_pg_pages_own on pico.pico_pg_pages;
create policy pico_pg_pages_own on pico.pico_pg_pages for all to pico_app
  using (line_user_id = pico.pico_me()) with check (line_user_id = pico.pico_me());
grant usage on all sequences in schema pico to pico_app, service_role;

-- 到期超過 30 天的頁面（含手動刪除的）每天清掉。
create or replace function pico.pico_pg_cleanup()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from pico.pico_pg_pages
   where pg_expires_at < now() - interval '30 days'
      or pg_deleted_at < now() - interval '30 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function pico.pico_pg_cleanup() from public, anon, authenticated, pico_app;
grant execute on function pico.pico_pg_cleanup() to service_role;

select cron.schedule('pico-pg-cleanup', '23 19 * * *', $$select pico.pico_pg_cleanup();$$);

-- 上限也由資料庫把關：同時最多 3 頁、24 小時內最多建立 10 頁（含已刪除）。
-- 同一位使用者的建立依序處理（advisory lock），兩個請求同時送也不會超過上限。
create or replace function pico.pico_pg_limit()
returns trigger language plpgsql set search_path = '' as $$
declare live integer; recent integer;
begin
  perform pg_advisory_xact_lock(hashtext('pico_pg:' || new.line_user_id));
  select count(*) into live from pico.pico_pg_pages
   where line_user_id = new.line_user_id and pg_deleted_at is null and pg_expires_at > now();
  if live >= 3 then raise exception 'pico_pg_full' using errcode = 'check_violation'; end if;
  select count(*) into recent from pico.pico_pg_pages
   where line_user_id = new.line_user_id and pg_created_at > now() - interval '24 hours';
  if recent >= 10 then raise exception 'pico_pg_daily' using errcode = 'check_violation'; end if;
  return new;
end $$;
revoke all on function pico.pico_pg_limit() from public, anon, authenticated;
drop trigger if exists pico_pg_limit on pico.pico_pg_pages;
create trigger pico_pg_limit before insert on pico.pico_pg_pages for each row execute function pico.pico_pg_limit();

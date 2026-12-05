-- 串接 and 收到的訊息: members link with each other by 會員碼 (both agree, then both ways),
-- then 皮可 can send a 行程・待辦・備忘 to a linked friend; it waits in their 收到的訊息
-- until they agree. Linking is not a referral.
create table if not exists public.line_oa_kit_sec_links (
  id bigint generated always as identity primary key,
  owner text not null check (owner ~ '^U[0-9a-f]{32}$'),
  friend text not null check (friend ~ '^U[0-9a-f]{32}$' and friend <> owner),
  status text not null check (status in ('sent', 'received', 'active')),
  nickname text check (char_length(nickname) between 1 and 12),
  their_name text check (char_length(their_name) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (owner, friend)
);
create index if not exists line_oa_kit_sec_links_friend on public.line_oa_kit_sec_links (friend);
alter table public.line_oa_kit_sec_links enable row level security;
revoke all on public.line_oa_kit_sec_links from public, anon, authenticated;

create table if not exists public.line_oa_kit_sec_inbox (
  id bigint generated always as identity primary key,
  from_user text not null check (from_user ~ '^U[0-9a-f]{32}$'),
  to_user text not null check (to_user ~ '^U[0-9a-f]{32}$'),
  kind text not null check (kind in ('event', 'todo', 'memo')),
  day date,
  time text not null default '' check (time = '' or time ~ '^\d{2}:\d{2}$'),
  title text not null check (char_length(title) between 1 and 80),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  told_at timestamptz
);
create index if not exists line_oa_kit_sec_inbox_to on public.line_oa_kit_sec_inbox (to_user, status, created_at desc);
create index if not exists line_oa_kit_sec_inbox_from on public.line_oa_kit_sec_inbox (from_user, created_at desc);
alter table public.line_oa_kit_sec_inbox enable row level security;
revoke all on public.line_oa_kit_sec_inbox from public, anon, authenticated;

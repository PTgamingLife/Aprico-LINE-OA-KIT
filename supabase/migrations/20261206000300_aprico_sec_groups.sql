-- 群組 (members only): the Aprico OA joins a LINE group and never pushes there. A paid member
-- says 「皮可 加入」 in the group to bind it, then chooses on 會員中心 → 👥 群組 what to collect:
-- 行事曆, 待辦備忘, a 自訂整理 (e.g. 統計便當) and AI 回覆 (「皮可…」 in the group, counted).
-- Group messages are kept 24 hours (7 days when a bound member asks), analysed per member at
-- their 整理時間 or on request; what is found waits in their 訊息通知 to be agreed.
create table if not exists public.line_oa_kit_sec_groups (
  group_id text primary key check (group_id ~ '^[CR][0-9a-f]{32}$'),
  name text not null default '' check (char_length(name) <= 60),
  active boolean not null default true,
  joined_at timestamptz not null default now()
);
create table if not exists public.line_oa_kit_sec_group_members (
  id bigint generated always as identity primary key,
  group_id text not null references public.line_oa_kit_sec_groups (group_id) on delete cascade,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  name text not null default '' check (char_length(name) <= 40),
  features jsonb not null default '{"calendar": true, "todo": true, "ai": true}'::jsonb,
  tally text not null default '' check (char_length(tally) <= 60),
  keep7 boolean not null default false,
  digested_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (group_id, line_user_id)
);
create index if not exists line_oa_kit_sec_group_members_user on public.line_oa_kit_sec_group_members (line_user_id);
create table if not exists public.line_oa_kit_sec_group_msgs (
  id bigint generated always as identity primary key,
  group_id text not null references public.line_oa_kit_sec_groups (group_id) on delete cascade,
  message_id text not null unique check (char_length(message_id) between 1 and 40),
  line_user_id text not null default '',
  sender text not null default '' check (char_length(sender) <= 40),
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists line_oa_kit_sec_group_msgs_at on public.line_oa_kit_sec_group_msgs (group_id, created_at);
-- 自訂整理 results (統計便當、飲料…), kept 30 days.
create table if not exists public.line_oa_kit_sec_group_notes (
  id bigint generated always as identity primary key,
  group_id text not null references public.line_oa_kit_sec_groups (group_id) on delete cascade,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  title text not null check (char_length(title) between 1 and 60),
  body text not null check (char_length(body) between 1 and 1500),
  created_at timestamptz not null default now()
);
create index if not exists line_oa_kit_sec_group_notes_user on public.line_oa_kit_sec_group_notes (line_user_id, created_at desc);

alter table public.line_oa_kit_sec_groups enable row level security;
alter table public.line_oa_kit_sec_group_members enable row level security;
alter table public.line_oa_kit_sec_group_msgs enable row level security;
alter table public.line_oa_kit_sec_group_notes enable row level security;
revoke all on public.line_oa_kit_sec_groups, public.line_oa_kit_sec_group_members,
  public.line_oa_kit_sec_group_msgs, public.line_oa_kit_sec_group_notes from public, anon, authenticated;
grant select, insert, update, delete on public.line_oa_kit_sec_groups, public.line_oa_kit_sec_group_members,
  public.line_oa_kit_sec_group_msgs, public.line_oa_kit_sec_group_notes to service_role;

-- 訊息通知 also holds what a group brought (from_user = the group id), with end time and place.
alter table public.line_oa_kit_sec_inbox drop constraint if exists line_oa_kit_sec_inbox_from_user_check;
alter table public.line_oa_kit_sec_inbox
  add constraint line_oa_kit_sec_inbox_from_user_check check (from_user ~ '^[UCR][0-9a-f]{32}$');
alter table public.line_oa_kit_sec_inbox add column if not exists end_time text not null default '';
alter table public.line_oa_kit_sec_inbox add column if not exists location text not null default '';

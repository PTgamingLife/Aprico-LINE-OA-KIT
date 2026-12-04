-- 皮可聊天模式 and 皮可記得的事 (a three-layer star map: 類別 → 主題 → 重點).
-- pico_until: the chat window (5 minutes after 「皮可」 or the last message in it).
-- pico_units: messages in this window; every 5th one (starting with the 1st) counts as one message.
alter table public.line_oa_kit_sec_users add column if not exists pico_until timestamptz;
alter table public.line_oa_kit_sec_users add column if not exists pico_units int not null default 0;

create table if not exists public.line_oa_kit_sec_memories (
  id bigint generated always as identity primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  category text not null check (category in ('工作','學習','家庭','健康','興趣','心情','目標','人際','生活')),
  topic text not null check (char_length(topic) between 1 and 12),
  fact text not null check (char_length(fact) between 1 and 40),
  weight int not null default 1 check (weight between 1 and 999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists line_oa_kit_sec_memories_user on public.line_oa_kit_sec_memories (line_user_id, weight desc, updated_at desc);
alter table public.line_oa_kit_sec_memories enable row level security;
revoke all on public.line_oa_kit_sec_memories from public, anon, authenticated;

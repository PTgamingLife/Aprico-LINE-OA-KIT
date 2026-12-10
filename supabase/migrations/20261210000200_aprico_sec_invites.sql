-- 串接連結：會員把連結分享到 LINE，5 分鐘內有效、可以多人使用；朋友（也要是會員）點開並同意後
-- 雙方立即串接。分享者可以隨時停用。token 就是鑰匙，只給 service_role。
create table if not exists public.line_oa_kit_sec_invites (
  token text primary key check (token ~ '^[0-9a-f]{32}$'),
  owner text not null check (owner ~ '^U[0-9a-f]{32}$'),
  name text not null default '' check (char_length(name) <= 40),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists line_oa_kit_sec_invites_owner on public.line_oa_kit_sec_invites (owner);
alter table public.line_oa_kit_sec_invites enable row level security;
revoke all on public.line_oa_kit_sec_invites from public, anon, authenticated;
grant select, insert, delete on public.line_oa_kit_sec_invites to service_role;

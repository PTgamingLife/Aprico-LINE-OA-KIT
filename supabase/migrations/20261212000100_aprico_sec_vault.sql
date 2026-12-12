-- 常用個人資料 (保險箱): items are encrypted on the friend's phone; the server keeps only
-- ciphertext and the two wrapped copies of the master key (vault password, recovery code).
-- No decryption code exists on the server and the secretary's AI never reads these tables.
-- Only service_role touches them; the member page goes through the studio function, which
-- scopes every query to the LINE-verified subject.
create table if not exists public.line_oa_kit_sec_vault_keys (
  line_user_id text primary key check (line_user_id ~ '^U[0-9a-f]{32}$'),
  kdf text not null default 'pbkdf2-sha256' check (kdf = 'pbkdf2-sha256'),
  iterations int not null check (iterations between 100000 and 5000000),
  salt_pw text not null check (char_length(salt_pw) <= 64),
  wrap_pw text not null check (char_length(wrap_pw) <= 400),
  salt_rc text not null check (char_length(salt_rc) <= 64),
  wrap_rc text not null check (char_length(wrap_rc) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.line_oa_kit_sec_vault (
  id bigint generated always as identity primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  enc text not null check (char_length(enc) <= 12000),
  iv text not null check (char_length(iv) <= 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists line_oa_kit_sec_vault_user on public.line_oa_kit_sec_vault (line_user_id, updated_at desc);
create table if not exists public.line_oa_kit_sec_vault_log (
  id bigint generated always as identity primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  action text not null check (action in ('setup', 'repass', 'create', 'update', 'delete', 'unlock_fail')),
  item_id bigint,
  at timestamptz not null default now()
);
create index if not exists line_oa_kit_sec_vault_log_user on public.line_oa_kit_sec_vault_log (line_user_id, at desc);

alter table public.line_oa_kit_sec_vault_keys enable row level security;
alter table public.line_oa_kit_sec_vault enable row level security;
alter table public.line_oa_kit_sec_vault_log enable row level security;
revoke all on public.line_oa_kit_sec_vault_keys, public.line_oa_kit_sec_vault, public.line_oa_kit_sec_vault_log from public, anon, authenticated;
grant select, insert, update, delete on public.line_oa_kit_sec_vault_keys, public.line_oa_kit_sec_vault, public.line_oa_kit_sec_vault_log to service_role;

-- 秘書版「卜卦」：一天一卦（台北日期），每人每天一列；record = { sec_ic_lines, sec_ic_coins }。
-- 只給 service_role。
create table if not exists public.line_oa_kit_sec_iching (
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  day date not null,
  record jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (line_user_id, day)
);
alter table public.line_oa_kit_sec_iching enable row level security;
revoke all on public.line_oa_kit_sec_iching from public, anon, authenticated;
grant select, insert, update on public.line_oa_kit_sec_iching to service_role;

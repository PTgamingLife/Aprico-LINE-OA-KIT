-- 專注訓練第三步：外部內容、審核員、分享想法。
--   * line_oa_kit_km_ext_items: 每週六抓的外部候選（只存標題、連結、拆好的觀點，不存原文）；週日審核員勾選。
--   * line_oa_kit_km_reviewers: 某一週的審核員（擁有者以外，用獎勵自薦的成員）。
--   * line_oa_kit_km_shares: 成員分享的想法（AI 遮個資、審過才排隊），隔天取代想法 2。
-- 只給 service_role；成員端 API 只讀本人的分享與審核員看得到的候選。

create table if not exists public.line_oa_kit_km_ext_items (
  id bigserial primary key,
  week date not null,
  theme text not null check (theme in ('strength', 'wealth', 'mutual')),
  source text not null check (char_length(source) between 1 and 40),
  title text not null check (char_length(title) between 1 and 160),
  url text not null check (char_length(url) between 1 and 500),
  stance text not null default '' check (char_length(stance) <= 60),
  side text not null default '' check (side in ('pro', 'con', '')),
  units jsonb not null default '[]'::jsonb,
  quality smallint not null default 0 check (quality between 0 and 4),
  status text not null default 'candidate' check (status in ('candidate', 'picked')),
  picked_by text not null default '' check (char_length(picked_by) <= 40),
  created_at timestamptz not null default now(),
  unique (week, url)
);

create table if not exists public.line_oa_kit_km_reviewers (
  week date not null,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  primary key (week, line_user_id)
);

create table if not exists public.line_oa_kit_km_shares (
  id bigserial primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  name text not null default '' check (char_length(name) <= 40),
  title text not null check (char_length(title) between 1 and 24),
  body text not null check (char_length(body) between 1 and 220),
  action text not null default '' check (char_length(action) <= 60),
  status text not null default 'queued' check (status in ('queued', 'used')),
  vote_day date,
  created_at timestamptz not null default now()
);
create index if not exists line_oa_kit_km_shares_queue_idx on public.line_oa_kit_km_shares (status, created_at);

do $$
declare t text;
begin
  foreach t in array array['line_oa_kit_km_ext_items', 'line_oa_kit_km_reviewers', 'line_oa_kit_km_shares'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on sequence public.line_oa_kit_km_ext_items_id_seq to service_role;
grant usage, select on sequence public.line_oa_kit_km_shares_id_seq to service_role;

-- 外部觀點單元：記是哪一篇（成員單元為 null）。
alter table public.line_oa_kit_km_units add column if not exists ext_id bigint references public.line_oa_kit_km_ext_items (id) on delete cascade;
create index if not exists line_oa_kit_km_units_ext_idx on public.line_oa_kit_km_units (ext_id);

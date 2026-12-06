-- 專注訓練（知識挖礦社群）第一步：遊戲存檔與每日引導對話。
--   * line_oa_kit_fq_saves: 專注試煉（戰場）的整份存檔，一人一份。
--   * line_oa_kit_km_dialogues: 每人每天一段引導對話（一問一答 + 自己寫的一句總結）。
--     對話原文只有本人讀得到（API 只回本人的列）；之後的合成只讀屏蔽後的觀點。
-- 只給 service_role；每個查詢都以 line_user_id 限定本人。

create table if not exists public.line_oa_kit_fq_saves (
  line_user_id text primary key check (line_user_id ~ '^U[0-9a-f]{32}$'),
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.line_oa_kit_km_dialogues (
  id bigserial primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  day date not null,
  theme text not null check (theme in ('strength', 'wealth', 'mutual')),
  item text not null default '' check (char_length(item) <= 80),
  turns jsonb not null default '[]'::jsonb,
  summary text not null default '' check (char_length(summary) <= 200),
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (line_user_id, day)
);
create index if not exists line_oa_kit_km_dialogues_day_idx on public.line_oa_kit_km_dialogues (day);

alter table public.line_oa_kit_fq_saves enable row level security;
alter table public.line_oa_kit_km_dialogues enable row level security;
revoke all on public.line_oa_kit_fq_saves from public, anon, authenticated;
revoke all on public.line_oa_kit_km_dialogues from public, anon, authenticated;
grant select, insert, update on public.line_oa_kit_fq_saves to service_role;
grant select, insert, update on public.line_oa_kit_km_dialogues to service_role;
grant usage, select on sequence public.line_oa_kit_km_dialogues_id_seq to service_role;

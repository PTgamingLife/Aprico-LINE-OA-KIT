-- 專注訓練第二步：每天的三個想法、投票、智慧點、週日鼓勵。
--   * line_oa_kit_km_units: 屏蔽個資後的觀點單元（一句一單元），記來源成員；對話原文不進這裡。
--   * line_oa_kit_km_clusters: 觀點分類，跨日累積。
--   * line_oa_kit_km_syntheses: 某個投票日的三個想法（來自前一天、或累積到 6 人的對話）。
--   * line_oa_kit_km_votes: 一人一票，截止前可改。
--   * line_oa_kit_km_points: 智慧點帳（對話、投票、獎金池），不對成員公布。
--   * line_oa_kit_km_cheers: 週日上午的鼓勵，一週一則。
-- 只給 service_role；成員端 API 只讀本人的票與本人的鼓勵。

alter table public.line_oa_kit_km_dialogues add column if not exists synth_day date;
grant update (synth_day) on public.line_oa_kit_km_dialogues to service_role;

create table if not exists public.line_oa_kit_km_clusters (
  id bigserial primary key,
  theme text not null check (theme in ('strength', 'wealth', 'mutual')),
  name text not null check (char_length(name) between 1 and 40),
  summary text not null default '' check (char_length(summary) <= 200),
  created_at timestamptz not null default now()
);

create table if not exists public.line_oa_kit_km_units (
  id bigserial primary key,
  dialogue_id bigint references public.line_oa_kit_km_dialogues (id) on delete cascade,
  line_user_id text check (line_user_id is null or line_user_id ~ '^U[0-9a-f]{32}$'),
  day date not null,
  text text not null check (char_length(text) between 1 and 120),
  quality smallint not null default 0 check (quality between 0 and 4),
  cluster_id bigint references public.line_oa_kit_km_clusters (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists line_oa_kit_km_units_day_idx on public.line_oa_kit_km_units (day);

create table if not exists public.line_oa_kit_km_syntheses (
  vote_day date primary key,
  theme text not null check (theme in ('strength', 'wealth', 'mutual')),
  people integer not null default 0,
  ideas jsonb not null default '[]'::jsonb,
  settled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.line_oa_kit_km_votes (
  vote_day date not null,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  idea smallint not null check (idea between 0 and 2),
  updated_at timestamptz not null default now(),
  primary key (vote_day, line_user_id)
);

create table if not exists public.line_oa_kit_km_points (
  id bigserial primary key,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  day date not null,
  kind text not null check (kind in ('dialogue', 'vote', 'pool', 'bonus', 'spend')),
  points numeric(8, 2) not null,
  created_at timestamptz not null default now(),
  unique (line_user_id, day, kind)
);

create table if not exists public.line_oa_kit_km_cheers (
  week date not null,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  text text not null check (char_length(text) between 1 and 400),
  created_at timestamptz not null default now(),
  primary key (week, line_user_id)
);

do $$
declare t text;
begin
  foreach t in array array['line_oa_kit_km_clusters', 'line_oa_kit_km_units', 'line_oa_kit_km_syntheses',
    'line_oa_kit_km_votes', 'line_oa_kit_km_points', 'line_oa_kit_km_cheers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on sequence public.line_oa_kit_km_clusters_id_seq to service_role;
grant usage, select on sequence public.line_oa_kit_km_units_id_seq to service_role;
grant usage, select on sequence public.line_oa_kit_km_points_id_seq to service_role;

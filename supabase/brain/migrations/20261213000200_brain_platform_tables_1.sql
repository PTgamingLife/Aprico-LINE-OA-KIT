-- Agents Brain design (part 1): Aprico platform tables, copied 1:1 from heart-cards (hhcubvixldieuwdeqnwc).
-- Generated from the live catalog on 2026-12-13; names unchanged on purpose (rename is a separate task).

create table public.line_oa_kit_billing_reminders (
  line_subject text not null,
  paid_until date not null,
  kind text not null,
  sent_at timestamp with time zone default now() not null,
  constraint line_oa_kit_billing_reminders_pkey PRIMARY KEY (line_subject, paid_until, kind),
  constraint line_oa_kit_billing_reminders_kind_check CHECK ((kind = ANY (ARRAY['soon'::text, 'due'::text])))
);
alter table public.line_oa_kit_billing_reminders enable row level security;
revoke all on table public.line_oa_kit_billing_reminders from anon, authenticated;

create table public.line_oa_kit_billing_ticks (
  token_hash text not null,
  expires_at timestamp with time zone not null,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_billing_ticks_pkey PRIMARY KEY (token_hash)
);
alter table public.line_oa_kit_billing_ticks enable row level security;
revoke all on table public.line_oa_kit_billing_ticks from anon, authenticated;

create table public.line_oa_kit_broadcasts (
  id uuid not null,
  line_subject text not null,
  config jsonb not null,
  status text default 'draft'::text not null,
  revision integer default 1 not null,
  confirm_hash text,
  prepared_until timestamp with time zone,
  send_started_at timestamp with time zone,
  request_id text,
  error_code text,
  test_revision integer default 0 not null,
  test_key uuid,
  test_status text,
  test_request_id text,
  test_started_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_broadcasts_pkey PRIMARY KEY (id),
  constraint line_oa_kit_broadcasts_config_check CHECK (((jsonb_typeof(config) = 'object'::text) AND (octet_length((config)::text) <= 16000))),
  constraint line_oa_kit_broadcasts_line_subject_check CHECK ((line_subject ~ '^U[0-9a-f]{32}$'::text)),
  constraint line_oa_kit_broadcasts_revision_check CHECK ((revision > 0)),
  constraint line_oa_kit_broadcasts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'prepared'::text, 'sending'::text, 'accepted'::text, 'failed'::text, 'unknown'::text]))),
  constraint line_oa_kit_broadcasts_test_status_check CHECK ((test_status = ANY (ARRAY['sending'::text, 'accepted'::text, 'failed'::text, 'unknown'::text])))
);
alter table public.line_oa_kit_broadcasts enable row level security;
revoke all on table public.line_oa_kit_broadcasts from anon, authenticated;

create table public.line_oa_kit_build_access (
  project_id uuid not null,
  line_subject text not null,
  granted_at timestamp with time zone default now() not null,
  grant_method text not null,
  setup jsonb default '{}'::jsonb not null,
  setup_revision integer default 0 not null,
  updated_at timestamp with time zone default now() not null,
  build_limit integer default 5 not null,
  constraint line_oa_kit_build_access_pkey PRIMARY KEY (project_id),
  constraint line_oa_kit_build_access_build_limit_check CHECK ((build_limit >= 0)),
  constraint line_oa_kit_build_access_grant_method_check CHECK ((grant_method = ANY (ARRAY['manual_password'::text, 'line_pay'::text]))),
  constraint line_oa_kit_build_access_line_subject_check CHECK ((line_subject ~ '^U[0-9a-f]{32}$'::text)),
  constraint line_oa_kit_build_access_setup_check CHECK (((jsonb_typeof(setup) = 'object'::text) AND (octet_length((setup)::text) < 40000))),
  constraint line_oa_kit_build_access_setup_revision_check CHECK ((setup_revision >= 0))
);
alter table public.line_oa_kit_build_access enable row level security;
revoke all on table public.line_oa_kit_build_access from anon, authenticated;

create table public.line_oa_kit_build_budget (
  id integer not null,
  limit_usd numeric(12,6) not null,
  reserved_usd numeric(12,6) default 0 not null,
  spent_usd numeric(12,6) default 0 not null,
  constraint line_oa_kit_build_budget_pkey PRIMARY KEY (id),
  constraint line_oa_kit_build_budget_id_check CHECK ((id = 1)),
  constraint line_oa_kit_build_budget_limit_usd_check CHECK ((limit_usd >= (0)::numeric)),
  constraint line_oa_kit_build_budget_reserved_usd_check CHECK ((reserved_usd >= (0)::numeric)),
  constraint line_oa_kit_build_budget_spent_usd_check CHECK ((spent_usd >= (0)::numeric))
);
alter table public.line_oa_kit_build_budget enable row level security;
revoke all on table public.line_oa_kit_build_budget from anon, authenticated;

create table public.line_oa_kit_build_jobs (
  id uuid default gen_random_uuid() not null,
  project_id uuid not null,
  line_subject text not null,
  design_revision integer not null,
  setup_revision integer not null,
  status text not null,
  snapshot jsonb not null,
  artifact jsonb,
  usage jsonb,
  error_code text,
  reserved_usd numeric(12,6) default 0.05 not null,
  cost_usd numeric(12,6),
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_build_jobs_project_id_design_revision_setup_rev_key UNIQUE (project_id, design_revision, setup_revision),
  constraint line_oa_kit_build_jobs_pkey PRIMARY KEY (id),
  constraint line_oa_kit_build_jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'draft_ready'::text, 'failed'::text, 'interrupted'::text])))
);
alter table public.line_oa_kit_build_jobs enable row level security;
revoke all on table public.line_oa_kit_build_jobs from anon, authenticated;

create table public.line_oa_kit_build_prefills (
  project_id uuid not null,
  claim uuid not null,
  design_revision integer not null,
  attempts integer not null,
  status text not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_build_prefills_pkey PRIMARY KEY (project_id),
  constraint line_oa_kit_build_prefills_attempts_check CHECK (((attempts >= 1) AND (attempts <= 3))),
  constraint line_oa_kit_build_prefills_status_check CHECK ((status = ANY (ARRAY['running'::text, 'done'::text, 'failed'::text])))
);
alter table public.line_oa_kit_build_prefills enable row level security;
revoke all on table public.line_oa_kit_build_prefills from anon, authenticated;

create table public.line_oa_kit_chat_design_sessions (
  line_subject text not null,
  revision uuid not null,
  state jsonb not null,
  last_event text not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_chat_design_sessions_pkey PRIMARY KEY (line_subject)
);
alter table public.line_oa_kit_chat_design_sessions enable row level security;
revoke all on table public.line_oa_kit_chat_design_sessions from anon, authenticated;

create table public.line_oa_kit_chat_review_sessions (
  line_subject text not null,
  revision uuid not null,
  state jsonb not null,
  last_event text not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_chat_review_sessions_pkey PRIMARY KEY (line_subject)
);
alter table public.line_oa_kit_chat_review_sessions enable row level security;
revoke all on table public.line_oa_kit_chat_review_sessions from anon, authenticated;

create table public.line_oa_kit_connect_codes (
  code_digest text not null,
  line_subject text not null,
  project_id uuid not null,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_connect_codes_pkey PRIMARY KEY (code_digest),
  constraint line_oa_kit_connect_codes_code_digest_check CHECK ((code_digest ~ '^[a-f0-9]{64}$'::text))
);
alter table public.line_oa_kit_connect_codes enable row level security;
revoke all on table public.line_oa_kit_connect_codes from anon, authenticated;

create table public.line_oa_kit_deployments (
  id uuid default gen_random_uuid() not null,
  project_id uuid not null,
  build_job_id uuid not null,
  line_subject text not null,
  status text not null,
  stage text default 'queued'::text not null,
  target jsonb not null,
  app_url text,
  webhook_url text,
  commit_sha text,
  system_checks jsonb default '{}'::jsonb not null,
  user_checks jsonb default '{}'::jsonb not null,
  error_code text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_deployments_build_job_id_key UNIQUE (build_job_id),
  constraint line_oa_kit_deployments_pkey PRIMARY KEY (id),
  constraint line_oa_kit_deployments_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'awaiting_acceptance'::text, 'failed'::text, 'interrupted'::text])))
);
alter table public.line_oa_kit_deployments enable row level security;
revoke all on table public.line_oa_kit_deployments from anon, authenticated;

create table public.line_oa_kit_designs (
  id uuid not null,
  line_subject text not null,
  config jsonb not null,
  revision integer default 1 not null,
  updated_at timestamp with time zone default now() not null,
  confirmed_revision integer,
  constraint line_oa_kit_designs_pkey PRIMARY KEY (id),
  constraint line_oa_kit_designs_config_check CHECK (((jsonb_typeof(config) = 'object'::text) AND (octet_length((config)::text) < 100000))),
  constraint line_oa_kit_designs_line_subject_check CHECK ((line_subject ~ '^U[0-9a-f]{32}$'::text)),
  constraint line_oa_kit_designs_revision_check CHECK ((revision > 0))
);
alter table public.line_oa_kit_designs enable row level security;
revoke all on table public.line_oa_kit_designs from anon, authenticated;

create table public.line_oa_kit_fit_uses (
  line_subject text not null,
  used_at timestamp with time zone default now() not null,
  constraint line_oa_kit_fit_uses_pkey PRIMARY KEY (line_subject),
  constraint line_oa_kit_fit_uses_line_subject_check CHECK ((line_subject ~ '^U[0-9a-f]{32}$'::text))
);
alter table public.line_oa_kit_fit_uses enable row level security;
revoke all on table public.line_oa_kit_fit_uses from anon, authenticated;

create table public.line_oa_kit_fq_saves (
  line_user_id text not null,
  state jsonb default '{}'::jsonb not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_fq_saves_pkey PRIMARY KEY (line_user_id),
  constraint line_oa_kit_fq_saves_line_user_id_check CHECK ((line_user_id ~ '^U[0-9a-f]{32}$'::text))
);
alter table public.line_oa_kit_fq_saves enable row level security;
revoke all on table public.line_oa_kit_fq_saves from anon, authenticated;

create table public.line_oa_kit_github_connections (
  project_id uuid not null,
  line_subject text not null,
  installation_id bigint not null,
  repository_id bigint not null,
  github_user_id bigint not null,
  login text not null,
  full_name text not null,
  verified_at timestamp with time zone default now() not null,
  revoked_at timestamp with time zone,
  constraint line_oa_kit_github_connections_pkey PRIMARY KEY (project_id)
);
alter table public.line_oa_kit_github_connections enable row level security;
revoke all on table public.line_oa_kit_github_connections from anon, authenticated;

create table public.line_oa_kit_github_flows (
  id uuid default gen_random_uuid() not null,
  project_id uuid not null,
  line_subject text not null,
  state_hash text not null,
  browser_hash text not null,
  verifier text not null,
  status text default 'pending'::text not null,
  github_user_id bigint,
  login text,
  choices jsonb default '[]'::jsonb not null,
  truncated boolean default false not null,
  error_code text,
  expires_at timestamp with time zone default (now() + '00:10:00'::interval) not null,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_github_flows_state_hash_key UNIQUE (state_hash),
  constraint line_oa_kit_github_flows_pkey PRIMARY KEY (id),
  constraint line_oa_kit_github_flows_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'ready'::text, 'failed'::text, 'used'::text])))
);
alter table public.line_oa_kit_github_flows enable row level security;
revoke all on table public.line_oa_kit_github_flows from anon, authenticated;

create table public.line_oa_kit_intro_control (
  id boolean default true not null,
  enabled boolean default false not null,
  welcome_enabled boolean default false not null,
  enabled_at timestamp with time zone,
  cards jsonb not null,
  last_check jsonb,
  last_check_at timestamp with time zone,
  constraint line_oa_kit_intro_control_pkey PRIMARY KEY (id),
  constraint line_oa_kit_intro_control_cards_check CHECK (((jsonb_typeof(cards) = 'array'::text) AND (jsonb_array_length(cards) = 2))),
  constraint line_oa_kit_intro_control_id_check CHECK (id)
);
alter table public.line_oa_kit_intro_control enable row level security;
revoke all on table public.line_oa_kit_intro_control from anon, authenticated;

create table public.line_oa_kit_intro_jobs (
  id uuid default gen_random_uuid() not null,
  dedupe_key text not null,
  kind text not null,
  subject text,
  card integer not null,
  config jsonb not null,
  scheduled_at timestamp with time zone not null,
  expires_at timestamp with time zone not null,
  next_attempt_at timestamp with time zone default now() not null,
  depends_on uuid,
  status text default 'pending'::text not null,
  claim_key uuid,
  claimed_at timestamp with time zone,
  attempts integer default 0 not null,
  send_started_at timestamp with time zone,
  accepted_at timestamp with time zone,
  request_id text,
  error_code text,
  checks jsonb,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_intro_jobs_dedupe_key_key UNIQUE (dedupe_key),
  constraint line_oa_kit_intro_jobs_pkey PRIMARY KEY (id),
  constraint line_oa_kit_intro_jobs_card_check CHECK ((card = ANY (ARRAY[1, 2]))),
  constraint line_oa_kit_intro_jobs_check CHECK ((((kind = 'broadcast'::text) AND (subject IS NULL)) OR ((kind = 'push'::text) AND (subject IS NOT NULL)))),
  constraint line_oa_kit_intro_jobs_check1 CHECK ((expires_at > scheduled_at)),
  constraint line_oa_kit_intro_jobs_config_check CHECK (((jsonb_typeof(config) = 'object'::text) AND (octet_length((config)::text) <= 16000))),
  constraint line_oa_kit_intro_jobs_kind_check CHECK ((kind = ANY (ARRAY['broadcast'::text, 'push'::text]))),
  constraint line_oa_kit_intro_jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'preflight'::text, 'sending'::text, 'accepted'::text, 'failed'::text, 'unknown'::text, 'cancelled'::text, 'expired'::text, 'blocked'::text])))
);
alter table public.line_oa_kit_intro_jobs enable row level security;
revoke all on table public.line_oa_kit_intro_jobs from anon, authenticated;

create table public.line_oa_kit_intro_members (
  subject text not null,
  first_event_id text,
  followed_at timestamp with time zone not null,
  active boolean default true not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_intro_members_first_event_id_key UNIQUE (first_event_id),
  constraint line_oa_kit_intro_members_pkey PRIMARY KEY (subject),
  constraint line_oa_kit_intro_members_subject_check CHECK ((subject ~ '^U[0-9a-f]{32}$'::text))
);
alter table public.line_oa_kit_intro_members enable row level security;
revoke all on table public.line_oa_kit_intro_members from anon, authenticated;

create table public.line_oa_kit_intro_ticks (
  id uuid default gen_random_uuid() not null,
  token_hash text not null,
  mode text not null,
  expires_at timestamp with time zone not null,
  claimed_at timestamp with time zone,
  result jsonb,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_intro_ticks_token_hash_key UNIQUE (token_hash),
  constraint line_oa_kit_intro_ticks_pkey PRIMARY KEY (id),
  constraint line_oa_kit_intro_ticks_mode_check CHECK ((mode = ANY (ARRAY['check'::text, 'run'::text])))
);
alter table public.line_oa_kit_intro_ticks enable row level security;
revoke all on table public.line_oa_kit_intro_ticks from anon, authenticated;

create table public.line_oa_kit_km_cheers (
  week date not null,
  line_user_id text not null,
  text text not null,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_km_cheers_pkey PRIMARY KEY (week, line_user_id),
  constraint line_oa_kit_km_cheers_line_user_id_check CHECK ((line_user_id ~ '^U[0-9a-f]{32}$'::text)),
  constraint line_oa_kit_km_cheers_text_check CHECK (((char_length(text) >= 1) AND (char_length(text) <= 400)))
);
alter table public.line_oa_kit_km_cheers enable row level security;
revoke all on table public.line_oa_kit_km_cheers from anon, authenticated;

create table public.line_oa_kit_km_clusters (
  id bigint generated by default as identity not null,
  theme text not null,
  name text not null,
  summary text default ''::text not null,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_km_clusters_pkey PRIMARY KEY (id),
  constraint line_oa_kit_km_clusters_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 40))),
  constraint line_oa_kit_km_clusters_summary_check CHECK ((char_length(summary) <= 200)),
  constraint line_oa_kit_km_clusters_theme_check CHECK ((theme = ANY (ARRAY['strength'::text, 'wealth'::text, 'mutual'::text])))
);
alter table public.line_oa_kit_km_clusters enable row level security;
revoke all on table public.line_oa_kit_km_clusters from anon, authenticated;

create table public.line_oa_kit_km_dialogues (
  id bigint generated by default as identity not null,
  line_user_id text not null,
  day date not null,
  theme text not null,
  item text default ''::text not null,
  turns jsonb default '[]'::jsonb not null,
  summary text default ''::text not null,
  status text default 'open'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  synth_day date,
  constraint line_oa_kit_km_dialogues_line_user_id_day_key UNIQUE (line_user_id, day),
  constraint line_oa_kit_km_dialogues_pkey PRIMARY KEY (id),
  constraint line_oa_kit_km_dialogues_item_check CHECK ((char_length(item) <= 80)),
  constraint line_oa_kit_km_dialogues_line_user_id_check CHECK ((line_user_id ~ '^U[0-9a-f]{32}$'::text)),
  constraint line_oa_kit_km_dialogues_status_check CHECK ((status = ANY (ARRAY['open'::text, 'done'::text]))),
  constraint line_oa_kit_km_dialogues_summary_check CHECK ((char_length(summary) <= 200)),
  constraint line_oa_kit_km_dialogues_theme_check CHECK ((theme = ANY (ARRAY['strength'::text, 'wealth'::text, 'mutual'::text])))
);
alter table public.line_oa_kit_km_dialogues enable row level security;
revoke all on table public.line_oa_kit_km_dialogues from anon, authenticated;

create table public.line_oa_kit_km_ext_items (
  id bigint generated by default as identity not null,
  week date not null,
  theme text not null,
  source text not null,
  title text not null,
  url text not null,
  stance text default ''::text not null,
  side text default ''::text not null,
  units jsonb default '[]'::jsonb not null,
  quality smallint default 0 not null,
  status text default 'candidate'::text not null,
  picked_by text default ''::text not null,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_km_ext_items_week_url_key UNIQUE (week, url),
  constraint line_oa_kit_km_ext_items_pkey PRIMARY KEY (id),
  constraint line_oa_kit_km_ext_items_picked_by_check CHECK ((char_length(picked_by) <= 40)),
  constraint line_oa_kit_km_ext_items_quality_check CHECK (((quality >= 0) AND (quality <= 4))),
  constraint line_oa_kit_km_ext_items_side_check CHECK ((side = ANY (ARRAY['pro'::text, 'con'::text, ''::text]))),
  constraint line_oa_kit_km_ext_items_source_check CHECK (((char_length(source) >= 1) AND (char_length(source) <= 40))),
  constraint line_oa_kit_km_ext_items_stance_check CHECK ((char_length(stance) <= 60)),
  constraint line_oa_kit_km_ext_items_status_check CHECK ((status = ANY (ARRAY['candidate'::text, 'picked'::text]))),
  constraint line_oa_kit_km_ext_items_theme_check CHECK ((theme = ANY (ARRAY['strength'::text, 'wealth'::text, 'mutual'::text]))),
  constraint line_oa_kit_km_ext_items_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 160))),
  constraint line_oa_kit_km_ext_items_url_check CHECK (((char_length(url) >= 1) AND (char_length(url) <= 500)))
);
alter table public.line_oa_kit_km_ext_items enable row level security;
revoke all on table public.line_oa_kit_km_ext_items from anon, authenticated;

create table public.line_oa_kit_km_points (
  id bigint generated by default as identity not null,
  line_user_id text not null,
  day date not null,
  kind text not null,
  points numeric(8,2) not null,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_km_points_line_user_id_day_kind_key UNIQUE (line_user_id, day, kind),
  constraint line_oa_kit_km_points_pkey PRIMARY KEY (id),
  constraint line_oa_kit_km_points_kind_check CHECK ((kind = ANY (ARRAY['dialogue'::text, 'vote'::text, 'pool'::text, 'bonus'::text, 'spend'::text]))),
  constraint line_oa_kit_km_points_line_user_id_check CHECK ((line_user_id ~ '^U[0-9a-f]{32}$'::text))
);
alter table public.line_oa_kit_km_points enable row level security;
revoke all on table public.line_oa_kit_km_points from anon, authenticated;

create table public.line_oa_kit_km_reviewers (
  week date not null,
  line_user_id text not null,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_km_reviewers_pkey PRIMARY KEY (week, line_user_id),
  constraint line_oa_kit_km_reviewers_line_user_id_check CHECK ((line_user_id ~ '^U[0-9a-f]{32}$'::text))
);
alter table public.line_oa_kit_km_reviewers enable row level security;
revoke all on table public.line_oa_kit_km_reviewers from anon, authenticated;


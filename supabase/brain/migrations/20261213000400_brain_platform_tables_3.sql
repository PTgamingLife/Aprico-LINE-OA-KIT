-- Agents Brain design (part 3): Aprico platform tables, copied 1:1 from heart-cards (hhcubvixldieuwdeqnwc).
-- Generated from the live catalog on 2026-12-13; names unchanged on purpose (rename is a separate task).

create table public.line_oa_kit_trials (
  line_subject text not null,
  project_id uuid,
  revision integer,
  config jsonb,
  menu_id text,
  version uuid,
  active boolean default false not null,
  operation_id uuid,
  lease_until timestamp with time zone,
  next_apply_at timestamp with time zone,
  pending_project uuid,
  pending_revision integer,
  pending_config jsonb,
  updated_at timestamp with time zone default now() not null,
  menu_mode text default 'uri'::text not null,
  pending_mode text,
  constraint line_oa_kit_trials_pkey PRIMARY KEY (line_subject),
  constraint line_oa_kit_trials_line_subject_check CHECK ((line_subject ~ '^U[0-9a-f]{32}$'::text)),
  constraint line_oa_kit_trials_menu_mode_check CHECK ((menu_mode = ANY (ARRAY['uri'::text, 'chat-v1'::text]))),
  constraint line_oa_kit_trials_pending_mode_check CHECK ((pending_mode = ANY (ARRAY['uri'::text, 'chat-v1'::text])))
);
alter table public.line_oa_kit_trials enable row level security;
revoke all on table public.line_oa_kit_trials from anon, authenticated;

create table public.line_oa_kit_unlock_limits (
  line_subject text not null,
  window_start timestamp with time zone not null,
  attempts integer not null,
  constraint line_oa_kit_unlock_limits_pkey PRIMARY KEY (line_subject),
  constraint line_oa_kit_unlock_limits_attempts_check CHECK ((attempts > 0))
);
alter table public.line_oa_kit_unlock_limits enable row level security;
revoke all on table public.line_oa_kit_unlock_limits from anon, authenticated;

create table public.line_oa_kit_update_impacts (
  project_id uuid not null,
  version text not null,
  from_version text default ''::text not null,
  items jsonb default '[]'::jsonb not null,
  updated_at timestamp with time zone default now() not null,
  constraint line_oa_kit_update_impacts_pkey PRIMARY KEY (project_id, version),
  constraint line_oa_kit_update_impacts_version_check CHECK ((version ~ '^[0-9.]{8,20}$'::text))
);
alter table public.line_oa_kit_update_impacts enable row level security;
revoke all on table public.line_oa_kit_update_impacts from anon, authenticated;

create table public.line_oa_kit_update_reports (
  id uuid default gen_random_uuid() not null,
  project_hash text not null,
  version text not null,
  kind text not null,
  path text,
  choice text,
  changes integer,
  created_at timestamp with time zone default now() not null,
  constraint line_oa_kit_update_reports_pkey PRIMARY KEY (id),
  constraint line_oa_kit_update_reports_choice_check CHECK (((choice IS NULL) OR (choice = ANY (ARRAY['keep'::text, 'take'::text])))),
  constraint line_oa_kit_update_reports_kind_check CHECK ((kind = ANY (ARRAY['applied'::text, 'modified'::text, 'deleted'::text]))),
  constraint line_oa_kit_update_reports_path_check CHECK (((path IS NULL) OR ((length(path) <= 300) AND (path !~ '\.\.'::text)))),
  constraint line_oa_kit_update_reports_project_hash_check CHECK ((project_hash ~ '^[0-9a-f]{64}$'::text)),
  constraint line_oa_kit_update_reports_version_check CHECK ((version ~ '^[0-9.]{8,20}$'::text))
);
alter table public.line_oa_kit_update_reports enable row level security;
revoke all on table public.line_oa_kit_update_reports from anon, authenticated;


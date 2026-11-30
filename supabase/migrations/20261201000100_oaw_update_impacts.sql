-- 更新影響: what the current release touches in one member's setup, reported by that member's
-- own secretary (fixed rules, no AI). Piece types and orb names only; no content the owner wrote.
create table if not exists public.line_oa_kit_update_impacts (
  project_id uuid not null references public.line_oa_kit_designs(id) on delete cascade,
  version text not null check (version ~ '^[0-9.]{8,20}$'),
  from_version text not null default '',
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (project_id, version)
);
alter table public.line_oa_kit_update_impacts enable row level security;
revoke all on public.line_oa_kit_update_impacts from public, anon, authenticated;
grant select, insert, update on public.line_oa_kit_update_impacts to service_role;

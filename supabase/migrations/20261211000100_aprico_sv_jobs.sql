-- 語音轉短影音 (sv_): one row per voice message longer than a minute. The voice, the finished
-- video and its cover live in the private bucket line-oa-kit-sv under <line_user_id>/<id>/.
-- Only service_role touches either; the member page and the GitHub Actions worker go through
-- the studio function.
create table if not exists public.line_oa_kit_sv_jobs (
  id uuid primary key default gen_random_uuid(),
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  source text not null check (source in ('line', 'upload')),
  status text not null default 'transcribing'
    check (status in ('uploading', 'transcribing', 'review', 'queued', 'rendering', 'done', 'failed')),
  seconds numeric not null default 0 check (seconds >= 0 and seconds <= 900),
  audio_type text not null default 'audio/m4a' check (char_length(audio_type) <= 60),
  title text not null default '' check (char_length(title) <= 40),
  segs jsonb not null default '[]'::jsonb,
  style text check (style in ('neon', 'whiteboard', 'paper')),
  plan jsonb,
  month text check (month ~ '^\d{4}-\d{2}$'),
  video_ok boolean not null default false,
  error text not null default '' check (char_length(error) <= 200),
  tries int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rendered_at timestamptz
);
create index if not exists line_oa_kit_sv_jobs_user on public.line_oa_kit_sv_jobs (line_user_id, created_at desc);
create index if not exists line_oa_kit_sv_jobs_status on public.line_oa_kit_sv_jobs (status, updated_at);
alter table public.line_oa_kit_sv_jobs enable row level security;
revoke all on public.line_oa_kit_sv_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.line_oa_kit_sv_jobs to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('line-oa-kit-sv', 'line-oa-kit-sv', false, 52428800,
  array['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg', 'video/mp4', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

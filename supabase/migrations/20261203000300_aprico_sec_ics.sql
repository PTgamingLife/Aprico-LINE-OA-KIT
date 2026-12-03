-- 我的秘書 → 行事曆 → 同步到手機行事曆 (members): each friend's private calendar feed token.
-- The token is the only key to the feed (event titles and times only) and can be replaced.
alter table public.line_oa_kit_sec_users add column if not exists ics_token text
  check (ics_token is null or ics_token ~ '^[0-9a-f]{48}$');
create unique index if not exists line_oa_kit_sec_users_ics_token on public.line_oa_kit_sec_users (ics_token)
  where ics_token is not null;

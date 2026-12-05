-- 行程的細節: 地點, 備註, and where it came from (自己 / 群組 / 串接朋友). A long press on a
-- 行程 in 行事曆 edits it (aprico-sec-event.ts); the source is set by the app and never edited.
alter table public.line_oa_kit_sec_events add column if not exists location text not null default '';
alter table public.line_oa_kit_sec_events add column if not exists note text not null default '';
alter table public.line_oa_kit_sec_events add column if not exists source_kind text not null default 'self';
alter table public.line_oa_kit_sec_events add column if not exists source_name text not null default '';
alter table public.line_oa_kit_sec_events drop constraint if exists line_oa_kit_sec_events_detail_check;
alter table public.line_oa_kit_sec_events
  add constraint line_oa_kit_sec_events_detail_check check (
    length(location) <= 60 and length(note) <= 300 and length(source_name) <= 40
    and source_kind in ('self', 'group', 'friend'));
grant update (location, note) on public.line_oa_kit_sec_events to service_role;

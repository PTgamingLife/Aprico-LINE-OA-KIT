-- 行程的結束時間 (18:00–20:00), and 皮可 can change or delete a friend's own 行程 after they
-- confirm (aprico-sec-edit.ts): the service role may update day, time, end_time and title.
alter table public.line_oa_kit_sec_events add column if not exists end_time text not null default '';
alter table public.line_oa_kit_sec_events drop constraint if exists line_oa_kit_sec_events_end_time_check;
alter table public.line_oa_kit_sec_events
  add constraint line_oa_kit_sec_events_end_time_check check (end_time = '' or end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
grant update (day, time, end_time, title) on public.line_oa_kit_sec_events to service_role;

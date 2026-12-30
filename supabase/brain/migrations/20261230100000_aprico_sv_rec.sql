-- 看稿錄音（sv_）：會員先貼稿（script），錄好（recorded），勾選要做的才聽寫，之後走原本的 review → queued → done。
-- 只加欄位和狀態，不動既有資料；重跑也安全。
alter table public.line_oa_kit_sv_jobs add column if not exists sv_script text not null default '';
alter table public.line_oa_kit_sv_jobs add column if not exists sv_order int not null default 0;

alter table public.line_oa_kit_sv_jobs drop constraint if exists line_oa_kit_sv_jobs_sv_script_check;
alter table public.line_oa_kit_sv_jobs add constraint line_oa_kit_sv_jobs_sv_script_check check (char_length(sv_script) <= 600);

alter table public.line_oa_kit_sv_jobs drop constraint if exists line_oa_kit_sv_jobs_source_check;
alter table public.line_oa_kit_sv_jobs add constraint line_oa_kit_sv_jobs_source_check
  check (source = any (array['line', 'upload', 'record']));

alter table public.line_oa_kit_sv_jobs drop constraint if exists line_oa_kit_sv_jobs_status_check;
alter table public.line_oa_kit_sv_jobs add constraint line_oa_kit_sv_jobs_status_check
  check (status = any (array['script', 'recorded', 'uploading', 'transcribing', 'review', 'queued', 'rendering', 'done', 'failed']));

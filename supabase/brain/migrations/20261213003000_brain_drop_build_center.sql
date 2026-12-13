-- 建置中心（自建 OA、領航者版、試用、課程）已關閉，資料不搬到 Agents Brain design。
-- 刪掉 2026-12-13 照原樣建立、仍為空的建置中心表與只服務它們的函式。舊專案 heart-cards 的資料保留封存。
drop function if exists public.line_oa_kit_begin_build(uuid, text, integer, integer);
drop function if exists public.line_oa_kit_begin_deployment(uuid, text, jsonb);
drop function if exists public.line_oa_kit_begin_prefill(uuid, text, integer, boolean);
drop function if exists public.line_oa_kit_finish_build(uuid, jsonb, jsonb, text);
drop function if exists public.line_oa_kit_finish_prefill(uuid, text, uuid, jsonb, numeric);
drop function if exists public.line_oa_kit_build_credits(uuid, text);
drop function if exists public.line_oa_kit_confirm_chat_design(text, uuid, uuid, text, jsonb);
drop function if exists public.line_oa_kit_consume_unlock_attempt(text);
drop function if exists public.line_oa_kit_begin_trial(text, uuid, integer);
drop function if exists public.line_oa_kit_begin_trial_v2(text, uuid, integer, text);
drop function if exists public.line_oa_kit_finish_trial(text, uuid, text, uuid);
drop function if exists public.line_oa_kit_finish_trial_v2(text, uuid, text, uuid);
drop function if exists public.line_oa_kit_begin_payment(uuid, text, text);
drop function if exists public.line_oa_kit_settle_payment(uuid, text, text, text);
drop function if exists public.line_oa_kit_github_begin(uuid, text, text, text, text);
drop function if exists public.line_oa_kit_github_bind(uuid, text, uuid, bigint);
drop function if exists public.line_oa_kit_outward_mark(text, uuid);
drop function if exists line_oa_kit_internal.invoke_menu_setup();
drop function if exists line_oa_kit_internal.issue_navigator_code(uuid);

alter table if exists public.line_oa_kit_quota_usage drop constraint if exists line_oa_kit_quota_usage_project_id_fkey;
do $$
declare t text;
begin
  foreach t in array array['deployments','build_jobs','build_access','build_prefills','chat_design_sessions',
    'chat_review_sessions','github_connections','github_flows','connect_codes','onboarding_probes','runtime_keys',
    'owner_locks','unlock_limits','fit_uses','update_impacts','update_reports','navigator','navigator_codes',
    'link_queue','link_log','links','trials','trial_budget','learning_progress','menu_ticks','payments',
    'build_budget','designs'] loop
    execute format('drop table if exists public.%I', 'line_oa_kit_' || t);
  end loop;
end $$;

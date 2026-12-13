// 建置中心（自建 OA、領航者版、試用、課程）已關閉，本帳號只保留皮可即用版。
// 入口統一在這裡擋，程式碼先不刪；要重開在 Supabase secrets 設 APRICO_BUILD_CENTER_OPEN=true。
const env = (k: string): string | undefined =>
  (globalThis as any).Deno?.env?.get?.(k) ?? (globalThis as any).process?.env?.[k];
/** 建置中心是否開放（預設關閉）。 */
export const apricoBuildCenterOpen = () => env('APRICO_BUILD_CENTER_OPEN') === 'true';
export const APRICO_CLOSED_MESSAGE = '建置中心升級中，本帳號目前只提供皮可即用版。';

const APRICO_CLOSED_EXACT = new Set([
  'trial_info', 'trial_apply', 'trial_config', 'trial_exit',
  'payment_status', 'payment_create', 'payment_confirm', 'payment_reconcile',
  'learning_list', 'learning_complete', 'learning_quiz',
  'list', 'save', 'build_status', 'unlock_build', 'save_build_setup', 'prefill_build_setup', 'check_build',
  'generate_source', 'build_jobs', 'build_job',
  'deploy_github_check', 'deploy_target_check', 'deploy_prepare', 'deploy_start', 'deploy_status', 'deploy_acceptance',
  'runtime_key_rotate', 'runtime_key_revoke', 'outward_open', 'sub_plan_next',
]);

/** True when this LIFF action belongs to the closed build center (or buys the 領航者版). */
export function apricoClosedAction(b: { action?: unknown; product?: unknown }) {
  if (apricoBuildCenterOpen()) return false;
  const a = typeof b?.action === 'string' ? b.action : '';
  if (APRICO_CLOSED_EXACT.has(a) || a.startsWith('oaw_')) return true;
  return a === 'sub_create' && typeof b.product === 'string' && b.product.startsWith('navigator');
}

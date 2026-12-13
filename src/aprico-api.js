// Aprico 後端位置（Supabase 專案 Agents Brain design）。換專案只改這裡。
export const APRICO_PROJECT_REF = 'pcqdwmxlsvfsaofmzcrx';
export const APRICO_API_BASE = `https://${APRICO_PROJECT_REF}.supabase.co/functions/v1`;
export const APRICO_STUDIO_API = `${APRICO_API_BASE}/line-oa-kit-studio`;
export const APRICO_SECRET_PAGE = `https://supabase.com/dashboard/project/${APRICO_PROJECT_REF}/functions/secrets`;
export const APRICO_STORAGE_HOST = `${APRICO_PROJECT_REF}.supabase.co`;
// 建置中心（自建 OA、領航者版）目前關閉；要重開改成 true（後端另設 secret APRICO_BUILD_CENTER_OPEN=true）。
export const APRICO_BUILD_CENTER_OPEN = false;

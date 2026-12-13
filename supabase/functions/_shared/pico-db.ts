// 皮可使用者隔離：pico_* 個人表一律以 pico_app 角色、帶「這位使用者」的短效 JWT 存取，
// 資料庫 RLS 只放行 line_user_id = JWT 內的 line_user_id。就算程式漏了 .eq('line_user_id')，
// 也讀不到別人的資料。平台表 (line_oa_kit_*)、RPC、系統表 (pico_budget/pico_ticks) 仍走 service_role。
import { createClient } from 'npm:@supabase/supabase-js@2.116.0';

import { apricoDb, scopedDb, signPicoJwt } from './pico-jwt.ts';
export { apricoDb, isPicoUserTable, scopedDb, signPicoJwt } from './pico-jwt.ts';

/** createClient(...) for service_role, wrapped so pico_* resolve to the `pico` schema. */
export const apricoServiceClient = (url: string, key: string, opts?: any) => apricoDb(createClient(url, key, opts));

/** Scoped handle for a LINE-verified user. Fails closed if the secret is not set. */
export async function picoDbFor(service: any, lineUserId: string, env = (k: string) => Deno.env.get(k)) {
  const jwt = await signPicoJwt(env('PICO_JWT_SECRET') || '', lineUserId);
  const pico = createClient(env('SUPABASE_URL')!, env('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  return scopedDb(service, pico); // service may already be an apricoDb handle
}

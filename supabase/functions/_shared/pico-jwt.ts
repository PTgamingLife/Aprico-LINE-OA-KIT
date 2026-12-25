// 皮可隔離的純函式（無外部套件，可在 Node 測試）：簽 pico_app JWT、依表名分流。
const PICO_SYSTEM = new Set(['pico_budget', 'pico_ticks', 'pico_ai_usage', 'pico_chat_log', 'pico_chatlog_control']);
export const isPicoUserTable = (t: string) => t.startsWith('pico_') && !PICO_SYSTEM.has(t);
/** RPCs that act as the JWT's user (security definer, identity from pico.pico_caller()). */
export const PICO_USER_RPC = new Set([
  'pico_link_request', 'pico_link_accept', 'pico_link_remove', 'pico_invite_view', 'pico_invite_accept',
  'pico_share_send', 'pico_inbox_mark_told', 'pico_group_join', 'pico_group_leave', 'pico_group_digest_save',
]);

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = new TextEncoder();

/** HS256 JWT {role:'pico_app', line_user_id} valid for `ttl` seconds. */
export async function signPicoJwt(secret: string, lineUserId: string, now = Date.now(), ttl = 60) {
  if (!secret) throw Error('pico_jwt_secret_missing');
  if (!/^U[0-9a-f]{32}$/.test(lineUserId)) throw Error('pico_bad_user');
  const iat = Math.floor(now / 1000);
  const head = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64url(enc.encode(JSON.stringify({ role: 'pico_app', line_user_id: lineUserId, iat, exp: iat + ttl })));
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

/**
 * One database handle. pico_* tables and pico_* RPCs live in the `pico` schema; pico_* user tables
 * go through `pico` (the caller's pico_app client), system pico tables and everything else through
 * `service`; user RPCs (PICO_USER_RPC) through `pico`, other RPCs through `service`. Pass the same client twice for a server-only handle (see apricoDb).
 */
export function scopedDb(service: any, pico: any) {
  const raw = service?.raw ?? service;
  const picoRaw = pico?.raw ?? pico;
  return {
    raw,
    from: (table: string) =>
      table.startsWith('pico_')
        ? (isPicoUserTable(table) ? picoRaw : raw).schema('pico').from(table)
        : raw.from(table),
    rpc: (name: string, ...args: any[]) =>
      name.startsWith('pico_') ? (PICO_USER_RPC.has(name) ? picoRaw : raw).schema('pico').rpc(name, ...args) : raw.rpc(name, ...args),
    get storage() {
      return raw.storage;
    },
  };
}

/** Server handle (service_role) that still finds pico_* in the `pico` schema. */
export const apricoDb = (service: any) => scopedDb(service, service);

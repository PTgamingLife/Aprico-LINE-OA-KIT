// 皮可隔離的純函式（無外部套件，可在 Node 測試）：簽 pico_app JWT、依表名分流。
const PICO_SYSTEM = new Set(['pico_budget', 'pico_ticks']);
export const isPicoUserTable = (t: string) => t.startsWith('pico_') && !PICO_SYSTEM.has(t);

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

/** One database handle: pico_* user tables go through `pico`, everything else through `service`. */
export function scopedDb(service: any, pico: any) {
  return {
    from: (table: string) => (isPicoUserTable(table) ? pico : service).from(table),
    rpc: (...args: any[]) => service.rpc(...args),
    get storage() {
      return service.storage;
    },
  };
}

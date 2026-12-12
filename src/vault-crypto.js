// 常用個人資料 (保險箱): everything is encrypted on the phone with WebCrypto (no library from a
// CDN). A random 256-bit master key encrypts every item; it is wrapped twice — by the vault
// password and by the recovery code (PBKDF2-SHA256 600k → AES-256-GCM) — and only the wraps
// go to the server. The master key lives in memory while unlocked, never in storage.
const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
export const VAULT_ITER = 600000;
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

export const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** 8 groups of 4 characters (160 bits), e.g. K7QM-…; spaces, dashes and case do not matter. */
export function newRecoveryCode() {
  const r = rand(32);
  const s = Array.from(r, (b) => B32[b & 31]).join('');
  return s.match(/.{4}/g).join('-');
}
export const normCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function wrapKey(secret, salt, iter) {
  const base = await subtle().importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, bytes) {
  const iv = rand(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return { iv: b64(iv), ct: b64(ct) };
}
const open = async (key, box) => new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct)));
const itemKey = (raw) => subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function wrapWith(secret, raw, iter) {
  const salt = rand(16);
  const box = await seal(await wrapKey(secret, salt, iter), raw);
  return { salt: b64(salt), wrap: JSON.stringify(box) };
}

/** First setup: a new master key wrapped by the password and by the recovery code. */
export async function vaultSetup(password, code, iter = VAULT_ITER) {
  const raw = rand(32);
  const pw = await wrapWith(password, raw, iter);
  const rc = await wrapWith(normCode(code), raw, iter);
  return { keys: { kdf: 'pbkdf2-sha256', iterations: iter, salt_pw: pw.salt, wrap_pw: pw.wrap, salt_rc: rc.salt, wrap_rc: rc.wrap }, session: await session(raw) };
}

/** Unlock with the password (or, with by='code', the recovery code); a wrong one throws. */
export async function vaultUnlock(keys, secret, by = 'password') {
  const salt = unb64(by === 'code' ? keys.salt_rc : keys.salt_pw);
  const wrap = JSON.parse(by === 'code' ? keys.wrap_rc : keys.wrap_pw);
  const k = await wrapKey(by === 'code' ? normCode(secret) : secret, salt, keys.iterations);
  let raw;
  try {
    raw = await open(k, wrap);
  } catch {
    throw Error(by === 'code' ? '救援碼不對' : '密碼不對');
  }
  return session(raw);
}

/** An unlocked vault: items in and out, a new password, and lock (forget the key). */
async function session(raw) {
  let master = raw;
  let key = await itemKey(raw);
  return {
    async encryptItem(item) {
      const box = await seal(key, enc.encode(JSON.stringify(item)));
      return { enc: box.ct, iv: box.iv };
    },
    async decryptItem(row) {
      return JSON.parse(dec.decode(await open(key, { iv: row.iv, ct: row.enc })));
    },
    /** A new password only rewraps the master key; the items stay as they are. */
    async rewrap(password, iter) {
      const pw = await wrapWith(password, master, iter);
      return { salt_pw: pw.salt, wrap_pw: pw.wrap };
    },
    lock() {
      master.fill(0);
      master = new Uint8Array(0);
      key = null;
    },
  };
}

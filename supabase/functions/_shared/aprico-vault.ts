// 常用個人資料 (保險箱) for every Aprico friend. The phone encrypts (src/vault-crypto.js); this
// file only stores and returns ciphertext, scoped to the LINE-verified subject. There is no
// decryption here, and nothing here is ever sent to an AI.
type Respond = (data: unknown, status?: number) => Response;

export const VAULT_ACTIONS = ['vault_keys_get', 'vault_keys_set', 'vault_list', 'vault_put', 'vault_delete', 'vault_fail'];
export const VAULT_MAX_ITEMS = 300;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const b64ok = (v: unknown, max: number, min = 1) => typeof v === 'string' && v.length >= min && v.length <= max && B64.test(v);
/** A wrapped key: {"iv":…, "ct":…} with the 32-byte key plus the GCM tag inside. */
function wrapOk(v: unknown) {
  if (typeof v !== 'string' || v.length > 400) return false;
  try {
    const w = JSON.parse(v);
    return Object.keys(w).length === 2 && b64ok(w.iv, 24, 16) && b64ok(w.ct, 100, 40);
  } catch {
    return false;
  }
}
const KEY_COLS = 'kdf,iterations,salt_pw,wrap_pw,salt_rc,wrap_rc';

async function log(db: any, user: string, action: string, item: number | null = null) {
  await db.from('line_oa_kit_sec_vault_log').insert({ line_user_id: user, action, item_id: item });
}

export async function vaultAction(b: any, db: any, user: string, respond: Respond, now = Date.now()) {
  const at = new Date(now).toISOString();
  if (b.action === 'vault_keys_get') {
    const { data, error } = await db.from('line_oa_kit_sec_vault_keys').select(KEY_COLS).eq('line_user_id', user).maybeSingle();
    if (error) throw error;
    return respond({ keys: data ?? null });
  }
  if (b.action === 'vault_keys_set') {
    // First setup sends both wraps; a new password (repass) sends only salt_pw + wrap_pw.
    const k = b.keys ?? {};
    const repass = b.repass === true;
    if (!b64ok(k.salt_pw, 32, 20) || !wrapOk(k.wrap_pw)) return respond({ error: '保險箱資料格式不對' }, 400);
    const { data: have } = await db.from('line_oa_kit_sec_vault_keys').select('line_user_id').eq('line_user_id', user).maybeSingle();
    if (repass) {
      if (!have) return respond({ error: '還沒有設定保險箱' }, 409);
      const { error } = await db.from('line_oa_kit_sec_vault_keys').update({ salt_pw: k.salt_pw, wrap_pw: k.wrap_pw, updated_at: at }).eq('line_user_id', user);
      if (error) throw error;
      await log(db, user, 'repass');
      return respond({ ok: true });
    }
    // Setting up again would orphan every item: only allowed while the vault is empty and unset.
    if (have) return respond({ error: '保險箱已經設定過了' }, 409);
    if (!b64ok(k.salt_rc, 32, 20) || !wrapOk(k.wrap_rc) || k.kdf !== 'pbkdf2-sha256' || !Number.isInteger(k.iterations) || k.iterations < 100000 || k.iterations > 5000000)
      return respond({ error: '保險箱資料格式不對' }, 400);
    const { error } = await db.from('line_oa_kit_sec_vault_keys').insert({
      line_user_id: user, kdf: k.kdf, iterations: k.iterations, salt_pw: k.salt_pw, wrap_pw: k.wrap_pw, salt_rc: k.salt_rc, wrap_rc: k.wrap_rc,
    });
    if (error) throw error;
    await log(db, user, 'setup');
    return respond({ ok: true });
  }
  if (b.action === 'vault_list') {
    const { data, error } = await db.from('line_oa_kit_sec_vault').select('id,enc,iv,updated_at').eq('line_user_id', user).order('updated_at', { ascending: false }).limit(VAULT_MAX_ITEMS);
    if (error) throw error;
    return respond({ items: data ?? [] });
  }
  if (b.action === 'vault_put') {
    if (!b64ok(b.enc, 12000) || !b64ok(b.iv, 24, 16)) return respond({ error: '資料格式不對' }, 400);
    const { data: keys } = await db.from('line_oa_kit_sec_vault_keys').select('line_user_id').eq('line_user_id', user).maybeSingle();
    if (!keys) return respond({ error: '請先設定保險箱' }, 409);
    if (b.id !== undefined && b.id !== null) {
      if (!Number.isSafeInteger(b.id)) return respond({ error: '找不到這筆資料' }, 404);
      const { data, error } = await db.from('line_oa_kit_sec_vault').update({ enc: b.enc, iv: b.iv, updated_at: at }).eq('id', b.id).eq('line_user_id', user).select('id');
      if (error) throw error;
      if (!data?.length) return respond({ error: '找不到這筆資料' }, 404);
      await log(db, user, 'update', b.id);
      return respond({ id: b.id, updated_at: at });
    }
    const { count } = await db.from('line_oa_kit_sec_vault').select('id', { count: 'exact', head: true }).eq('line_user_id', user);
    if ((count ?? 0) >= VAULT_MAX_ITEMS) return respond({ error: `最多存 ${VAULT_MAX_ITEMS} 筆` }, 409);
    const { data, error } = await db.from('line_oa_kit_sec_vault').insert({ line_user_id: user, enc: b.enc, iv: b.iv }).select('id,updated_at').single();
    if (error) throw error;
    await log(db, user, 'create', data.id);
    return respond({ id: data.id, updated_at: data.updated_at });
  }
  if (b.action === 'vault_delete') {
    if (!Number.isSafeInteger(b.id)) return respond({ error: '找不到這筆資料' }, 404);
    const { data, error } = await db.from('line_oa_kit_sec_vault').delete().eq('id', b.id).eq('line_user_id', user).select('id');
    if (error) throw error;
    if (!data?.length) return respond({ error: '找不到這筆資料' }, 404);
    await log(db, user, 'delete', b.id);
    return respond({ ok: true });
  }
  if (b.action === 'vault_fail') {
    // The server cannot check a password; the page reports a wrong one so the owner can see it.
    await log(db, user, 'unlock_fail');
    return respond({ ok: true });
  }
  return respond({ error: '不支援的操作' }, 400);
}

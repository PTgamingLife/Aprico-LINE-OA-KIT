import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecoveryCode, normCode, vaultSetup, vaultUnlock } from '../src/vault-crypto.js';
import { vaultAction } from '../supabase/functions/_shared/aprico-vault.ts';

const A = 'U' + 'a'.repeat(32);
const B = 'U' + 'b'.repeat(32);
const ITER = 1000; // fast in tests; the page uses 600,000

// A fake database whose filters are applied for real.
function fakeDb() {
  const tables: Record<string, any[]> = { line_oa_kit_sec_vault_keys: [], line_oa_kit_sec_vault: [], line_oa_kit_sec_vault_log: [] };
  let seq = 0;
  const from = (t: string) => {
    const where: ((r: any) => boolean)[] = [];
    let op = 'select';
    let patch: any = null;
    let head = false;
    const rows = () => tables[t].filter((r) => where.every((w) => w(r)));
    const run = () => {
      if (op === 'update') rows().forEach((r) => Object.assign(r, patch));
      if (op === 'delete') {
        const gone = rows();
        tables[t] = tables[t].filter((r) => !gone.includes(r));
        return { data: gone, error: null };
      }
      const data = rows();
      return head ? { count: data.length, error: null } : { data, error: null };
    };
    const q: any = {
      select: (_c?: string, o?: any) => ((head = !!o?.head), q),
      eq: (k: string, v: unknown) => (where.push((r) => r[k] === v), q),
      order: () => q,
      limit: () => q,
      update: (p: any) => ((op = 'update'), (patch = p), q),
      delete: () => ((op = 'delete'), q),
      insert: (row: any) => {
        const r = { id: ++seq, updated_at: '2026-12-12T00:00:00Z', ...row };
        tables[t].push(r);
        const one: any = { select: () => one, single: async () => ({ data: r, error: null }), then: (f: any) => Promise.resolve({ error: null }).then(f) };
        return one;
      },
      maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
      single: async () => ({ data: run().data?.[0] ?? null, error: null }),
      then: (f: any, g: any) => Promise.resolve(run()).then(f, g),
    };
    return q;
  };
  return { tables, from };
}
const respond = (d: unknown, status = 200) => Response.json(d, { status });
const call = async (db: any, user: string, b: any) => {
  const r = await vaultAction(b, db, user, respond);
  return { status: r.status, body: await r.json() };
};

test('recovery code: 8 groups of 4, typed loosely still matches', () => {
  const c = newRecoveryCode();
  assert.match(c, /^([A-Z2-9]{4}-){7}[A-Z2-9]{4}$/);
  assert.equal(normCode(c.toLowerCase().replaceAll('-', ' ')), c.replaceAll('-', ''));
});

test('encrypt → decrypt; wrong password or code fails; new password keeps the items', async () => {
  const code = newRecoveryCode();
  const { keys, session } = await vaultSetup('pass-word-1', code, ITER);
  const item = { cat: 'card', name: '中信信用卡', body: '4311-2222-3333-4444 12/29 123', note: '主要用卡' };
  const row = await session.encryptItem(item);
  assert.deepEqual(await (await vaultUnlock(keys, 'pass-word-1')).decryptItem(row), item);
  assert.deepEqual(await (await vaultUnlock(keys, code.toLowerCase(), 'code')).decryptItem(row), item);
  await assert.rejects(vaultUnlock(keys, 'pass-word-2'), /密碼不對/);
  await assert.rejects(vaultUnlock(keys, newRecoveryCode(), 'code'), /救援碼不對/);
  const s2 = await vaultUnlock(keys, code, 'code');
  const k2 = { ...keys, ...(await s2.rewrap('new-pass-99', keys.iterations)) };
  assert.deepEqual(await (await vaultUnlock(k2, 'new-pass-99')).decryptItem(row), item);
  await assert.rejects(vaultUnlock(k2, 'pass-word-1'), /密碼不對/);
  session.lock();
  await assert.rejects(session.encryptItem(item));
});

test('the server only ever gets ciphertext; friends never see each other; setup cannot be redone', async () => {
  const db = fakeDb();
  const { keys, session } = await vaultSetup('pass-word-1', newRecoveryCode(), 100000);
  assert.equal((await call(db, A, { action: 'vault_put', ...(await session.encryptItem({ cat: 'other', name: 'x' })) })).status, 409); // not set up yet
  assert.equal((await call(db, A, { action: 'vault_keys_set', keys })).status, 200);
  assert.equal((await call(db, A, { action: 'vault_keys_set', keys })).status, 409);
  const secret = { cat: 'id', name: '身分證', body: 'A123456789', note: '戶籍地' };
  const box = await session.encryptItem(secret);
  const put = await call(db, A, { action: 'vault_put', ...box });
  assert.equal(put.status, 200);
  const stored = JSON.stringify(db.tables);
  for (const plain of ['身分證', 'A123456789', '戶籍地', 'pass-word-1']) assert.equal(stored.includes(plain), false, plain);
  // B sees nothing of A's and cannot change or delete it.
  assert.deepEqual((await call(db, B, { action: 'vault_list' })).body.items, []);
  assert.equal((await call(db, B, { action: 'vault_keys_get' })).body.keys, null);
  assert.equal((await call(db, B, { action: 'vault_delete', id: put.body.id })).status, 404);
  const mine = (await call(db, A, { action: 'vault_list' })).body.items;
  assert.equal(mine.length, 1);
  assert.deepEqual(await session.decryptItem(mine[0]), secret);
  // Bad input is refused; delete works for the owner; a wrong password is logged.
  assert.equal((await call(db, A, { action: 'vault_put', enc: '不是 base64', iv: box.iv })).status, 400);
  assert.equal((await call(db, A, { action: 'vault_keys_set', repass: true, keys: { salt_pw: 'x', wrap_pw: '{}' } })).status, 400);
  assert.equal((await call(db, A, { action: 'vault_delete', id: put.body.id })).status, 200);
  await call(db, A, { action: 'vault_fail' });
  assert.deepEqual(db.tables.line_oa_kit_sec_vault_log.map((r) => r.action), ['setup', 'create', 'delete', 'unlock_fail']);
});

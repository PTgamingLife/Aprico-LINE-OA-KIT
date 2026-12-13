import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { isPicoUserTable, scopedDb, signPicoJwt } from '../supabase/functions/_shared/pico-jwt.ts';

const U = 'U' + 'a'.repeat(32);
const dec = (p: string) => JSON.parse(Buffer.from(p, 'base64url').toString());

test('pico JWT: HS256, role pico_app, this user only, 60 s', async () => {
  const jwt = await signPicoJwt('s3cret', U, 1_800_000_000_000);
  const [h, b, sig] = jwt.split('.');
  assert.deepEqual(dec(h), { alg: 'HS256', typ: 'JWT' });
  assert.deepEqual(dec(b), { role: 'pico_app', line_user_id: U, iat: 1_800_000_000, exp: 1_800_000_060 });
  assert.equal(sig, createHmac('sha256', 's3cret').update(`${h}.${b}`).digest('base64url'));
});

test('pico JWT fails closed: no secret or a malformed user id', async () => {
  await assert.rejects(signPicoJwt('', U), /secret_missing/);
  await assert.rejects(signPicoJwt('x', 'Uabc'), /bad_user/);
  await assert.rejects(signPicoJwt('x', 'C' + 'a'.repeat(32)), /bad_user/);
});

test('scoped db: pico_* user tables use the isolated client, the rest the server client', () => {
  const calls: string[] = [];
  const mk = (who: string) => ({ from: (t: string) => calls.push(`${who}:${t}`), rpc: (n: string) => calls.push(`${who}:rpc:${n}`) });
  const db = scopedDb(mk('service'), mk('pico'));
  for (const t of ['pico_events', 'pico_vault', 'pico_budget', 'pico_ticks', 'line_oa_kit_subscriptions']) db.from(t);
  db.rpc('pico_take');
  assert.deepEqual(calls, ['pico:pico_events', 'pico:pico_vault', 'service:pico_budget', 'service:pico_ticks',
    'service:line_oa_kit_subscriptions', 'service:rpc:pico_take']);
  assert.equal(isPicoUserTable('pico_memories'), true);
  assert.equal(isPicoUserTable('line_oa_kit_designs'), false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { icBits, icChangedBits, icHex, icResultCard, ichingIsCommand, ichingIsPostback, SEC_IC_POSTBACK } from '../supabase/functions/_shared/aprico-iching.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import DATA from '../supabase/functions/_shared/aprico-iching-data.json' with { type: 'json' };

const U = 'U' + 'c'.repeat(32);
function fakeDb(tables: Record<string, any[]>) {
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: structuredClone(rows()[0] ?? null) }),
      upsert: async (v: any[]) => {
        for (const r of v) {
          const old = tables[table].find((x) => x.line_user_id === r.line_user_id && x.day === r.day);
          if (old) Object.assign(old, structuredClone(r));
          else tables[table].push(structuredClone(r));
        }
        return { error: null };
      },
      then: (ok: any) => ok({ data: rows(), error: null }),
    };
    return q;
  };
  return { from, rpc: async () => ({ data: null }) };
}
const NOW = Date.parse('2026-12-07T12:00:00Z'); // 20:00 Taipei
const msg = (text: string) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', text } });
const shake = { type: 'postback', replyToken: 'r', source: { type: 'user', userId: U }, postback: { data: SEC_IC_POSTBACK } };
function setup(paid: boolean) {
  const tables: Record<string, any[]> = { line_oa_kit_subscriptions: paid ? [{ line_subject: U, status: 'active', paid_until: '2027-12-31' }] : [] };
  const sent: any[] = [];
  let now = NOW;
  const deps: any = { authenticated: true, db: fakeDb(tables), aiKey: 'k', now: () => now, reply: async (_t: string, m: any[]) => void sent.push(...m) };
  return { tables, sent, deps, later: (ms: number) => (now += ms) };
}

test('卜卦 data and rules: 64 hexagrams, 本卦 / 變卦, only the exact word and button', () => {
  assert.equal((DATA as unknown[]).length, 64);
  assert.equal(new Set((DATA as { bits: string }[]).map((h) => h.bits)).size, 64);
  assert.ok(icHex('111111')?.name === '乾' && icHex('000000')?.name === '坤');
  assert.equal(icBits([7, 8, 9, 6, 7, 8]), '101010');
  assert.equal(icChangedBits([7, 8, 9, 6, 7, 8]), '100110');
  assert.equal(icChangedBits([7, 8, 7, 8, 7, 8]), '');
  assert.ok(ichingIsCommand(' 卜卦 ') && !ichingIsCommand('卜卦吧') && ichingIsPostback('sec_ic=yao') && !ichingIsPostback('ic=yao'));
  // Every one of the 4096 casts gives a result card under LINE's size limit.
  let max = 0;
  for (let n = 0; n < 4096; n++) {
    const lines = Array.from({ length: 6 }, (_, i) => [6, 7, 8, 9][(n >> (i * 2)) & 3]);
    const card: any = icResultCard({ sec_ic_lines: lines, sec_ic_coins: [] });
    assert.equal(card.type, 'flex');
    max = Math.max(max, JSON.stringify(card).length);
  }
  assert.ok(max < 30000);
});

test('卜卦 in the secretary: members only; 6 shakes make one hexagram a day, kept; not counted', async () => {
  const free = setup(false);
  assert.equal(await secretaryGateway(msg('卜卦'), free.deps), true);
  assert.match(JSON.stringify(free.sent), /會員功能/);
  assert.equal(await secretaryGateway(shake, free.deps), true);
  assert.equal(free.tables.line_oa_kit_sec_iching?.length ?? 0, 0);

  const m = setup(true);
  await secretaryGateway(msg('卜卦'), m.deps);
  assert.match(m.sent[0].altText, /心裡默想/);
  for (let i = 0; i < 6; i++) await secretaryGateway(shake, m.deps);
  const row = m.tables.line_oa_kit_sec_iching[0];
  assert.equal(row.day, '2026-12-07');
  assert.equal(row.record.sec_ic_lines.length, 6);
  const result = m.sent.at(-1);
  assert.match(result.altText, /^今日一卦:/);
  // Shaking again or asking again: still today's hexagram.
  m.sent.length = 0;
  await secretaryGateway(shake, m.deps);
  await secretaryGateway(msg('卜卦'), m.deps);
  assert.deepEqual(m.sent.map((x: any) => x.altText), [result.altText, result.altText]);
  assert.equal(m.tables.line_oa_kit_sec_iching[0].record.sec_ic_lines.length, 6);
  // The next day starts again.
  m.later(86400000);
  m.sent.length = 0;
  await secretaryGateway(msg('卜卦'), m.deps);
  assert.match(m.sent[0].altText, /心裡默想/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { icBits, icChangedBits, icHex, icResultCard, ichingIsCommand, ichingIsPostback, SEC_IC_POSTBACK } from '../supabase/functions/_shared/aprico-iching.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { icAction } from '../supabase/functions/_shared/aprico-iching-liff.ts';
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
  assert.ok(['卜卦', ' 卜卦 ', '我想卜卦', '幫我卜卦！', '卜一卦', '想占卜', '我要算一卦', '今日一卦', '卜卦吧'].every(ichingIsCommand));
  assert.ok(!['明天去廟裡卜卦', '卜卦好準', '昨天卜卦說要等'].some(ichingIsCommand));
  assert.ok(ichingIsPostback('sec_ic=yao') && !ichingIsPostback('ic=yao'));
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
  assert.equal(free.tables.pico_iching?.length ?? 0, 0);

  const m = setup(true);
  await secretaryGateway(msg('卜卦'), m.deps);
  assert.match(m.sent[0].altText, /寫下想問的事/);
  assert.match(m.sent[0].contents.footer.contents[0].action.uri, /\/iching\/index\.html$/);
  for (let i = 0; i < 6; i++) await secretaryGateway(shake, m.deps);
  const row = m.tables.pico_iching[0];
  assert.equal(row.day, '2026-12-07');
  assert.equal(row.record.sec_ic_lines.length, 6);
  const result = m.sent.at(-1);
  assert.match(result.altText, /^今日一卦:/);
  // Shaking again or asking again: still today's hexagram.
  m.sent.length = 0;
  await secretaryGateway(shake, m.deps);
  await secretaryGateway(msg('卜卦'), m.deps);
  assert.deepEqual(m.sent.map((x: any) => x.altText), [result.altText, result.altText]);
  assert.equal(m.sent[1].contents.footer.contents[0].action.label, '看解讀');
  assert.equal(m.tables.pico_iching[0].record.sec_ic_lines.length, 6);
  // The next day starts again.
  m.later(86400000);
  m.sent.length = 0;
  await secretaryGateway(msg('卜卦'), m.deps);
  assert.match(m.sent[0].altText, /寫下想問的事/);
});

test('卜卦頁: members only; the question is kept with the first line; six lines → the 卦 and 皮可\'s reading; a failed reading can be asked again', async () => {
  const respond = (data: unknown, status = 200) => ({ data, status }) as any;
  const free = setup(false);
  assert.equal((await icAction({ action: 'ic_home' }, free.deps.db, U, respond, 'k', NOW)).status, 403);
  const m = setup(true);
  const asked: any[] = [];
  let up = false;
  const ai = (async (_u: string, init: any) => {
    asked.push(JSON.parse(init.body));
    if (!up) return new Response('busy', { status: 529 });
    return new Response(JSON.stringify({ content: [{ type: 'text', text: '本卦說你現在要先站穩。' }], usage: {} }), { status: 200 });
  }) as any;
  const act = (b: any) => icAction(b, m.deps.db, U, respond, 'k', NOW, ai, () => 0.9); // all heads → 老陽
  assert.deepEqual((await act({ action: 'ic_home' })).data.lines, []);
  let r = await act({ action: 'ic_shake', question: '  要不要換工作？ ' });
  assert.equal(r.data.question, '要不要換工作？');
  r = await act({ action: 'ic_shake', question: '改問別的' });
  assert.equal(r.data.question, '要不要換工作？');
  for (let i = 0; i < 4; i++) r = await act({ action: 'ic_shake' });
  assert.equal(r.data.done, true);
  assert.equal(r.data.result.main.full, '乾為天');
  assert.equal(r.data.result.changed.full, '坤為地');
  assert.match(r.data.result.moving[0].text, /用九/); // all six moving
  assert.equal(r.data.reading, ''); // the AI was busy
  assert.match(JSON.stringify(asked.at(-1)), /要不要換工作/);
  up = true;
  r = await act({ action: 'ic_read' });
  assert.match(r.data.reading, /站穩/);
  // One a day: shaking again changes nothing.
  r = await act({ action: 'ic_shake' });
  assert.equal(r.data.lines.length, 6);
  assert.equal(m.tables.pico_iching[0].record.sec_ic_reading, '本卦說你現在要先站穩。');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { applyStash, MAX_STASH, STASH_PREFIX, stashCard, stashKinds } from '../supabase/functions/_shared/aprico-sec-stash.ts';

const U = 'U' + 'c'.repeat(32);
const NOW = Date.parse('2026-12-21T04:40:00Z');

function fakeDb(rows: any[]) {
  const calls: any[] = [];
  const db = {
    rpc: async (name: string) => (calls.push(['rpc', name]), { data: null }),
    from: (table: string) => {
      const f: any = { table, eq: {}, in: {} };
      const q: any = {
        select: () => q,
        update: (patch: any) => ((f.patch = patch), q),
        eq: (k: string, v: any) => ((f.eq[k] = v), q),
        in: (k: string, v: any) => ((f.in[k] = v), q),
        order: () => q,
        limit: async () => ({ data: match() }),
        maybeSingle: async () => ({ data: null }),
        then: (ok: any, no: any) => {
          const hit = match();
          if (f.patch) for (const r of hit) Object.assign(r, f.patch);
          calls.push([table, f]);
          return Promise.resolve({ data: hit.map((r) => ({ id: r.id })), error: null }).then(ok, no);
        },
      };
      const match = () =>
        rows.filter(
          (r) =>
            Object.entries(f.eq).every(([k, v]) => r[k] === v) &&
            Object.entries(f.in).every(([k, v]) => (v as any[]).includes(r[k])),
        );
      return q;
    },
  };
  return { db, calls };
}
const mine = () => [
  { id: 206, line_user_id: U, kind: 'todo', title: '確認生涯規劃人數', archived: false },
  { id: 207, line_user_id: U, kind: 'todo', title: '上架影片、廣告', archived: false },
  { id: 376, line_user_id: U, kind: 'memo', title: '今天關心3人', archived: false },
  { id: 900, line_user_id: 'U' + 'd'.repeat(32), kind: 'todo', title: '別人的', archived: false },
];
const ids = (card: any) => JSON.parse(card.contents.footer.contents[0].action.data.slice(STASH_PREFIX.length)).i;

test('which words ask to put 待辦 or 備忘 in 庫存', () => {
  assert.deepEqual(stashKinds('任務待辦都可以庫存起來了'), ['todo']);
  assert.deepEqual(stashKinds('把待辦收進庫存'), ['todo']);
  assert.deepEqual(stashKinds('待辦和備忘都放庫存'), ['todo', 'memo']);
  assert.deepEqual(stashKinds('備忘收庫存'), ['memo']);
  for (const t of ['庫存還有幾箱', '把待辦從庫存拿回來', '待辦可以放庫存嗎？', '明天記得盤點庫存', '記得繳停車費']) assert.equal(stashKinds(t), null, t);
});

test('the card lists only the friend’s own open to-dos; nothing moves until it is tapped', async () => {
  const rows = mine();
  const { db } = fakeDb(rows);
  const card: any = await stashCard(db, U, ['todo'], NOW);
  assert.match(card.altText, /2 筆待辦/);
  assert.deepEqual(ids(card), [206, 207]);
  assert.ok(rows.every((r) => r.archived === false));
});

test('「全部收進庫存」 archives exactly those, only the friend’s own; 「不要」 changes nothing', async () => {
  const rows = mine();
  const { db } = fakeDb(rows);
  const card: any = await stashCard(db, U, ['todo', 'memo'], NOW);
  const data = card.contents.footer.contents[0].action.data;
  assert.equal(await applyStash(db, U, STASH_PREFIX + 'cancel', NOW), '好，沒有移動。');
  assert.ok(rows.every((r) => !r.archived));
  // 別人拿到同一張卡的資料也動不了本人的
  assert.match(await applyStash(db, 'U' + 'd'.repeat(32), data, NOW), /已經收進庫存/);
  assert.match(await applyStash(db, U, data, NOW), /已把 3 筆收進庫存/);
  assert.deepEqual(rows.map((r) => r.archived), [true, true, true, false]);
});

test('an old or broken card does nothing', async () => {
  const rows = mine();
  const { db } = fakeDb(rows);
  const data = (await stashCard(db, U, ['todo'], NOW) as any).contents.footer.contents[0].action.data;
  assert.match(await applyStash(db, U, data, NOW + 31 * 60000), /過期/);
  assert.match(await applyStash(db, U, STASH_PREFIX + '{bad', NOW), /看不懂/);
  assert.ok(rows.every((r) => !r.archived));
});

test('nothing open: says so; long lists stop at the limit', async () => {
  const { db } = fakeDb([]);
  assert.match((await stashCard(db, U, ['todo'], NOW) as any).text, /沒有要收進庫存的待辦/);
  const many = Array.from({ length: MAX_STASH + 5 }, (_, i) => ({ id: i + 1, line_user_id: U, kind: 'todo', title: 't' + i, archived: false }));
  const card: any = await stashCard(fakeDb(many).db, U, ['todo'], NOW);
  assert.equal(ids(card).length, MAX_STASH);
  assert.ok(card.contents.footer.contents[0].action.data.length <= 300); // LINE postback data limit
});

test('in the 1:1 chat the words get the card, free (no allowance, no AI); with 「皮可」 too', async () => {
  for (const said of ['任務待辦都可以庫存起來了', '皮可 把待辦收進庫存']) {
    const { db, calls } = fakeDb(mine());
    const sent: any[] = [];
    const ok = await secretaryGateway(
      { type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', text: said } },
      { authenticated: true, db, aiKey: 'k', now: () => NOW, fetcher: (async () => { throw new Error('no AI'); }) as any, reply: async (_t: string, m: any[]) => void sent.push(...m) },
    );
    assert.equal(ok, true);
    assert.match(sent[0].altText, /收進庫存/, said);
    assert.ok(!calls.some((c) => c[0] === 'rpc' && c[1] === 'pico_take'), said);
  }
});

test('the button press goes to applyStash through the gateway', async () => {
  const rows = mine();
  const { db } = fakeDb(rows);
  const data = (await stashCard(db, U, ['todo'], NOW) as any).contents.footer.contents[0].action.data;
  const sent: any[] = [];
  await secretaryGateway(
    { type: 'postback', replyToken: 'r', source: { type: 'user', userId: U }, postback: { data } },
    { authenticated: true, db, aiKey: 'k', now: () => NOW, reply: async (_t: string, m: any[]) => void sent.push(...m) },
  );
  assert.match(sent[0].text, /已把 2 筆收進庫存/);
});

test('「取消所有待辦與任務」 is the 收進庫存 card too (nothing is deleted); a reminder not to forget is not', () => {
  assert.deepEqual(stashKinds('取消所有待辦與任務'), ['todo']);
  assert.deepEqual(stashKinds('取消所有的待辦與任務'), ['todo']);
  assert.deepEqual(stashKinds('刪除全部備忘'), ['memo']);
  assert.deepEqual(stashKinds('取消所有待辦與任務（所有的）'), ['todo']);
  for (const t of ['不要忘記所有待辦', '取消週三的會議', '取消挑戰', '所有待辦都要取消嗎？']) assert.equal(stashKinds(t), null, t);
});

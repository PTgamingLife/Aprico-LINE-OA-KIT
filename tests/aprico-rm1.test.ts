import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rm1Clean, rm1DueMessage, rm1Later, rm1Like, rm1Promise, rm1Slot, rm1Tap } from '../supabase/functions/_shared/aprico-rm1-model.ts';
import { rm1Apply } from '../supabase/functions/_shared/aprico-rm1.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { secTick } from '../supabase/functions/_shared/aprico-sec-tick.ts';
import { cleanNote } from '../supabase/functions/_shared/aprico-sec-note.ts';

const T = 'U' + 'a'.repeat(32); // 試用中
const M = 'U' + 'b'.repeat(32); // 會員
const F = 'U' + 'f'.repeat(32); // 試用已結束
const NOW = Date.parse('2026-12-24T09:05:00+08:00');

/** 假資料庫：表是陣列，篩選真的會套用。 */
function fakeDb(tables: Record<string, any[]>, rpc: (n: string, a: any) => any = () => null) {
  let nextId = 100;
  const calls: any[] = [];
  const from = (table: string) => {
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select', patch: any = null;
    const run = () => {
      const hit = (tables[table] ??= []).filter((r) => where.every((w) => w(r)));
      if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
      if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
      return { data: hit.map((r) => ({ ...r })), count: hit.length, error: null };
    };
    const q: any = {
      select: () => q, order: () => q, limit: () => q, not: () => q,
      delete: () => ((mode = 'delete'), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      insert: (v: any) => {
        const added = [v].flat().map((r: any) => ({ archived: false, id: nextId++, created_at: new Date(NOW).toISOString(), ...r }));
        (tables[table] ??= []).push(...added);
        const res = { data: added, error: null };
        return { select: () => ({ single: async () => ({ data: added[0], error: null }), then: (ok: any) => ok(res) }), then: (ok: any) => ok(res) };
      },
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] != null && r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      gt: () => q,
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
      then: (ok: any) => ok(run()),
    };
    return q;
  };
  return { from, calls, rpc: async (n: string, a: any) => (calls.push([n, a]), { data: rpc(n, a) }) };
}
const ai = (...payloads: unknown[]) => {
  const seen: any[] = [];
  const f: any = async (_u: any, init: any) => {
    seen.push(JSON.parse(init.body));
    const p = payloads.length > 1 ? payloads.shift() : payloads[0];
    return new Response(JSON.stringify({ model: 'claude-haiku-5-5', id: 'm', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify(p) }] }));
  };
  f.seen = seen;
  return f;
};
const item = (over: object = {}) => ({ repeat: 'once', date: '2026-12-25', time: '09:00', text: '回電王經理', ...over });
const msg = (text: string, userId = T) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId }, message: { type: 'text', text } });
function world(take: any = { allowed: true, kind: 'trial', left: 90, used: 5 }, userId = T, user: any = {}) {
  const tables: Record<string, any[]> = { pico_users: [{ line_user_id: userId, settings: {}, trial_until: '2026-12-27T01:00:00Z', ...user }], pico_events: [], pico_messages: [] };
  const takes = [take].flat();
  const db = fakeDb(tables, (n) => (n === 'pico_take' ? (takes.length > 1 ? takes.shift() : takes[0]) : null));
  const sent: any[] = [];
  const deps = (fetcher: any) => ({ authenticated: true, db, aiKey: 'k', route: true, fetcher, now: () => NOW, reply: async (_t: string, m: any[]) => void sent.push(...m), push: async () => {} });
  return { tables, db, sent, deps };
}

test('rm1Like: a message with 提醒 and a time; not a change, a cancel or a question without a time', () => {
  for (const t of ['明天早上9點提醒我回電王經理', '今天下午3點提醒我繳停車費', '每天晚上10點提醒我記帳', '30分鐘後叫我關火', '12/25 提醒我買蛋糕', '明天9點提醒我取消訂閱', '週五下午通知我去接小孩'])
    assert.equal(rm1Like(t), true, t);
  for (const t of ['取消明天9點的提醒', '把明天9點的提醒改到10點', '時間到了你會提醒我嗎', '提醒我繳費', '明天下午三點開會', '不要再每天早上8點提醒我喝水', '每天提醒我打卡挑戰'])
    assert.equal(rm1Like(t), false, t);
});

test('rm1Slot: rounds down to the half hour that is really sent; a passed slot becomes the next one; the past is refused', () => {
  assert.deepEqual(rm1Slot('2026-12-25', '09:00', NOW), { day: '2026-12-25', time: '09:00' });
  assert.deepEqual(rm1Slot('2026-12-25', '09:10', NOW), { day: '2026-12-25', time: '09:00' });
  assert.deepEqual(rm1Slot('2026-12-24', '09:15', NOW), { day: '2026-12-24', time: '09:30' }); // 09:00 那一格已經過了
  assert.equal(rm1Slot('2026-12-24', '09:00', NOW), null);
  assert.deepEqual(rm1Slot('2026-12-24', '23:59', Date.parse('2026-12-24T23:40:00+08:00')), { day: '2026-12-25', time: '00:00' });
  assert.deepEqual(rm1Later(NOW), { day: '2026-12-24', time: '09:30' });
  assert.deepEqual(rm1Later(Date.parse('2026-12-24T23:50:00+08:00')), { day: '2026-12-25', time: '00:30' });
});

test('rm1Clean and rm1Tap: only valid items and buttons', () => {
  assert.equal(rm1Clean({ items: [item(), item({ text: '' }), item({ date: 'x', time: '25:00' }), item({ repeat: 'daily', date: '' })] }).length, 2);
  assert.deepEqual(rm1Clean(null), []);
  assert.deepEqual(rm1Tap('rm1=done:1,2'), { act: 'done', ids: [1, 2] });
  for (const d of ['rm1=drop:1', 'rm1=done:', 'rm1=done:1;2', 'rm1=done:a']) assert.equal(rm1Tap(d), null, d);
});

test('the promise on the card is true for each kind of friend', () => {
  const trial = Date.parse('2026-12-27T09:00:00+08:00');
  assert.match(rm1Promise({ kind: 'trial', trialUntil: trial, on: true }, trial - 1, false).text, /到時間我會傳 LINE 給你/);
  assert.match(rm1Promise({ kind: 'trial', trialUntil: trial, on: true }, trial + 1, false).text, /試用到 12\/27（日）09:00，這之後的提醒要成為會員才會傳/);
  assert.match(rm1Promise({ kind: 'trial', trialUntil: trial, on: true }, 0, true).text, /試用結束後，成為會員就會繼續/);
  assert.match(rm1Promise({ kind: 'free', trialUntil: 0, on: true }, 0, false).text, /免費期間不會傳提醒/);
  assert.match(rm1Promise({ kind: 'member', trialUntil: 0, on: false }, 0, false).text, /推播目前是關的/);
});

test('「明天早上9點提醒我回電王經理」 is set at once: a one-time reminder, its real time and a cancel button', async () => {
  const w = world();
  const f = ai({ items: [item()], event: false });
  await secretaryGateway(msg('明天早上9點提醒我回電王經理'), w.deps(f));
  assert.equal(f.seen.length, 1); // one cheap call
  const [e] = w.tables.pico_events;
  assert.deepEqual([e.kind, e.day, e.time, e.title, e.line_user_id], ['rm1_once', '2026-12-25', '09:00', '回電王經理', T]);
  assert.equal(w.tables.pico_messages.length, 0); // not kept again for 整理
  assert.deepEqual(w.db.calls.filter((c) => c[0] === 'pico_take').map((c) => c[1].p_commit), [false, true]);
  const card = JSON.stringify(w.sent);
  assert.match(card, /⏰ 好，明天 09:00 叫你/);
  assert.match(card, /12\/25（五）09:00　回電王經理/);
  assert.match(card, new RegExp(`rm1=off:${e.id}`));
  // Said twice: still one reminder.
  await secretaryGateway(msg('明天早上9點提醒我回電王經理'), w.deps(f));
  assert.equal(w.tables.pico_events.length, 1);
});

test('09:10 is told as 09:00; a daily one is a 定時提醒; a weekly one says it is only the next time', async () => {
  const a = world();
  await secretaryGateway(msg('明天早上9點10分提醒我回電'), a.deps(ai({ items: [item({ time: '09:10' })], event: false })));
  assert.equal(a.tables.pico_events[0].time, '09:00');
  assert.match(JSON.stringify(a.sent), /09:10 的會在 09:00 傳/);
  const b = world();
  await secretaryGateway(msg('每天晚上10點提醒我記帳'), b.deps(ai({ items: [item({ repeat: 'daily', date: '', time: '22:00', text: '記帳' })], event: false })));
  assert.deepEqual([b.tables.pico_events[0].kind, b.tables.pico_events[0].time], ['remind', '22:00']);
  assert.match(JSON.stringify(b.sent), /好，每天 22:00 叫你/);
  const c = world();
  await secretaryGateway(msg('每週五早上9點提醒我倒垃圾'), c.deps(ai({ items: [item({ repeat: 'other' })], event: false })));
  assert.match(JSON.stringify(c.sent), /每週、每月重複的提醒還不支援/);
});

test('no time, or a time already past: asks back, sets nothing, counts nothing; the short answer joins the first', async () => {
  const w = world();
  await secretaryGateway(msg('明天提醒我繳停車費'), w.deps(ai({ items: [item({ time: '', text: '繳停車費' })], event: false })));
  assert.match(w.sent[0].text, /明天幾點提醒你「繳停車費」呢/);
  assert.equal(w.tables.pico_events.length, 0);
  assert.ok(!w.db.calls.some((c) => c[0] === 'pico_take' && c[1].p_commit));
  const f = ai({ items: [item({ text: '繳停車費' })], event: false });
  await secretaryGateway(msg('早上9點'), w.deps(f));
  assert.match(JSON.stringify(f.seen[0]), /明天提醒我繳停車費（早上9點）/);
  assert.equal(w.tables.pico_events[0].title, '繳停車費');
  const p = world();
  await secretaryGateway(msg('今天早上8點提醒我開會'), p.deps(ai({ items: [item({ date: '2026-12-24', time: '08:00', text: '開會' })], event: false })));
  assert.match(p.sent[0].text, /08:00 已經過了/);
});

test('not a reminder after all: handled the usual way; an appointment in the same sentence is kept for 整理', async () => {
  const w = world();
  await secretaryGateway(msg('明天9點主管叫我開會'), w.deps(ai({ items: [], event: false }, { kind: 'record', command: 'none', needs: [], wish: '', time: '' })));
  assert.equal(w.tables.pico_events.length, 0);
  assert.equal(w.tables.pico_messages.length, 1);
  const e = world();
  await secretaryGateway(msg('明天三點看牙醫，兩點提醒我'), e.deps(ai({ items: [item({ time: '14:00', text: '看牙醫' })], event: true })));
  assert.equal(e.tables.pico_events[0].time, '14:00');
  assert.equal(e.tables.pico_messages.length, 1);
  assert.match(JSON.stringify(e.sent), /行程，我會在整理時間記進/);
});

test('after the trial: kept, and told plainly that nothing is sent until they join', async () => {
  const w = world({ allowed: true, kind: 'free', left: 80, used: 9 }, F, { trial_until: '2026-12-20T00:00:00Z' });
  await secretaryGateway(msg('明天早上9點提醒我回電王經理', F), w.deps(ai({ items: [item()], event: false })));
  assert.match(JSON.stringify(w.sent), /免費期間不會傳提醒/);
  assert.match(JSON.stringify(w.sent), /member\.html/);
  // An older friend whose trial starts with this very message is told it will come.
  const o = world([{ allowed: true, kind: 'free', left: 100, used: 5 }, { allowed: true, kind: 'trial', left: 99, used: 5 }]);
  await secretaryGateway(msg('明天早上9點提醒我回電王經理'), o.deps(ai({ items: [item()], event: false })));
  assert.match(JSON.stringify(o.sent), /到時間我會傳 LINE 給你/);
});

test('a new friend: the trial starts on follow, and the tour still walks on while on trial', async () => {
  const w = world({ allowed: true, kind: 'trial', left: 99, used: 0 });
  await secretaryGateway({ type: 'follow', replyToken: 'r', source: { type: 'user', userId: T } }, w.deps(ai({})));
  assert.deepEqual(w.db.calls[0], ['tg_trial_start', { p_user: T }]);
  const s = world([{ allowed: true, kind: 'trial', left: 99, used: 3 }, { allowed: true, kind: 'trial', left: 98, used: 4 }]);
  await secretaryGateway(msg('每天早上八點提醒我喝水'), s.deps(ai({ items: [item({ repeat: 'daily', date: '', time: '08:00', text: '喝水' })], event: false })));
  assert.match(JSON.stringify(s.sent), /下一步（5\/5）/);
});

test('buttons: done, 30 minutes later and cancel touch only the friend’s own reminder', async () => {
  const row = (id: number, u: string, over: object = {}) => ({ id, line_user_id: u, kind: 'rm1_once', day: '2026-12-24', time: '09:00', title: `事${id}`, archived: true, ...over });
  const tables: Record<string, any[]> = { pico_events: [row(1, T), row(2, M), row(3, T, { archived: false }), { ...row(4, T), kind: 'todo' }] };
  const db = fakeDb(tables);
  assert.match(await rm1Apply(db, T, 'rm1=done:1,2,4', NOW), /「事1」做完了/);
  assert.equal(tables.pico_events[1].note, undefined);
  assert.equal(tables.pico_events[3].note, undefined);
  assert.match(await rm1Apply(db, T, 'rm1=later:1', NOW), /09:30 再提醒你一次：事1/);
  assert.deepEqual([tables.pico_events[0].archived, tables.pico_events[0].time], [false, '09:30']);
  assert.match(await rm1Apply(db, T, 'rm1=off:2,3', NOW), /已取消提醒：事3/);
  assert.deepEqual(tables.pico_events.map((e) => e.id), [1, 2, 4]);
  assert.match(await rm1Apply(db, T, 'rm1=later:2', NOW), /已經不在了/);
});

async function tick(tables: Record<string, any[]>, taipei: string, push?: (to: string, m: any[]) => Promise<any>) {
  const t = createHash('sha256').update(taipei).digest('hex');
  tables.pico_ticks = [{ token_hash: createHash('sha256').update(t).digest('hex') }];
  const pushed: [string, any[]][] = [];
  await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': t } }), fakeDb(tables), 'k', push ?? (async (to, m) => void pushed.push([to, m])), Date.parse(taipei + '+08:00') + 2000);
  return pushed;
}
const later = '2026-12-27T01:00:00.000Z';
const clockWorld = () => ({
  line_oa_kit_subscriptions: [{ line_subject: M, status: 'active', paid_until: '2027-01-01' }],
  pico_users: [{ line_user_id: T, settings: {}, trial_until: later }, { line_user_id: M, settings: {}, trial_until: null }, { line_user_id: F, settings: {}, trial_until: '2026-12-20T00:00:00.000Z' }],
  pico_messages: [], ob_queue: [],
  pico_events: [T, M, F].flatMap((u, i) => [
    { id: i * 10 + 1, line_user_id: u, kind: 'rm1_once', day: '2026-12-24', time: '09:00', title: '回電王經理', archived: false, created_at: '2026-12-23T03:00:00Z' },
    { id: i * 10 + 2, line_user_id: u, kind: 'remind', day: '2026-12-01', time: '09:00', title: '喝水', archived: false },
  ]),
} as Record<string, any[]>);

test('sec-tick: trial and members get 單次提醒, 定時提醒 and 早安; after the trial nothing; each once', async () => {
  const w = clockWorld();
  const morning = await tick(w, '2026-12-24T07:00:00');
  assert.deepEqual(morning.map((p) => p[0]).sort(), [T, M].sort());
  assert.match(morning[0][1][0].text, /早安，今天的安排：\n09:00 回電王經理/);
  const at9 = await tick(w, '2026-12-24T09:00:00');
  const toT = at9.filter((p) => p[0] === T).map((p) => p[1][0]);
  assert.equal(toT.length, 2);
  const once = toT.find((m) => m.quickReply);
  assert.equal(once.text, '⏰ 提醒你：回電王經理\n（你昨天交代的）');
  assert.deepEqual(once.quickReply.items.map((i: any) => [i.action.label, i.action.data]), [['做完了', 'rm1=done:1'], ['30 分鐘後再提醒', 'rm1=later:1']]);
  assert.equal(at9.filter((p) => p[0] === F).length, 0);
  assert.equal((await tick(w, '2026-12-24T09:30:00')).length, 0); // not again
});

test('sec-tick: no data, no 早安; a failed push is tried again at the next slot; more than 2 hours late is dropped', async () => {
  const quiet = clockWorld();
  quiet.pico_events = [];
  assert.equal((await tick(quiet, '2026-12-24T07:00:00')).length, 0);
  const w = clockWorld();
  w.pico_events = w.pico_events.filter((e) => e.id === 1);
  await tick(w, '2026-12-24T09:00:00', async () => new Response('{}', { status: 500 }));
  assert.equal(w.pico_events[0].archived, false);
  assert.equal((await tick(w, '2026-12-24T09:30:00')).length, 1);
  const old = clockWorld();
  old.pico_events = old.pico_events.filter((e) => e.id === 1);
  assert.equal((await tick(old, '2026-12-24T11:00:00')).length, 0);
});

test('several at the same time are one push; the 待辦備忘 page saves the slot that is really sent', () => {
  const m = rm1DueMessage([{ id: 1, title: 'A' }, { id: 2, title: 'B' }], '2026-12-24');
  assert.equal(m.text, '⏰ 提醒你：\n・A\n・B');
  assert.equal(m.quickReply.items[0].action.data, 'rm1=done:1,2');
  assert.deepEqual(cleanNote({ kind: 'rm1_once', title: '回電', day: '2026-12-25', time: '09:10' }, NOW), { kind: 'rm1_once', title: '回電', day: '2026-12-25', time: '09:00', end_time: '', archived: false });
  assert.equal(cleanNote({ kind: 'rm1_once', title: '回電', day: '2026-12-24', time: '08:00' }, NOW), '這個時間已經過了，請選晚一點的時間');
});

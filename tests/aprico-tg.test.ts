import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tgEndCard, tgEndDue, tgEventOk, tgExamples, tgHintDue } from '../supabase/functions/_shared/aprico-tg-model.ts';
import { tgAction } from '../supabase/functions/_shared/aprico-tg.ts';
import { secTick } from '../supabase/functions/_shared/aprico-sec-tick.ts';
import { rm1Like } from '../supabase/functions/_shared/aprico-rm1-model.ts';
import { PICO_GUIDE } from '../supabase/functions/_shared/pico-guide.ts';
import { TG_ADVANCED, TG_CARDS } from '../src/tg-cards.js';

const A = 'U' + 'a'.repeat(32);
const B = 'U' + 'b'.repeat(32);
const M = 'U' + 'c'.repeat(32);
const at = (t: string) => Date.parse(t + '+08:00');

function fakeDb(tables: Record<string, any[]>, rpc: (n: string) => any = () => null) {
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
      select: () => q, order: () => q, limit: () => q, gt: () => q,
      delete: () => ((mode = 'delete'), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      insert: async (v: any) => ((tables[table] ??= []).push(...[v].flat().map((r: any, i: number) => ({ id: 500 + tables[table].length + i, archived: false, ...r }))), { error: null }),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] != null && r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      maybeSingle: async () => ({ data: run().data[0] ?? null }),
      then: (ok: any) => ok(run()),
    };
    return q;
  };
  return { from, rpc: async (n: string) => ({ data: rpc(n) }) };
}
async function tick(tables: Record<string, any[]>, taipei: string) {
  const t = createHash('sha256').update(taipei).digest('hex');
  tables.pico_ticks = [{ token_hash: createHash('sha256').update(t).digest('hex') }];
  const pushed: [string, any[]][] = [];
  await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': t } }), fakeDb(tables), 'k', async (to, m) => void pushed.push([to, m]), at(taipei) + 2000);
  return pushed;
}
const iso = (t: string) => new Date(at(t)).toISOString();

test('20:00 on the first day: once, only to those who said nothing at all', async () => {
  const u = (id: string, over: object = {}) => ({ line_user_id: id, settings: {}, trial_until: iso('2026-12-27T10:00:00'), tg_started_at: iso('2026-12-24T10:00:00'), tg_first_at: null, tg_hint_at: null, tg_end_for: null, ...over });
  const tables: Record<string, any[]> = { line_oa_kit_subscriptions: [], pico_messages: [], pico_events: [], ob_queue: [], pico_users: [u(A), u(B, { tg_first_at: iso('2026-12-24T10:05:00') })] };
  assert.equal((await tick(tables, '2026-12-24T19:30:00')).length, 0);
  const p = await tick(tables, '2026-12-24T20:00:00');
  assert.deepEqual(p.map((x) => x[0]), [A]);
  assert.match(p[0][1][0].text, /還沒交代事情給我嗎/);
  assert.equal((await tick(tables, '2026-12-25T20:00:00')).length, 0);
  // Added after 19:00 they have just seen the greeting; a friend from before this rule has no start time.
  assert.equal(tgHintDue({ tg_started_at: iso('2026-12-24T19:20:00') }, at('2026-12-24T20:00:00')), false);
  assert.equal(tgHintDue({}, at('2026-12-24T20:00:00')), false);
});

test('the evening before the trial ends: one push with tomorrow, true counts, once; members never', async () => {
  const u = (id: string, over: object = {}) => ({ line_user_id: id, settings: {}, trial_until: iso('2026-12-27T20:00:00'), tg_started_at: iso('2026-12-24T20:00:00'), tg_first_at: iso('2026-12-24T20:01:00'), tg_hint_at: null, tg_end_for: null, ...over });
  const ev = (over: object) => ({ line_user_id: A, kind: 'todo', day: '2026-12-25', time: '', title: 'x', archived: true, source_kind: 'self', created_at: iso('2026-12-25T10:00:00'), ...over });
  const tables: Record<string, any[]> = {
    line_oa_kit_subscriptions: [{ line_subject: M, status: 'active', paid_until: '2027-01-01' }],
    pico_messages: [], ob_queue: [],
    pico_users: [u(A), u(M)],
    pico_events: [ev({}), ev({}), ev({ kind: 'event', day: '2026-12-27', time: '09:00', title: '回電王經理', archived: false }), ev({ source_kind: 'google' }), ev({ created_at: iso('2026-12-20T10:00:00') })],
    tg_events: [1, 2, 3, 4].map((id) => ({ id, line_user_id: A, event: 'remind_sent', card: 'once', at: iso('2026-12-25T09:00:00') })),
  };
  assert.equal((await tick(tables, '2026-12-25T21:00:00')).length, 0);
  const p = await tick(tables, '2026-12-26T21:00:00');
  assert.deepEqual(p.map((x) => x[0]), [A]); // one push
  const all = JSON.stringify(p[0][1]);
  assert.match(all, /明天的行程：\\n09:00 回電王經理/);
  assert.match(all, /試用到明天 20:00 結束/);
  assert.match(all, /這 3 天我幫你提醒了 4 件事、記下 3 件。/);
  assert.match(all, /每月 NT\$180/);
  assert.match(all, /member\.html\?tab=member/);
  tables.pico_users[0].settings = { cal: { night: { on: true, time: '21:30' } } };
  assert.equal((await tick(tables, '2026-12-26T21:30:00')).filter((x) => JSON.stringify(x[1]).includes('試用到')).length, 0); // once
  // Extended by a referral: a new end, a new notice; nothing done yet says no numbers.
  assert.equal(tgEndDue({ trial_until: iso('2026-12-30T20:00:00'), tg_end_for: iso('2026-12-27T20:00:00') }, at('2026-12-29T21:00:00')), true);
  assert.doesNotMatch(JSON.stringify(tgEndCard({ until: iso('2026-12-27T20:00:00'), started: null, reminded: 0, kept: 0 })), /幫你/);
});

test('the 使用教學 page: only the friend’s own numbers, known events, a daily limit, no allowance used', async () => {
  const respond = (d: any, status = 200) => ({ d, status }) as any;
  const tables: Record<string, any[]> = {
    tg_events: [{ id: 1, line_user_id: A, event: 'card_view', card: 'remind', at: iso('2026-12-24T10:00:00') }, { id: 2, line_user_id: B, event: 'card_view', card: 'todo', at: iso('2026-12-24T10:00:00') }, { id: 3, line_user_id: B, event: 'remind_sent', card: 'once', at: iso('2026-12-24T10:00:00') }],
    pico_events: [{ line_user_id: A, source_kind: 'self', created_at: iso('2026-12-24T11:00:00') }],
  };
  const user = { trial_until: iso('2026-12-27T10:00:00'), tg_started_at: iso('2026-12-24T10:00:00') };
  const db = fakeDb(tables, (n) => (n === 'pico_user' ? user : { kind: 'trial' }));
  const now = at('2026-12-24T12:00:00');
  const r = await tgAction({ action: 'tg_guide' }, db, A, respond, now);
  assert.deepEqual(r.d, { kind: 'trial', trialUntil: user.trial_until, reminded: 0, kept: 1, price: 180, seen: ['remind'] });
  assert.equal((await tgAction({ action: 'tg_guide' }, fakeDb(tables, (n) => (n === 'pico_user' ? { trial_until: null } : { kind: 'free' })), A, respond, now)).d.kind, 'new');
  assert.equal((await tgAction({ action: 'tg_guide' }, fakeDb(tables, (n) => (n === 'pico_user' ? { trial_until: iso('2026-12-01T00:00:00') } : { kind: 'free' })), A, respond, now)).d.kind, 'free');
  assert.equal((await tgAction({ action: 'tg_event', event: 'try_tap', card: 'todo' }, db, A, respond, now)).status, 200);
  assert.deepEqual([tables.tg_events.at(-1)!.line_user_id, tables.tg_events.at(-1)!.card], [A, 'todo']);
  for (const [event, card] of [['remind_sent', 'once'], ['try_tap', '我的內容'], ['open', 'todo'], ['drop', '']]) {
    assert.equal(tgEventOk(event, card), false);
    assert.equal((await tgAction({ action: 'tg_event', event, card }, db, A, respond, now)).status, 400);
  }
});

test('the page’s texts: 6 cards, 18 extras, 會員 marks as decided, every sentence still works', () => {
  assert.equal(TG_CARDS.length, 6);
  const extras = TG_ADVANCED.flatMap((g: any) => g.it);
  assert.equal(extras.length, 18);
  for (const name of ['接上你的 AI 助理', '保險箱', '匯入 Google 日曆']) assert.equal(extras.find((x: any) => x[0] === name)?.[1], 'member', name);
  assert.ok(rm1Like(TG_CARDS[0].say)); // the first card really sets a reminder
  for (const s of tgExamples(at('2026-12-24T10:00:00'))) assert.ok(rm1Like(s), s);
  // Commands named on the page are still in the 使用說明.
  for (const w of ['整理', '行事曆', '待辦', '把待辦收進庫存', '改備忘 扣48改成高198', '發起挑戰', '打卡 3', '卜卦', '畫圖', '小遊戲', '皮可 加入']) assert.ok(PICO_GUIDE.includes(w), w);
  // No AI allowance in money anywhere on the page.
  assert.doesNotMatch(readFileSync(new URL('../src/tg-guide.js', import.meta.url), 'utf8') + JSON.stringify([TG_CARDS, TG_ADVANCED]), /額度.{0,6}NT\$|NT\$(60|6|1)\b/);
});

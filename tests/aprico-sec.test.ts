import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { digestRows, digestText, isQuestion, keptText, morningText, remindOn, remindSlot, secSettings, secSlot } from '../supabase/functions/_shared/aprico-sec-model.ts';
import { secTick } from '../supabase/functions/_shared/aprico-sec-tick.ts';
import { memberAction } from '../supabase/functions/_shared/aprico-member.ts';
import { secretaryMenu } from '../src/center-menu.ts';

const U = 'U' + 'a'.repeat(32);
const V = 'U' + 'b'.repeat(32);
const respond = (data: unknown, status = 200) => Response.json(data, { status });

test('settings: only half-hour times, anything else falls back to the defaults', () => {
  assert.deepEqual(secSettings(null), { organize: '22:00', morning: '08:00', remind: null, moved: false, here: false });
  assert.deepEqual(secSettings({ organize: '21:30', morning: '07:15', extra: 1, remind: 'yes', here: 1 }), { organize: '21:30', morning: '08:00', remind: null, moved: false, here: false });
  assert.deepEqual(secSettings({ organize: '24:00', morning: '06:00', remind: false, moved: true, here: true }), { organize: '22:00', morning: '06:00', remind: false, moved: true, here: true });
  // Reminders: on by default, off once their own OA is connected unless they turned them back on.
  assert.deepEqual([remindOn(secSettings({}), false), remindOn(secSettings({}), true), remindOn(secSettings({ remind: true }), true), remindOn(secSettings({ remind: false }), false)], [true, false, true, false]);
});

test('the clock: Taipei time rounded to the half hour; 定時提醒 fall in their half hour', () => {
  assert.deepEqual(secSlot(Date.parse('2026-12-03T13:59:20Z')), { day: '2026-12-03', time: '22:00' });
  assert.deepEqual(secSlot(Date.parse('2026-12-03T16:00:40Z')), { day: '2026-12-04', time: '00:00' });
  assert.deepEqual(['08:00', '08:15', '08:30', '08:59', 'x'].map(remindSlot), ['08:00', '08:00', '08:30', '08:30', '']);
});

test('questions are answered at once; other messages wait', () => {
  for (const t of ['我這週有什麼事？', '明天要開會嗎', '請問停車費繳了沒', '我明天幾點出門']) assert.equal(isQuestion(t), true, t);
  for (const t of ['明天九點看牙醫', '記得繳停車費', '老婆鞋子 24 號']) assert.equal(isQuestion(t), false, t);
  assert.match(keptText(secSettings({ organize: '21:00' }), { kind: 'free', left: 7 }), /21:00.*免費還剩 7 則/s);
  assert.doesNotMatch(keptText(secSettings(null), { kind: 'member', left: 19 }), /免費/);
});

test('the organised day is validated before it is saved', () => {
  const rows = digestRows(
    {
      events: [{ date: '2026-12-04', time: '09:00', title: '看牙醫' }, { date: 'tomorrow', time: '', title: 'x' }],
      todos: ['繳停車費', ''],
      memos: ['老婆鞋子 24 號'],
      reminds: [{ time: '08:00', text: '喝水' }, { time: '8 點', text: 'x' }],
    },
    U,
    '2026-12-03',
  );
  assert.deepEqual(rows.map((r) => [r.kind, r.day, r.time, r.title]), [
    ['event', '2026-12-04', '09:00', '看牙醫'],
    ['todo', '2026-12-03', '', '繳停車費'],
    ['memo', '2026-12-03', '', '老婆鞋子 24 號'],
    ['remind', '2026-12-03', '08:00', '喝水'],
  ]);
  assert.ok(rows.every((r) => r.line_user_id === U));
  const text = digestText(rows);
  assert.match(text, /📅 行事曆\n12\/04（五） 09:00 看牙醫/);
  assert.match(text, /⏰ 定時提醒\n・每天 08:00 喝水/);
  assert.equal(morningText([], []), '');
  assert.match(morningText([{ kind: 'event', day: '', time: '', title: '交報告' }], [{ kind: 'todo', day: '', time: '', title: '繳費' }]), /整天 交報告[\s\S]*・繳費/);
});

// A fake database for the tick: tables are arrays; filters are applied for real.
function tickDb(tables: Record<string, any[]>, tick: string) {
  const log: any[] = [];
  const from = (table: string) => {
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select',
      patch: any = null;
    const rows = () => (tables[table] ?? []).filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      delete: () => ((mode = 'delete'), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      insert: async (v: any[]) => (tables[table].push(...v), log.push(['insert', table, v.length]), { error: null }),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      gt: () => q,
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      order: () => q,
      limit: () => q,
      then: (ok: any) => {
        const hit = rows();
        if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
        if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
        return ok({ data: hit, error: null });
      },
    };
    return q;
  };
  const hash = createHash('sha256').update(tick).digest('hex');
  tables.line_oa_kit_sec_ticks = [{ token_hash: hash }];
  return { db: { from }, log };
}
const claude = (payload: unknown) => async () =>
  new Response(JSON.stringify({ model: 'm', id: 'm', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(payload) }] }));

test('sec-tick: 整理 for everyone at their time; members get the summary, the morning list and 定時提醒', async () => {
  const tick = 'a'.repeat(64);
  const tables: Record<string, any[]> = {
    line_oa_kit_subscriptions: [{ line_subject: U, status: 'active', paid_until: '2027-01-01' }],
    line_oa_kit_runtime_keys: [],
    line_oa_kit_sec_users: [{ line_user_id: U, settings: { organize: '22:00', morning: '22:00' } }, { line_user_id: V, settings: {} }],
    line_oa_kit_sec_messages: [
      { id: 1, line_user_id: U, text: '明天九點看牙醫', created_at: '2026-12-03T05:00:00Z', digested_at: null },
      { id: 2, line_user_id: V, text: '記得繳停車費', created_at: '2026-12-03T06:00:00Z', digested_at: null },
    ],
    line_oa_kit_sec_events: [
      { line_user_id: U, kind: 'remind', day: '2026-12-01', time: '22:10', title: '吃藥', archived: false },
      { line_user_id: V, kind: 'remind', day: '2026-12-01', time: '22:00', title: '不是會員', archived: false },
      { line_user_id: U, kind: 'todo', day: '2026-12-01', time: '', title: '收起來了', archived: true },
    ],
  };
  const { db } = tickDb(tables, tick);
  const pushed: any[] = [];
  const req = new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': tick } });
  const now = Date.parse('2026-12-03T14:00:05Z'); // 22:00 in Taipei
  const res = await secTick(req, db, 'k', async (to, m) => void pushed.push([to, m[0].text]), now, claude({ events: [{ date: '2026-12-04', time: '09:00', title: '看牙醫' }], todos: [], memos: [], reminds: [] }));
  const out = await res.json();
  assert.equal(out.organised, 2); // both are at 22:00 (V uses the default)
  assert.ok(tables.line_oa_kit_sec_messages.every((m) => m.digested_at));
  assert.equal(tables.line_oa_kit_sec_events.filter((e) => e.title === '看牙醫').length, 2);
  const toU = pushed.filter((p) => p[0] === U).map((p) => p[1]).join('\n---\n');
  assert.match(toU, /秘書幫你整理好了[\s\S]*看牙醫/);
  assert.match(toU, /提醒你：吃藥/);
  assert.doesNotMatch(toU, /收起來了/);
  assert.equal(pushed.filter((p) => p[0] === V).length, 0); // free: organised, nothing pushed
  // The tick is used up: a second call is refused.
  const again = await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': tick } }), db, 'k', async () => {}, now);
  assert.equal(again.status, 401);
});

test('sec-tick: when the AI fails the messages wait for the next 整理時間', async () => {
  const tick = 'b'.repeat(64);
  const tables: Record<string, any[]> = {
    line_oa_kit_subscriptions: [],
    line_oa_kit_runtime_keys: [],
    line_oa_kit_sec_users: [],
    line_oa_kit_sec_messages: [{ id: 1, line_user_id: V, text: 'x', created_at: '2026-12-03T05:00:00Z', digested_at: null }],
    line_oa_kit_sec_events: [],
  };
  const { db } = tickDb(tables, tick);
  const req = new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': tick } });
  await secTick(req, db, 'k', async () => {}, Date.parse('2026-12-03T14:00:00Z'), async () => new Response('{}', { status: 500 }));
  assert.equal(tables.line_oa_kit_sec_messages[0].digested_at, null);
  assert.equal(tables.line_oa_kit_sec_events.length, 0);
});

test('member actions: notes and 庫存, a long press moves only the friend’s own note, settings are cleaned', async () => {
  const calls: any[] = [];
  const db: any = {
    rpc: async (name: string) => (calls.push(['rpc', name]), { data: {} }),
    from: (table: string) => {
      const q: any = { args: [] as any[] };
      for (const k of ['select', 'eq', 'in', 'order', 'limit', 'update'])
        q[k] = (...a: any[]) => (q.args.push([k, ...a]), q);
      q.then = (ok: any) => (calls.push([table, q.args]), ok({ data: [{ id: 3, kind: 'todo', title: '繳費' }], error: null }));
      return q;
    },
  };
  const list = await (await memberAction({ action: 'sec_notes', stash: true }, db, U, respond)).json();
  assert.equal(list.stash, true);
  assert.deepEqual(calls[0][1].filter((a: any) => a[0] === 'eq'), [['eq', 'line_user_id', U], ['eq', 'archived', true]]);
  calls.length = 0;
  const held = await (await memberAction({ action: 'sec_hold', id: 3, archived: true }, db, U, respond)).json();
  assert.equal(held.stash, false); // back to the list the item left
  assert.deepEqual(calls[0][1].slice(0, 3), [['update', { archived: true }], ['eq', 'id', 3], ['eq', 'line_user_id', U]]);
  assert.equal((await memberAction({ action: 'sec_hold', id: 'x', archived: true }, db, U, respond)).status, 400);
  calls.length = 0;
  db.rpc = async (name: string) => (calls.push(['rpc', name]), { data: { settings: { remind: false, moved: true, here: true } } });
  const s = await (await memberAction({ action: 'sec_settings', settings: { organize: '21:30', morning: '7:00', features: [], remind: true, moved: false } }, db, U, respond)).json();
  const want = { organize: '21:30', morning: '08:00', remind: true, here: true, moved: true }; // `moved` and an unsent `here` are kept
  assert.deepEqual(s.settings, want);
  assert.deepEqual(calls[1][1][0], ['update', { settings: want }]);
});

test('the OA menu: 我的會員中心 and the three fixed features', () => {
  const m = secretaryMenu();
  assert.deepEqual(m.size, { width: 1200, height: 636 });
  assert.deepEqual(m.areas.map((a) => a.action.label), ['我的會員中心', '行事曆', '備註待辦', '專注訓練']);
  assert.match(m.areas[0].action.uri, /member\.html\?tab=member$/);
  assert.match(m.areas[2].action.uri, /tab=secretary&view=notes$/);
  assert.equal(m.areas.reduce((n, a) => n + a.bounds.width, 0), 1200);
});

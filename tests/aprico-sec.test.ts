import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { digestRows, digestText, isQuestion, keptText, morningAt, morningText, nightText, remindOn, remindSlot, secSettings, secSlot } from '../supabase/functions/_shared/aprico-sec-model.ts';
import { secTick } from '../supabase/functions/_shared/aprico-sec-tick.ts';
import { memberAction } from '../supabase/functions/_shared/aprico-member.ts';
import { secretaryMenu } from '../src/center-menu.ts';

const U = 'U' + 'a'.repeat(32);
const V = 'U' + 'b'.repeat(32);
const respond = (data: unknown, status = 200) => Response.json(data, { status });

test('settings: the same fields as the own-OA 行事曆 and 待辦備忘 pieces; bad values fall back', () => {
  const d = secSettings(null);
  assert.deepEqual(d, {
    organize: '22:00',
    cal: { morning: { on: true, time: '07:00' }, night: { on: true, time: '21:00' } },
    todo: { morning: { on: true, time: '08:00' }, layout: 'list' },
    remind: null,
    moved: false,
    here: false,
    ownPaused: false,
    ownRef: null,
  });
  // ownRef: only a Supabase project ref (20 lowercase letters) is kept.
  assert.deepEqual([secSettings({ ownRef: 'abcdefghijklmnopqrst' }).ownRef, secSettings({ ownRef: 'https://evil' }).ownRef], ['abcdefghijklmnopqrst', null]);
  // Older settings had one 早上提醒 time for both: it carries over to both pieces.
  const old = secSettings({ organize: '21:30', morning: '06:30', remind: false, moved: true, here: true });
  assert.deepEqual([old.organize, old.cal.morning.time, old.todo.morning.time, old.remind, old.moved, old.here], ['21:30', '06:30', '06:30', false, true, true]);
  const bad = secSettings({ organize: '24:00', cal: { morning: { on: 'x', time: '07:15' }, night: { on: false } }, todo: { layout: 'grid' }, remind: 'yes', here: 1 });
  assert.deepEqual([bad.organize, bad.cal.morning, bad.cal.night, bad.todo.layout, bad.remind, bad.here], ['22:00', { on: true, time: '07:00' }, { on: false, time: '21:00' }, 'list', null, false]);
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
  assert.match(keptText(secSettings({ organize: '21:00' }), { kind: 'free', left: 7 }), /21:00/);
  assert.doesNotMatch(keptText(secSettings({ organize: '21:00' }), { kind: 'free', left: 7 }), /%|NT\$|則/); // 額度數字只在會員中心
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
  assert.equal(morningText(null, [{ kind: 'todo', day: '', time: '', title: '繳費' }]).includes('今天沒有行程'), false); // 行事曆 not reminding now
  assert.equal(nightText([]), '');
  assert.match(nightText([{ kind: 'event', day: '', time: '09:00', title: '看牙醫' }]), /明天的行程：\n09:00 看牙醫/);
  assert.match(morningText([{ kind: 'event', day: '', time: '', title: '交報告' }], [{ kind: 'todo', day: '', time: '', title: '繳費' }]), /整天 交報告[\s\S]*・繳費/);
});

// A fake database for the tick: tables are arrays; filters are applied for real.
function tickDb(tables: Record<string, any[]>, tick: string) {
  const log: any[] = [];
  let nextId = 1000;
  const from = (table: string) => {
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select',
      patch: any = null;
    const rows = () => (tables[table] ?? []).filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      delete: () => ((mode = 'delete'), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      insert: async (v: any[]) => ((tables[table] ??= []).push(...v.map((r) => ({ archived: false, id: nextId++, ...r }))), log.push(['insert', table, v.length]), { error: null }),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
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
  tables.pico_ticks = [{ token_hash: hash }];
  return { db: { from }, log };
}
const claude = (payload: unknown) => async () =>
  new Response(JSON.stringify({ model: 'm', id: 'm', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(payload) }] }));

test('sec-tick: 整理 for everyone at their time; members get the summary, the morning list and 定時提醒', async () => {
  const tick = 'a'.repeat(64);
  const tables: Record<string, any[]> = {
    line_oa_kit_subscriptions: [{ line_subject: U, status: 'active', paid_until: '2027-01-01' }],
    line_oa_kit_runtime_keys: [],
    pico_users: [{ line_user_id: U, settings: { organize: '22:00', cal: { morning: { on: false, time: '22:00' }, night: { on: true, time: '22:00' } }, todo: { morning: { on: true, time: '22:00' } } } }, { line_user_id: V, settings: {} }],
    pico_messages: [
      { id: 1, line_user_id: U, kind: 'chat', text: '明天九點看牙醫', created_at: '2026-12-03T05:00:00Z', digested_at: null },
      { id: 2, line_user_id: V, kind: 'chat', text: '明天也要看牙醫', created_at: '2026-12-03T06:00:00Z', digested_at: null }, // 整理只存訊息裡有講到的（grounded）
    ],
    pico_events: [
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
  assert.ok(tables.pico_messages.every((m) => m.digested_at));
  assert.equal(tables.pico_events.filter((e) => e.title === '看牙醫').length, 2);
  const toU = pushed.filter((p) => p[0] === U).map((p) => p[1]).join('\n---\n');
  // 推播佇列：整理結果和明天行程是同一則（22:00 剛好是他的晚上時間），定時提醒另外照時間送。
  assert.equal(pushed.filter((p) => p[0] === U).length, 2);
  assert.match(toU, /明天的行程：\n09:00 看牙醫[\s\S]*秘書幫你整理好了[\s\S]*看牙醫/);
  assert.ok(tables.ob_queue.every((r) => r.sent_at));
  assert.match(toU, /提醒你：吃藥/);
  assert.match(toU, /明天的行程：\n09:00 看牙醫/); // 行事曆 晚上提醒, just organised
  assert.doesNotMatch(toU, /今天沒有行程/); // 行事曆 早上提醒 is off
  assert.doesNotMatch(toU, /收起來了/);
  assert.equal(pushed.filter((p) => p[0] === V).length, 0); // free: organised, nothing pushed
  // The tick is used up: a second call is refused.
  const again = await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': tick } }), db, 'k', async () => {}, now);
  assert.equal(again.status, 401);
});

test('morningAt: the earlier of the two morning times that are on', () => {
  assert.equal(morningAt(secSettings(null)), '07:00'); // defaults 07:00 / 08:00
  assert.equal(morningAt(secSettings({ cal: { morning: { on: true, time: '08:00' } }, todo: { morning: { on: true, time: '09:30' } } })), '08:00');
  assert.equal(morningAt(secSettings({ cal: { morning: { on: false, time: '06:00' } }, todo: { morning: { on: true, time: '09:30' } } })), '09:30');
  assert.equal(morningAt(secSettings({ cal: { morning: { on: false } }, todo: { morning: { on: false } } })), null);
});

test('sec-tick: 行程 08:00 and 待辦 09:30 send one 早安 at 08:00, nothing at 09:30', async () => {
  const tables: Record<string, any[]> = {
    line_oa_kit_subscriptions: [{ line_subject: U, status: 'active', paid_until: '2027-01-01' }],
    line_oa_kit_runtime_keys: [],
    pico_users: [{ line_user_id: U, settings: { remind: true, cal: { morning: { on: true, time: '08:00' } }, todo: { morning: { on: true, time: '09:30' } } } }],
    pico_messages: [],
    pico_events: [
      { line_user_id: U, kind: 'event', day: '2026-12-18', time: '', title: 'RC', archived: false },
      { line_user_id: U, kind: 'todo', day: '', time: '', title: '上架影片', archived: false },
    ],
  };
  const run = async (tick: string, iso: string) => {
    const { db } = tickDb(tables, tick);
    const pushed: string[] = [];
    await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': tick } }), db, 'k', async (_to, m) => void pushed.push(m[0].text), Date.parse(iso));
    return pushed.filter((t) => t.includes('早安'));
  };
  const at8 = await run('c'.repeat(64), '2026-12-18T00:00:02Z'); // 08:00 Taipei
  assert.equal(at8.length, 1);
  assert.match(at8[0], /早安，今天的安排：\n整天 RC[\s\S]*還沒完成的待辦：\n・上架影片/);
  assert.equal((await run('d'.repeat(64), '2026-12-18T01:30:02Z')).length, 0); // 09:30 Taipei
});

test('sec-tick: when the AI fails the messages wait for the next 整理時間', async () => {
  const tick = 'b'.repeat(64);
  const tables: Record<string, any[]> = {
    line_oa_kit_subscriptions: [],
    line_oa_kit_runtime_keys: [],
    pico_users: [],
    pico_messages: [{ id: 1, line_user_id: V, kind: 'chat', text: 'x', created_at: '2026-12-03T05:00:00Z', digested_at: null }],
    pico_events: [],
  };
  const { db } = tickDb(tables, tick);
  const req = new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': tick } });
  await secTick(req, db, 'k', async () => {}, Date.parse('2026-12-03T14:00:00Z'), async () => new Response('{}', { status: 500 }));
  assert.equal(tables.pico_messages[0].digested_at, null);
  assert.equal(tables.pico_events.length, 0);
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
  db.rpc = async (name: string) => (calls.push(['rpc', name]), { data: { settings: { organize: '21:00', remind: false, moved: true, here: true } } });
  // One piece's 設定 is sent: only that changes; `moved` and what was not sent are kept.
  const s = await (await memberAction({ action: 'sec_settings', settings: { cal: { night: { on: false, time: '22:30' } }, todo: { layout: 'wall' }, features: [], moved: false, ownRef: 'abcdefghijklmnopqrst' } }, db, U, respond)).json();
  assert.deepEqual(s.settings, {
    organize: '21:00',
    cal: { morning: { on: true, time: '07:00' }, night: { on: false, time: '22:30' } },
    todo: { morning: { on: true, time: '08:00' }, layout: 'wall' },
    remind: false,
    here: true,
    ownPaused: false,
    ownRef: null,
    moved: true,
  });
  assert.deepEqual(calls[1][1][0], ['update', { settings: s.settings }]);
});

test('the OA menu: 會員中心, 行事曆・待辦, 訊息通知, 常用個人資料', () => {
  const m = secretaryMenu();
  assert.deepEqual(m.size, { width: 1200, height: 636 });
  assert.deepEqual(m.areas.map((a) => a.action.label), ['我的會員中心', '行事曆/備註/待辦', '訊息通知', '常用個人資料']);
  assert.match(m.areas[0].action.uri, /member\.html\?tab=member$/);
  assert.match(m.areas[1].action.uri, /tab=records&view=calendar$/);
  assert.match(m.areas[2].action.uri, /tab=inbox$/);
  assert.match(m.areas[3].action.uri, /tab=vault$/);
  assert.equal(m.areas.reduce((n, a) => n + a.bounds.width, 0), 1200);
});

// 同步到手機行事曆: a fake database whose filters are applied for real.
function icsDb(tables: Record<string, any[]>) {
  const from = (table: string) => {
    const where: ((r: any) => boolean)[] = [];
    let patch: any = null;
    const rows = () => (tables[table] ?? []).filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      update: (v: any) => ((patch = v), q),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok: any) => {
        const hit = rows();
        if (patch) hit.forEach((r) => Object.assign(r, patch));
        return ok({ data: hit, error: null });
      },
    };
    return q;
  };
  return { from, rpc: async () => ({ data: {} }) };
}

test('同步到手機行事曆: members only; the link is kept until reset; the feed and one event', async () => {
  (globalThis as any).Deno ??= { env: { get: () => 'https://x.supabase.co' } };
  const { buildIcs, icsAction, icsFeed } = await import('../supabase/functions/_shared/aprico-sec-ics.ts');
  const now = Date.parse('2026-12-03T04:00:00Z');
  const tables: Record<string, any[]> = {
    line_oa_kit_subscriptions: [{ line_subject: U, status: 'active', paid_until: '2027-01-01' }],
    pico_users: [{ line_user_id: U, ics_token: null }, { line_user_id: V, ics_token: 'c'.repeat(48) }],
    pico_events: [
      { id: 1, line_user_id: U, kind: 'event', day: '2026-12-05', time: '09:00', title: '看牙醫', archived: false },
      { id: 2, line_user_id: U, kind: 'event', day: '2026-12-06', time: '', title: '爬山, 帶水', archived: false },
      { id: 3, line_user_id: U, kind: 'todo', day: '2026-12-05', time: '', title: '不是行程', archived: false },
      { id: 4, line_user_id: V, kind: 'event', day: '2026-12-05', time: '', title: '別人的', archived: false },
    ],
  };
  const db = icsDb(tables);
  // Not a member: no link.
  assert.equal((await icsAction('sec_ics_link', db, V, respond)).status, 403);
  const a = await (await icsAction('sec_ics_link', db, U, respond)).json();
  const token = tables.pico_users[0].ics_token;
  assert.match(token, /^[0-9a-f]{48}$/);
  assert.equal(a.feed, `https://x.supabase.co/functions/v1/line-oa-kit-studio?sec_ics=${token}`);
  assert.match(a.apple, /^webcal:/);
  assert.match(a.google, /^https:\/\/calendar\.google\.com\/calendar\/r\?cid=webcal/);
  assert.equal((await (await icsAction('sec_ics_link', db, U, respond)).json()).feed, a.feed); // kept
  await icsAction('sec_ics_reset', db, U, respond);
  const fresh = tables.pico_users[0].ics_token;
  assert.notEqual(fresh, token);
  // The feed: only this member's events; the old token no longer works.
  const get = (qs: string) => icsFeed(new URL(`https://x/f?${qs}`), db, now);
  assert.equal((await get(`sec_ics=${token}`)).status, 404);
  assert.equal((await get('sec_ics=xyz')).status, 404);
  const feed = await (await get(`sec_ics=${fresh}`)).text();
  assert.match(feed, /SUMMARY:看牙醫\r\n/);
  assert.match(feed, /DTSTART:20261205T010000Z/); // 09:00 Taipei
  assert.match(feed, /DTSTART;VALUE=DATE:20261206\r\nDTEND;VALUE=DATE:20261207/);
  assert.match(feed, /SUMMARY:爬山\\, 帶水/);
  assert.doesNotMatch(feed, /不是行程|別人的/);
  // One event (加入行事曆 for iPhone); someone else's event is not found.
  const one = await (await get(`sec_ics=${fresh}&event=1`)).text();
  assert.equal((one.match(/BEGIN:VEVENT/g) ?? []).length, 1);
  assert.equal((await get(`sec_ics=${fresh}&event=4`)).status, 404);
  // V's token is valid but V is not a member: an empty calendar.
  const empty = await (await get(`sec_ics=${'c'.repeat(48)}`)).text();
  assert.doesNotMatch(empty, /VEVENT/);
  assert.match(buildIcs([]), /^BEGIN:VCALENDAR[\s\S]*END:VCALENDAR\r\n$/);
});

test('暫停個人 OA 的秘書: saved from 秘書設定, read by the own OA through Aprico', async () => {
  const { ownPaused } = await import('../supabase/functions/_shared/oaw-outward.ts');
  const user = 'U' + 'e'.repeat(32);
  const dbOf = (settings: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { settings } }) }) }) }) });
  assert.equal(await ownPaused(dbOf({ ownPaused: true }), { project_id: 'p', line_subject: user }), true);
  assert.equal(await ownPaused(dbOf({ ownPaused: false }), { project_id: 'p', line_subject: user }), false);
  assert.equal(await ownPaused(dbOf({ ownPaused: true }), { project_id: 'p', line_subject: 'bad' }), false);
  assert.equal(await ownPaused({ from: () => { throw Error('down'); } }, { project_id: 'p', line_subject: user }), false);
  assert.equal(secSettings({ ownPaused: true }).ownPaused, true);
  assert.equal(secSettings({ ownPaused: 'yes' }).ownPaused, false);
});

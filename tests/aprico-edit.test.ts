import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, cleanEdit, EDIT_PREFIX, editCard, editData, patchOf } from '../supabase/functions/_shared/aprico-sec-edit.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { buildIcs } from '../supabase/functions/_shared/aprico-sec-ics.ts';
import { eventLine } from '../supabase/functions/_shared/aprico-tour.ts';
import { digestRows, morningText, recordsOf } from '../supabase/functions/_shared/aprico-sec-model.ts';
import { memberAction } from '../supabase/functions/_shared/aprico-member.ts';
import { cleanEvent } from '../supabase/functions/_shared/aprico-sec-event.ts';

const U = 'U' + 'a'.repeat(32);
const V = 'U' + 'b'.repeat(32);
// A fake database: tables are arrays and filters are applied for real.
function fakeDb(tables: Record<string, any[]>, take: () => any) {
  const calls: any[] = [];
  let nextId = 100;
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select',
      patch: any = null,
      head = false;
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: (_c?: string, o?: any) => ((head = !!o?.head), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      delete: () => ((mode = 'delete'), q),
      insert: async (v: any[]) => (tables[table].push(...v.map((r) => ({ id: nextId++, weight: 1, ...r }))), { error: null }),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok: any) => {
        const hit = rows();
        if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
        if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
        return ok({ data: head ? null : hit, count: hit.length, error: null });
      },
    };
    return q;
  };
  const rpc = async (name: string, args: any) => {
    calls.push([name, args]);
    if (name === 'pico_take') return { data: take() };
    if (name === 'pico_user') {
      if (!tables.pico_users.some((u) => u.line_user_id === args.p_user)) tables.pico_users.push({ line_user_id: args.p_user, settings: {} });
      return { data: tables.pico_users.find((u) => u.line_user_id === args.p_user) };
    }
    return { data: null };
  };
  return { db: { from, rpc }, calls };
}
const ai = (payloads: any[]) => async (_u?: any, _i?: any) =>
  new Response(JSON.stringify({ model: 'm', id: 'm', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(payloads.shift()) }] }));
const msg = (text: string) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', text } });
const NOW = Date.parse('2026-12-05T11:45:00Z'); // 19:45 in Taipei
const none = { op: 'update', match: '', from: '', to: '', day: '', time: '', end: '', title: '' };
const pico = (edit: any, type = 'edit', command = 'none') => ({ type, reply: '', memories: [], share: { to: '', what: 'none', day: '', time: '', title: '' }, edit: { ...none, ...edit }, command });
const postback = (data: string) => ({ type: 'postback', replyToken: 'r', source: { type: 'user', userId: U }, postback: { data } });
function setup() {
  const tables: Record<string, any[]> = {
    pico_users: [{ line_user_id: U, settings: {}, pico_until: '2026-12-05T11:49:00Z', pico_units: 1 }],
    pico_memories: [],
    line_oa_kit_runtime_keys: [],
    pico_link: [],
    pico_events: [
      { id: 1, line_user_id: U, kind: 'event', archived: false, day: '2026-12-01', time: '19:00', end_time: '', title: '醒獅團練習' },
      { id: 2, line_user_id: U, kind: 'event', archived: false, day: '2026-12-07', time: '19:00', end_time: '21:00', title: '醒獅團練習' },
      { id: 3, line_user_id: U, kind: 'event', archived: false, day: '2026-12-14', time: '', end_time: '', title: '醒獅團表演' },
      { id: 4, line_user_id: U, kind: 'event', archived: false, day: '2026-12-09', time: '10:00', end_time: '', title: '週會' },
      { id: 5, line_user_id: V, kind: 'event', archived: false, day: '2026-12-08', time: '19:00', end_time: '', title: '醒獅團' },
    ],
  };
  const { db } = fakeDb(tables, () => ({ allowed: true, kind: 'member', left: 18, used: 2 }));
  const sent: any[] = [];
  const payloads: any[] = [];
  const deps = { authenticated: true, db, aiKey: 'k', fetcher: ai(payloads), now: () => NOW, reply: async (_t: string, m: any[]) => void sent.push(...m) };
  return { tables, db, sent, payloads, deps };
}
const ev = (t: Record<string, any[]>, id: number) => t.pico_events.find((r) => r.id === id);
const buttons = (card: any) => card.contents.footer.contents.map((b: any) => b.action);

test('皮可改行程: what to change is read, nothing to find it by or nothing to change is refused', () => {
  assert.equal(cleanEdit({ ...none, match: '醒獅團' }), null);
  assert.equal(cleanEdit({ ...none, time: '18:00' }), null);
  assert.deepEqual(cleanEdit({ ...none, match: '醒獅團', time: '18:00', end: '17:00', day: '12/7' }), { ...none, match: '醒獅團', time: '18:00' });
  assert.equal(cleanEdit({ ...none, op: 'delete', from: '2026-12-09' })?.op, 'delete');
  const r = { id: 1, day: '2026-12-07', time: '19:00', end_time: '21:00', title: 'x' };
  assert.deepEqual(patchOf(r, { ...none, op: 'update', time: '18:00', end: '20:00' } as any), { day: '2026-12-07', time: '18:00', end_time: '20:00', title: 'x' });
  assert.deepEqual(patchOf(r, { ...none, op: 'update', time: '18:00' } as any), { day: '2026-12-07', time: '18:00', end_time: '', title: 'x' });
  assert.deepEqual(patchOf(r, { ...none, op: 'update', end: '22:00' } as any), { day: '2026-12-07', time: '19:00', end_time: '22:00', title: 'x' });
  assert.ok(editData({ ...none, op: 'update', title: '很長'.repeat(20) } as any, Array.from({ length: 15 }, (_, i) => 1000000 + i), NOW).length <= 300);
});

test('皮可改行程: a confirmation card lists only the friend\'s own upcoming matches; 確認 changes them', async () => {
  const { tables, sent, payloads, deps } = setup();
  payloads.push(pico({ match: '醒獅團', time: '18:00', end: '20:00' }));
  await secretaryGateway(msg('把所有醒獅團的時間都改到18:00～20:00'), deps);
  assert.equal(sent.length, 1);
  const card = sent[0];
  assert.equal(card.type, 'flex');
  assert.match(card.altText, /確認修改 2 筆/);
  const body = JSON.stringify(card.contents.body);
  assert.match(body, /18:00–20:00/);
  assert.match(body, /19:00–21:00/);
  assert.doesNotMatch(body, /12\/1（/); // the past one is left alone
  const [cancel, ok] = buttons(card);
  assert.equal(cancel.data, EDIT_PREFIX + 'cancel');
  assert.deepEqual(JSON.parse(ok.data.slice(EDIT_PREFIX.length)).i, [2, 3]);
  // Nothing changed yet.
  assert.equal(ev(tables, 2).time, '19:00');
  sent.length = 0;
  await secretaryGateway(postback(ok.data), deps);
  assert.deepEqual(sent, [{ type: 'text', text: '✅ 已修改 2 筆行程，打開行事曆就能看到。' }]);
  assert.deepEqual([ev(tables, 2).time, ev(tables, 2).end_time, ev(tables, 3).time, ev(tables, 3).end_time], ['18:00', '20:00', '18:00', '20:00']);
  assert.equal(ev(tables, 1).time, '19:00');
  assert.equal(ev(tables, 5).time, '19:00');
});

test('皮可刪行程: 確認刪除 deletes, 取消 keeps, an old card or someone else\'s ids do nothing', async () => {
  const { tables, sent, payloads, deps } = setup();
  payloads.push(pico({ op: 'delete', match: '週會', from: '2026-12-09' }));
  await secretaryGateway(msg('取消週三的週會'), deps);
  const [, ok] = buttons(sent[0]);
  assert.match(sent[0].altText, /確認刪除 1 筆/);
  sent.length = 0;
  await secretaryGateway(postback(EDIT_PREFIX + 'cancel'), deps);
  assert.equal(sent[0].text, '好，不改了 👌');
  assert.ok(ev(tables, 4));
  await secretaryGateway(postback(ok.data), deps);
  assert.equal(ev(tables, 4), undefined);
  sent.length = 0;
  await secretaryGateway(postback(ok.data), deps); // pressed twice
  assert.equal(sent[0].text, '這些行程已經改過或不在了。');
  // Someone else's id, or a card past its 30 minutes.
  assert.equal(await applyEdit(deps.db, U, EDIT_PREFIX + JSON.stringify({ o: 'd', i: [5], x: NOW / 60000 + 5 }), NOW), '這些行程已經改過或不在了。');
  assert.ok(ev(tables, 5));
  assert.match(await applyEdit(deps.db, U, EDIT_PREFIX + JSON.stringify({ o: 'd', i: [2], x: NOW / 60000 - 1 }), NOW), /過期/);
  assert.ok(ev(tables, 2));
});

test('皮可改行程: nothing found or unclear asks again; a plain-word command opens it', async () => {
  const { sent, payloads, deps } = setup();
  payloads.push(pico({ match: '游泳', time: '18:00' }));
  await secretaryGateway(msg('把游泳改到六點'), deps);
  assert.match(JSON.stringify(sent[0]), /找不到這些行程/);
  payloads.push(pico({ match: '游泳' }));
  await secretaryGateway(msg('游泳要改'), deps);
  assert.match(sent[1].text, /要改哪些行程/);
  payloads.push(pico({}, 'command', 'calendar'));
  await secretaryGateway(msg('幫我看一下行事曆'), deps);
  assert.match(JSON.stringify(sent[2]), /接下來 7 天/);
  payloads.push(pico({}, 'command', 'inbox'));
  await secretaryGateway(msg('有人傳訊息給我嗎'), deps);
  assert.match(JSON.stringify(sent[3]), /tab=inbox/);
  assert.equal(payloads.length, 0);
});

test('行程的結束時間: shown in lists, the phone calendar and kept by 整理', () => {
  assert.equal(eventLine({ day: '2026-12-07', time: '18:00', end_time: '20:00', title: '醒獅團' }), '12/07（一） 18:00–20:00 醒獅團');
  assert.match(buildIcs([{ id: 1, day: '2026-12-07', time: '18:00', end_time: '20:00', title: '醒獅團' }]), /DTSTART:20261207T100000Z\r\nDTEND:20261207T120000Z/);
  const rows = digestRows({ events: [{ date: '2026-12-07', time: '18:00', end: '20:00', title: '醒獅團' }, { date: '2026-12-08', time: '18:00', end: '17:00', title: 'x' }] }, U, '2026-12-05');
  assert.deepEqual(rows.map((r: any) => r.end_time), ['20:00', '']);
});

test('「皮可 ＋ 一句話」: the window opens and the rest is handled by 皮可 at once', async () => {
  const { tables, sent, payloads, deps } = setup();
  tables.pico_users[0].pico_until = null; // the window is closed
  payloads.push(pico({ match: '醒獅團', time: '18:00', end: '20:00' }));
  await secretaryGateway(msg('皮可 把所有醒獅團的時間都改到18:00～20:00'), deps);
  assert.match(sent[0].altText, /確認修改 2 筆/);
  assert.ok(Date.parse(tables.pico_users[0].pico_until) > NOW);
  // 「皮可，行事曆」 works too; 「皮可」 alone still shows the help card.
  await secretaryGateway(msg('皮可，行事曆'), deps);
  assert.match(JSON.stringify(sent[1]), /接下來 7 天/);
  await secretaryGateway(msg('皮可'), deps);
  assert.match(JSON.stringify(sent[2]), /皮可在這裡/);
  assert.equal(payloads.length, 0);
});

test('長按修改行程: only the friend\'s own, validated; 來源 is never changed; delete works', async () => {
  const { tables, db } = setup();
  ev(tables, 2).source_kind = 'friend';
  ev(tables, 2).source_name = '小張';
  const call = async (b: any, who = U) => {
    const r = await memberAction(b, db, who, (d: unknown, status = 200) => Response.json(d, { status }));
    return { status: r.status, body: await r.json() };
  };
  assert.equal(cleanEvent({ title: ' ', day: '2026-12-07' }), '請填行程名稱');
  assert.equal(cleanEvent({ title: 'x', day: '2026-12-07', time: '18:00', end_time: '17:00' }), '結束時間要晚於開始時間');
  assert.equal(cleanEvent({ title: 'x', day: '2026-12-07', end_time: '17:00' }), '結束時間要晚於開始時間');
  const save = { action: 'sec_event_save', id: 2, title: '醒獅團練習', day: '2026-12-08', time: '18:00', end_time: '20:00', location: '  活動中心 ', note: '帶鼓', source_kind: 'self', source_name: '我' };
  const r = await call(save);
  assert.equal(r.status, 200);
  assert.deepEqual([ev(tables, 2).day, ev(tables, 2).location, ev(tables, 2).note, ev(tables, 2).source_kind, ev(tables, 2).source_name], ['2026-12-08', '活動中心', '帶鼓', 'friend', '小張']);
  assert.equal((await call({ ...save, id: 5 })).status, 404); // someone else's
  assert.equal(ev(tables, 5).day, '2026-12-08');
  assert.equal(ev(tables, 5).location, undefined);
  assert.equal((await call({ ...save, day: '12/8' })).status, 400);
  await call({ action: 'sec_event_delete', id: 5 });
  assert.ok(ev(tables, 5));
  await call({ action: 'sec_event_delete', id: 2 });
  assert.equal(ev(tables, 2), undefined);
});

test('行程的地點: shown in lists and reminders, in the phone calendar, and kept by 整理', () => {
  assert.equal(eventLine({ day: '2026-12-07', time: '09:00', title: '看牙醫', location: '台大醫院' }), '12/07（一） 09:00 看牙醫 📍台大醫院');
  assert.match(morningText([{ kind: 'event', day: '2026-12-07', time: '09:00', title: '看牙醫', location: '台大醫院' }], null), /09:00 看牙醫 📍台大醫院/);
  const ics = buildIcs([{ id: 1, day: '2026-12-07', time: '09:00', title: '看牙醫', location: '台大醫院', note: '帶健保卡' }]);
  assert.match(ics, /LOCATION:台大醫院\r\nDESCRIPTION:帶健保卡/);
  const rows = digestRows({ events: [{ date: '2026-12-07', time: '09:00', end: '', title: '看牙醫', location: '台大醫院' }] }, U, '2026-12-05');
  assert.equal((rows[0] as any).location, '台大醫院');
});

test('a question sees the 待辦 and 提醒 even with many future 行程; others\' and 庫存 rows are left out', async () => {
  const ev = (i: number) => ({ id: i, line_user_id: U, kind: 'event', day: `2027-0${1 + (i % 9)}-1${i % 10}`, time: '18:00', title: '醒獅團', archived: false });
  const tables: any = {
    pico_events: [
      ...Array.from({ length: 60 }, (_, i) => ev(i + 1)),
      { id: 90, line_user_id: U, kind: 'event', day: '2026-11-01', time: '', title: '很久以前', archived: false },
      { id: 91, line_user_id: U, kind: 'remind', day: '2026-11-20', time: '08:00', title: '喝水', archived: false },
      { id: 92, line_user_id: U, kind: 'todo', day: '2026-11-20', time: '', title: '確認輪值小組', archived: false },
      { id: 93, line_user_id: U, kind: 'todo', day: '2026-11-20', time: '', title: '庫存的', archived: true },
      { id: 94, line_user_id: V, kind: 'remind', day: '2026-11-20', time: '09:00', title: '別人的', archived: false },
    ],
  };
  const rows = await recordsOf(fakeDb(tables, () => null).db, U, '2026-12-06');
  const titles = rows.map((r: any) => r.title);
  assert.ok(titles.includes('喝水') && titles.includes('確認輪值小組'));
  assert.equal(rows.find((r: any) => r.title === '喝水').day, '每天');
  assert.ok(!titles.includes('庫存的') && !titles.includes('別人的') && !titles.includes('很久以前'));
});

test('整理: one bulk insert — every row carries end_time and location (no nulls)', () => {
  const rows = digestRows({ events: [{ date: '2026-12-10', time: '09:00', end: '', title: '帶鑰匙', location: '' }], todos: ['上架影片'], memos: ['591'] }, 'U'.padEnd(33, '0'), '2026-12-07');
  const keys = new Set(rows.flatMap((r: any) => Object.keys(r)));
  for (const r of rows as any[]) for (const k of keys) assert.notEqual(r[k], undefined, `${r.kind} lacks ${k}`);
});

test('筆記牆長按修改: 內容・類型・提醒時間, or 改成行程 on a date; only the friend\'s own notes', async () => {
  const { cleanNote, noteAction } = await import('../supabase/functions/_shared/aprico-sec-note.ts');
  assert.equal(cleanNote({ kind: 'remind', title: '喝水' }), '請選每天提醒的時間');
  assert.equal(cleanNote({ kind: 'event', title: '帶鑰匙', day: '' }), '請選行程的日期');
  assert.equal(cleanNote({ kind: 'todo', title: ' ' }), '請填內容');
  assert.equal(cleanNote({ kind: 'expense', title: 'x' }), '類型不正確');
  assert.deepEqual(cleanNote({ kind: 'event', title: '禮拜三帶教室鑰匙', day: '2026-12-09', time: '' }), { kind: 'event', title: '禮拜三帶教室鑰匙', day: '2026-12-09', time: '', end_time: '', archived: false });
  const rows: any[] = [
    { id: 1, line_user_id: U, kind: 'todo', day: '2026-12-07', time: '', title: '禮拜三帶教室鑰匙', archived: false },
    { id: 2, line_user_id: V, kind: 'todo', day: '2026-12-07', time: '', title: '別人的', archived: false },
    { id: 3, line_user_id: U, kind: 'event', day: '2026-12-07', time: '', title: '已經是行程', archived: false },
  ];
  const db = {
    from: () => {
      const where: ((r: any) => boolean)[] = [];
      let patch: any = null;
      const q: any = {
        update: (p: any) => ((patch = p), q),
        eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
        neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
        in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
        select: async () => {
          const hit = rows.filter((r) => where.every((w) => w(r)));
          hit.forEach((r) => Object.assign(r, patch));
          return { data: hit, error: null };
        },
      };
      return q;
    },
  };
  const respond = (data: unknown, status = 200) => ({ data, status }) as any;
  let r = await noteAction({ id: 1, kind: 'event', title: '帶教室鑰匙', day: '2026-12-09' }, db, U, respond);
  assert.equal(r.data.note.kind, 'event');
  assert.equal(rows[0].day, '2026-12-09');
  assert.equal((await noteAction({ id: 2, kind: 'memo', title: 'x' }, db, U, respond)).status, 404); // not theirs
  assert.equal((await noteAction({ id: 3, kind: 'memo', title: 'x' }, db, U, respond)).status, 404); // 行程 are edited in 行事曆
  r = await noteAction({ id: 1, kind: 'remind', title: '喝水', time: '09:30' }, db, U, respond);
  assert.equal(r.status, 404); // it is a 行程 now
});

test('皮可追問照片：10 分鐘內的追問帶著照片描述，過期就不帶', async () => {
  const { tables, payloads, deps, sent } = setup();
  const seen: any[] = [];
  const fetcher = async (u: any, init: any) => (seen.push(JSON.parse(init.body)), ai(payloads)());
  Object.assign(tables.pico_users[0], { pico_photo: '白色陶盆裡的一盆綠色多肉植物。', pico_photo_until: '2026-12-05T11:50:00Z' });
  payloads.push({ ...pico({}, 'chat'), reply: '這是多肉植物，土乾再澆水就好。' });
  await secretaryGateway(msg('這是什麼植物？'), { ...deps, fetcher });
  assert.match(JSON.stringify(seen[0]), /白色陶盆裡的一盆綠色多肉植物/);
  assert.match(JSON.stringify(sent), /多肉植物/);
  tables.pico_users[0].pico_photo_until = '2026-12-05T11:40:00Z'; // expired
  payloads.push({ ...pico({}, 'chat'), reply: '好喔！' });
  await secretaryGateway(msg('哈囉'), { ...deps, fetcher });
  assert.doesNotMatch(JSON.stringify(seen[1]), /多肉植物/);
});

test('「取消12/25(五) 15:00 開會」 without 皮可 is read as a change to 行程 (other words are not)', async () => {
  const { editLike } = await import('../supabase/functions/_shared/aprico-secretary.ts');
  for (const t of ['取消12/25(五) 15:00 開會', '幫我刪掉明天的看牙醫', '把明天的看牙醫改到後天', '請取消週三的會議']) assert.equal(editLike(t), true, t);
  for (const t of ['取消', '取消挑戰', '取消訂閱', '取消每天喝水的提醒', '明天下午三點開會', '把握今天']) assert.equal(editLike(t), false, t);
});

test('「取消週三的週會」 with the window closed: the card still comes, the window stays closed; on trial it counts as one', async () => {
  const { tables, sent, payloads, deps, db } = setup();
  tables.pico_users[0].pico_until = null;
  payloads.push(pico({ op: 'delete', match: '週會', from: '2026-12-09' }));
  await secretaryGateway(msg('取消週三的週會'), deps);
  assert.match(sent[0].altText, /確認刪除 1 筆/);
  assert.equal(tables.pico_users[0].pico_until, null);
  assert.ok(ev(tables, 4)); // nothing deleted before 確認
  // A friend on trial, the same: the card, and it counts as one message.
  const t = setup();
  t.tables.pico_users[0].pico_until = null;
  const takes: boolean[] = [];
  (t.deps as any).db = { ...t.db, rpc: async (name: string, a: any) => (name === 'pico_take' && takes.push(a.p_commit), { data: name === 'pico_take' ? { allowed: true, kind: 'trial', left: 90, used: 0 } : null }) };
  t.payloads.push(pico({ op: 'delete', match: '週會', from: '2026-12-09' }));
  await secretaryGateway(msg('取消12/09 10:00 週會'), t.deps);
  assert.match(t.sent[0].altText, /確認刪除 1 筆/);
  assert.deepEqual(takes, [false, true]);
  void db;
});

test('皮可傳給朋友 through the secretary: an ask never sends by itself; its card\'s 取消 is answered', async () => {
  const { SHARE_PREFIX } = await import('../supabase/functions/_shared/aprico-sec-share.ts');
  const { tables, sent, payloads, deps } = setup();
  payloads.push({ ...pico({}, 'share'), share: { to: '小張', what: 'todo', day: '', time: '', title: '買便當' } });
  await secretaryGateway(msg('跟小張說買便當'), deps);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /還沒有串接/);
  assert.equal((tables.pico_inbox ?? []).length, 0);
  sent.length = 0;
  await secretaryGateway(postback(SHARE_PREFIX + 'cancel'), deps);
  assert.deepEqual(sent, [{ type: 'text', text: '好，不傳了 👌' }]);
});

test('「取消所有行程」 lists every 行程 from today for 確認刪除; an unclear ask is remembered so 「所有的」 carries on', async () => {
  const { allEventsCancel, withAskBack, ASK_BACK } = await import('../supabase/functions/_shared/aprico-sec-pico-act.ts');
  assert.equal(allEventsCancel('取消所有行程'), true);
  assert.equal(allEventsCancel('取消週三的會議'), false);
  const { tables, sent, payloads, deps } = setup();
  tables.pico_users[0].pico_until = null;
  payloads.push(pico({ op: 'delete' })); // the AI found nothing to go by
  await secretaryGateway(msg('取消所有行程'), deps);
  assert.match(sent[0].altText, /確認刪除 3 筆/); // 12/7, 12/9, 12/14: today on, only mine
  assert.ok(ev(tables, 2) && ev(tables, 4)); // nothing deleted before 確認
  // Unclear: 皮可 asks back and keeps what was said for 10 minutes.
  payloads.push(pico({ op: 'delete' }));
  await secretaryGateway(msg('取消那些東西'), deps);
  assert.equal(sent[1].text, ASK_BACK);
  assert.equal(tables.pico_users[0].pico_ask, '取消那些東西');
  assert.equal(await withAskBack(deps.db, U, '所有的', NOW + 60000), '取消那些東西（所有的）');
  assert.equal(tables.pico_users[0].pico_ask, null); // used once
  assert.equal(await withAskBack(deps.db, U, '所有的', NOW + 60000), '所有的');
});

test('清單挑幾筆: 「只收 1、3」「保留 2、5」 are read; anything else is not', async () => {
  const { pickAsk, pickIds } = await import('../supabase/functions/_shared/aprico-sec-pick.ts');
  assert.deepEqual(pickAsk('只收 1、3'), { mode: 'only', nums: [1, 3] });
  assert.deepEqual(pickAsk('保留 2、5'), { mode: 'keep', nums: [2, 5] });
  assert.deepEqual(pickAsk('2,5 保留'), { mode: 'keep', nums: [2, 5] });
  assert.deepEqual(pickAsk('第1和第3筆就好'), { mode: 'only', nums: [1, 3] });
  assert.deepEqual(pickAsk('只刪3'), { mode: 'only', nums: [3] });
  assert.deepEqual(pickAsk('4 6'), { mode: 'only', nums: [4, 6] });
  for (const t of ['明天三點開會', '保留', '所有的', '收到', '12/25 開會', '只收週三的']) assert.equal(pickAsk(t), null, t);
  assert.deepEqual(pickIds([11, 12, 13, 14], { mode: 'keep', nums: [2, 4, 9] }), [11, 13]);
  assert.deepEqual(pickIds([11, 12, 13, 14], { mode: 'only', nums: [3, 1] }), [11, 13]);
});

test('清單挑幾筆: the 收進庫存 card is numbered; 「保留 2、5」 gives a new card without them; only those move', async () => {
  const { tables, sent, deps } = setup();
  tables.pico_events.push(
    ...['確保清潔', '12/19醒獅團取消', '確認人數', '上架影片', '上架591'].map((title, i) => ({ id: 50 + i, line_user_id: U, kind: 'todo', archived: false, day: '2026-12-01', time: '', title })),
    { id: 70, line_user_id: V, kind: 'todo', archived: false, day: '2026-12-01', time: '', title: '別人的' },
  );
  await secretaryGateway(msg('取消所有待辦與任務'), deps);
  const first = JSON.stringify(sent[0]);
  assert.match(first, /1\. ✅ 確保清潔/);
  assert.match(first, /5\. ✅ 上架591/);
  assert.match(first, /保留 2、5/);
  await secretaryGateway(msg('保留 2、5'), deps);
  const second = sent[1];
  assert.match(second.altText, /3 筆待辦/);
  assert.doesNotMatch(JSON.stringify(second), /醒獅團取消|上架591/);
  assert.equal(tables.pico_events.filter((r) => r.archived).length, 0); // nothing moved yet
  const ok = second.contents.footer.contents[0].action.data;
  await secretaryGateway({ type: 'postback', replyToken: 'r', source: { type: 'user', userId: U }, postback: { data: ok } }, deps);
  assert.deepEqual(tables.pico_events.filter((r) => r.archived).map((r) => r.title), ['確保清潔', '確認人數', '上架影片']);
  assert.equal(tables.pico_events.find((r) => r.id === 70).archived, false);
});

test('清單挑幾筆: the delete card is numbered too; 「只刪 3」 keeps the rest; a number with no card is a normal message', async () => {
  const { tables, sent, payloads, deps } = setup();
  tables.pico_users[0].pico_until = null;
  payloads.push(pico({ op: 'delete' }));
  await secretaryGateway(msg('取消所有行程'), deps);
  assert.match(JSON.stringify(sent[0]), /1\. 醒獅團練習/);
  assert.match(JSON.stringify(sent[0]), /3\. 週會/); // the fake keeps table order: 12/7, 12/14, 12/9
  await secretaryGateway(msg('只刪 3'), deps);
  assert.match(sent[1].altText, /確認刪除 1 筆/);
  assert.match(JSON.stringify(sent[1].contents.body), /週會/);
  const ok = sent[1].contents.footer.contents[1].action.data;
  await secretaryGateway({ type: 'postback', replyToken: 'r', source: { type: 'user', userId: U }, postback: { data: ok } }, deps);
  assert.equal(ev(tables, 4), undefined);
  assert.ok(ev(tables, 2) && ev(tables, 3));
  // After 30 minutes the numbers mean nothing special.
  tables.pico_users[0].pico_pick_until = '2026-12-05T10:00:00Z';
  const { lastPick } = await import('../supabase/functions/_shared/aprico-sec-pick.ts');
  assert.equal(await lastPick(deps.db, U, NOW), null);
});

test('照片後把對話記進挑戰：每一句都回確認卡，不走聊天、不存成待整理；其他追問照舊', async () => {
  const { tables, payloads, deps, sent } = setup();
  const CH = '11111111-2222-3333-4444-555555555555';
  tables.lm_challenge_members = [{ challenge_id: CH, member_id: U, role: 'owner', status: 'accepted' }];
  tables.lm_challenges = [{ id: CH, goal: '每天跟五位朋友打招呼', metric_name: '打招呼人數', metric_unit: '人', daily_target: 5, direction: 'up', start_date: '2026-12-05', end_date: '2026-12-11', status: 'active' }];
  Object.assign(tables.pico_users[0], { pico_photo: '手機聊天列表的截圖。', pico_photo_until: '2026-12-05T11:50:00Z' });
  const say = async (text: string, ...ais: any[]) => {
    payloads.push(...ais);
    sent.length = 0;
    await secretaryGateway(msg(text), deps);
    assert.equal(payloads.length, 0, `${text}：AI 次數`);
    return [...sent];
  };
  const no = { match: -1, value: 0 };
  const card = `lm_ch=ak:${CH}:5:${U}`;
  for (const [text, ...ais] of [['這張能放到挑戰嗎？', no], ['記進去'], ['我的挑戰是每天問候五位 這就是五位', { match: 0, value: 5 }], ['幫我記到挑戰裡', no]] as [string, ...any[]][]) {
    const out = await say(text, ...ais);
    assert.equal(out.length, 1, text);
    assert.equal(buttons(out[0])[0].data, card, text);
  }
  assert.equal((tables.pico_messages ?? []).length, 0);
  assert.equal((tables.lm_challenge_checkins ?? []).length, 0);
  // 照片追問照舊走聊天，帶著照片
  const chat = await say('這是什麼畫面？', { ...pico({}, 'chat'), reply: '是聊天列表喔！' });
  assert.match(JSON.stringify(chat), /是聊天列表喔/);
  // 平常話裡的數字照舊：聊天回覆後面多一張卡
  tables.pico_users[0].pico_photo_until = null;
  deps.fetcher = async (_u: any, init: any) => ai([JSON.parse(init.body).system.startsWith('You read one LINE message') ? { match: 0, value: 4 } : { ...pico({}, 'chat'), reply: '好棒！' }])();
  const both = await say('今天跟四個人打招呼了');
  assert.equal(both.length, 2);
  assert.equal(buttons(both[1])[0].data, `lm_ch=ak:${CH}:4:${U}`);
});

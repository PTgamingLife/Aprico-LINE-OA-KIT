import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { secSettings } from '../supabase/functions/_shared/aprico-sec-model.ts';
import { obDueAt, obPack, obProposalId, obSlots } from '../supabase/functions/_shared/aprico-ob-model.ts';
import { obQueue } from '../supabase/functions/_shared/aprico-ob.ts';
import { secTick } from '../supabase/functions/_shared/aprico-sec-tick.ts';
import { propose, picoCard } from '../supabase/functions/_shared/pico-mcp-write.ts';

const U = 'U' + 'a'.repeat(32); // 會員：早 08:00、待辦 09:30、晚 21:00
const F = 'U' + 'f'.repeat(32); // 免費朋友：沒有設定（預設 07:00／21:00）

function tickDb(tables: Record<string, any[]>) {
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
      insert: (v: any[]) => {
        const added = v.map((r) => ({ archived: false, id: nextId++, created_at: new Date(clock.now).toISOString(), ...r }));
        (tables[table] ??= []).push(...added);
        const res = { data: added.map((r) => ({ id: r.id })), error: null };
        return { select: async () => res, then: (ok: any) => ok(res) };
      },
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      gt: () => q,
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (ok: any) => {
        const hit = rows();
        if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
        if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
        return ok({ data: hit, count: hit.length, error: null });
      },
    };
    return q;
  };
  return { from };
}
const clock = { now: 0 };

/** One sec-tick at a Taipei time; returns what was pushed to whom. */
async function tickAt(tables: Record<string, any[]>, taipei: string) {
  const tick = createHash('sha256').update(taipei).digest('hex');
  tables.pico_ticks = [{ token_hash: createHash('sha256').update(tick).digest('hex') }];
  clock.now = Date.parse(taipei + '+08:00') + 2000;
  const pushed: [string, any[]][] = [];
  const res = await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': tick } }), tickDb(tables), 'k', async (to, m) => void pushed.push([to, m]), clock.now);
  assert.equal(res.status, 200);
  return pushed;
}
function world() {
  return {
    line_oa_kit_subscriptions: [{ line_subject: U, status: 'active', paid_until: '2027-01-01' }],
    line_oa_kit_runtime_keys: [],
    pico_users: [{ line_user_id: U, settings: { remind: true, organize: '22:00', cal: { morning: { on: true, time: '08:00' }, night: { on: true, time: '21:00' } }, todo: { morning: { on: true, time: '09:30' } } } }],
    pico_messages: [],
    pico_events: [
      { line_user_id: U, kind: 'event', day: '2026-12-21', time: '10:00', title: '客戶會議', archived: false },
      { line_user_id: U, kind: 'remind', day: '2026-12-01', time: '13:00', title: '吃藥', archived: false },
    ],
    pico_rules: [{ version: 2 }],
    pico_proposals: [],
    pico_memories: [],
    pico_reports: [],
    ob_queue: [],
  } as Record<string, any[]>;
}

test('ob 時間：預設 07:00／21:00；早上取兩個時間較早有開的那個；都關掉也照時間送佇列', () => {
  assert.deepEqual(obSlots(secSettings(null)), { ob_morning: '07:00', ob_night: '21:00' });
  const mine = secSettings({ cal: { morning: { on: true, time: '08:00' } }, todo: { morning: { on: true, time: '09:30' } } });
  assert.deepEqual(obSlots(mine), { ob_morning: '08:00', ob_night: '21:00' });
  const off = secSettings({ cal: { morning: { on: false, time: '06:30' }, night: { on: false, time: '22:30' } }, todo: { morning: { on: false, time: '09:00' } } });
  assert.deepEqual(obSlots(off), { ob_morning: '06:30', ob_night: '22:30' });
  assert.deepEqual(['08:00', '09:30', '21:00', '21:30'].map((t) => obDueAt(mine, t)), [true, false, true, false]);
});

test('ob 合併：文字併成一則、卡片併成輪播、最多 5 則，放不下的留到下次', () => {
  const card = (n: number) => ({ id: n, messages: [picoCard(`🔌 Muse 想記住 ${n}`, '📊 報告 IG 現況', [{ label: '記住', data: `pico_prop:${n}:y`, main: true }, { label: '不要', data: `pico_prop:${n}:n` }])] });
  const a = obPack('🌙 明天的行程：\n10:00 客戶會議', [card(1), card(2), { id: 3, messages: [{ type: 'text', text: '🗂️ 秘書幫你整理好了' }] }]);
  assert.deepEqual(a.used, [1, 2, 3]);
  assert.equal(a.messages.length, 2);
  assert.match(a.messages[0].text, /明天的行程[\s\S]*秘書幫你整理好了/);
  assert.equal(a.messages[1].contents.type, 'carousel');
  assert.equal(a.messages[1].contents.contents.length, 2);
  assert.equal(obProposalId(card(7).messages), 7);
  // 按鈕範本（挑戰邀請）各一則：早安＋4 張就滿 5 則，第 5 張下次送。
  const tpl = (n: number) => ({ id: n, messages: [{ type: 'template', altText: 'x', template: { type: 'buttons', text: `邀請 ${n}`, actions: [] } }] });
  const b = obPack('☀️ 早安', [1, 2, 3, 4, 5].map(tpl));
  assert.deepEqual(b.used, [1, 2, 3, 4]);
  assert.equal(b.messages.length, 5);
  assert.deepEqual(obPack('', []).messages, []);
});

test('外部 AI 15:00 送提議：不馬上推，21:00 跟明天行程一起送；已回覆的提議不再送', async () => {
  const tables = world();
  const db = tickDb(tables);
  clock.now = Date.parse('2026-12-20T15:00:00+08:00');
  const conn = { id: 9, line_user_id: U, app_name: 'Muse', scopes: ['agenda', 'memory'] };
  const r: any = await propose(db, obQueue(db, 'pico_mcp'), conn, { rules_version: 2, items: [{ op: 'create', kind: 'report', title: 'IG 現況', body: '粉絲 3200', highlights: ['粉絲 3200 人'] }] }, clock.now);
  assert.equal(r.status, 'pending');
  assert.match(r.note, /早上或晚上時間/);
  const r2: any = await propose(db, obQueue(db, 'pico_mcp'), conn, { rules_version: 2, items: [{ op: 'create', kind: 'todo', title: '回覆留言' }] }, clock.now);
  tables.pico_proposals.find((p) => p.id === r2.proposal).status = 'rejected'; // 使用者已經在別處回覆
  assert.equal(tables.ob_queue.length, 2);
  assert.deepEqual(await tickAt(tables, '2026-12-20T15:00:00'), []);
  assert.deepEqual(await tickAt(tables, '2026-12-20T20:30:00'), []);
  const at21 = await tickAt(tables, '2026-12-20T21:00:00');
  assert.equal(at21.length, 1);
  const [to, msgs] = at21[0];
  assert.equal(to, U);
  assert.match(msgs[0].text, /明天的行程：\n10:00 客戶會議/);
  assert.equal(msgs.length, 2);
  assert.match(JSON.stringify(msgs[1]), new RegExp(`pico_prop:${r.proposal}:y`));
  assert.doesNotMatch(JSON.stringify(msgs), new RegExp(`pico_prop:${r2.proposal}:`));
  assert.ok(tables.ob_queue.every((q) => q.sent_at));
  assert.equal(tables.ob_queue.find((q) => q.messages.some((m: any) => JSON.stringify(m).includes(`pico_prop:${r2.proposal}:`))).dropped, true);
});

test('一整天：外部 AI、挑戰、整理、續費隨時進來，每人最多兩次（定時提醒照時間另外送）', async () => {
  const tables = world();
  const db = tickDb(tables);
  const count = new Map<string, number>();
  let reminders = 0;
  const arrivals: Record<string, () => Promise<unknown>> = {
    '00:30': () => obQueue(db, 'lm_note')(F, [{ type: 'text', text: '挑戰「早睡」今天開始，第 1 天記得打卡。' }]),
    '03:00': () => obQueue(db, 'billing')(U, [{ type: 'text', text: '會員 3 天後到期' }]),
    '10:00': () => obQueue(db, 'pico_mcp')(U, [picoCard('🔌 Claude 想記住', '✅ 待辦 回信', [{ label: '記住', data: 'pico_prop:1:y', main: true }])]),
    '14:00': () => obQueue(db, 'lm_invite')(U, [{ type: 'template', altText: '邀請', template: { type: 'buttons', text: '小明邀請你', actions: [] } }]),
    '21:05': () => obQueue(db, 'pico_mcp')(U, [{ type: 'text', text: 'Muse 的 IG 報告' }]),
    '23:00': () => obQueue(db, 'lm_confirm')(F, [{ type: 'text', text: '請確認小明的打卡' }]),
  };
  tables.pico_proposals.push({ id: 1, status: 'pending' });
  const done = new Set<string>();
  for (let i = 0; i < 48; i++) {
    const hh = String(Math.floor(i / 2)).padStart(2, '0') + (i % 2 ? ':30' : ':00');
    for (const [t, add] of Object.entries(arrivals)) if (t <= hh && !done.has(t)) done.add(t), await add();
    for (const [to, m] of await tickAt(tables, `2026-12-20T${hh}:00`)) {
      if (m.length === 1 && /^⏰ 提醒你/.test(m[0].text ?? '')) reminders++;
      else count.set(to, (count.get(to) ?? 0) + 1);
    }
  }
  assert.ok((count.get(U) ?? 0) <= 2, `member got ${count.get(U)}`);
  assert.ok((count.get(F) ?? 0) <= 2, `friend got ${count.get(F)}`);
  assert.equal(count.get(U), 2); // 08:00 早安＋續費＋（10:00 前的都在）；21:00 明天行程＋提議卡＋邀請
  assert.equal(count.get(F), 1); // 07:00 開始通知；23:00 的確認等隔天 07:00
  assert.equal(reminders, 1); // 13:00 吃藥
  // 21:05 才進來的 Muse 報告和 23:00 的確認還在佇列，隔天早上送。
  assert.deepEqual(tables.ob_queue.filter((q) => !q.sent_at).map((q) => q.kind).sort(), ['lm_confirm', 'pico_mcp']);
  const next = await tickAt(tables, '2026-12-21T08:00:00');
  assert.equal(next.filter(([to]) => to === U).length, 1);
  assert.match(next.find(([to]) => to === U)![1][0].text, /Muse 的 IG 報告/);
});

test('推播紀錄：早安、晚上、定時提醒各記一筆（誰、哪種、這輪時段、成功與否），失敗記 ok=false，不存內容', async () => {
  const tables = world();
  tables.pico_events.push({ line_user_id: U, kind: 'event', day: '2026-12-22', time: '09:00', title: '週會', archived: false });
  const logs: any[] = [];
  const at = async (taipei: string, fail = false) => {
    const tick = createHash('sha256').update(taipei).digest('hex');
    tables.pico_ticks = [{ token_hash: createHash('sha256').update(tick).digest('hex') }];
    clock.now = Date.parse(taipei + '+08:00') + 2000;
    const db: any = { ...tickDb(tables), rpc: async (name: string, args: any) => (name === 'pico_push_log_add' && logs.push(...args.p_rows), { data: 1 }) };
    const push = async () => (fail ? new Response('', { status: 500 }) : new Response('{}'));
    await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': tick } }), db, 'k', push, clock.now);
  };
  await at('2026-12-21T08:00');
  await at('2026-12-21T13:00', true);
  await at('2026-12-21T21:00');
  assert.deepEqual(logs.map((l) => [l.line_user_id, l.kind, l.slot_at, l.ok]), [
    [U, 'morning', '2026-12-21T08:00:00+08:00', true],
    [U, 'remind', '2026-12-21T13:00:00+08:00', false],
    [U, 'night', '2026-12-21T21:00:00+08:00', true],
  ]);
  assert.ok(logs.every((l) => Object.keys(l).sort().join() === 'kind,line_user_id,ok,sent_at,slot_at'));
});

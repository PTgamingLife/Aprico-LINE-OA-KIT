import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanItems, MEMORY_CATEGORIES as WRITE_CATS, scrub, writeUntil } from '../supabase/functions/_shared/pico-mcp-write-model.ts';
import { MEMORY_CATEGORIES } from '../supabase/functions/_shared/aprico-sec-pico.ts';
import { propose, write, writeTick } from '../supabase/functions/_shared/pico-mcp-write.ts';
import { picoAppGateway } from '../supabase/functions/_shared/pico-mcp-line.ts';

const U = 'U' + 'a'.repeat(32);
const B = 'U' + 'b'.repeat(32);
const NOW = Date.parse('2026-12-15T04:00:00Z');

test('只留統計：@帳號、社群網址、Email、電話移除；數字、日期、百分比保留', () => {
  const t = scrub('粉絲 3,200 人（+12.5%），2026-12-15 最活躍 @amy.chen 留言最多 https://www.instagram.com/amy.chen/ 聯絡 amy@x.com 0912-345-678 或 +886 912 345 678');
  assert.match(t, /3,200 人（\+12\.5%），2026-12-15/);
  assert.ok(!/amy|0912|912 345/.test(t), t);
  assert.equal(t.match(/\[已移除\]/g)!.length, 5);
  assert.deepEqual([...WRITE_CATS], [...MEMORY_CATEGORIES]);
});

test('驗證：範圍、必填、L2 不能碰、一筆錯整批退回', () => {
  const all = ['agenda', 'memory'];
  assert.match((cleanItems([{ op: 'create', kind: 'event', title: 'x' }], all) as any).error, /第 1 筆：新增行程要有 day/);
  assert.match((cleanItems([{ op: 'create', kind: 'memory', fact: 'x' }], ['agenda']) as any).error, /沒有開放 memory/);
  assert.match((cleanItems([{ op: 'update', kind: 'memory', ref: 'e3', fact: 'x' }], all) as any).error, /ref（m 開頭）/);
  assert.match((cleanItems([{ op: 'create', kind: 'memory', fact: '我的密碼是 1234' }], all) as any).error, /密碼/);
  const ok = cleanItems([{ op: 'create', kind: 'memory', fact: '喜歡爬山', layer: 'L2' }, { op: 'create', kind: 'report', title: 'IG 現況', body: '粉絲 3200 @amy', highlights: ['互動率 4%', '週三晚上最好'] }], all) as any;
  assert.equal(ok.items[0].layer, 'L1');
  assert.equal(ok.items[1].body, '粉絲 3200 [已移除]');
  assert.match((cleanItems(Array(21).fill({ op: 'create', kind: 'todo', title: 'x' }), all) as any).error, /最多 20/);
  assert.equal(writeUntil(60, NOW), '2026-12-15T05:00:00.000Z');
  assert.equal(writeUntil('today', NOW), '2026-12-15T15:59:59.000Z');
  assert.equal(writeUntil(999, NOW), null);
});

function fakeDb(tables: Record<string, any[]>) {
  let nextId = 100;
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select', patch: any = null, head = false, lim = Infinity, inserted: any[] = [];
    const run = () => {
      if (mode === 'insert') return inserted;
      const hit = tables[table].filter((r) => where.every((w) => w(r))).slice(0, lim);
      if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
      if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
      return hit;
    };
    const q: any = {
      select: (_c?: string, o?: any) => ((head = !!o?.head), q),
      insert: (v: any[]) => ((mode = 'insert'), (inserted = v.map((r) => ({ id: nextId++, created_at: new Date(NOW).toISOString(), at: new Date(NOW).toISOString(), ...r }))), tables[table].push(...inserted), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      delete: () => ((mode = 'delete'), q),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      not: (k: string, _o: string, v: any) => (where.push((r) => (r[k] ?? null) !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      gt: (k: string, v: any) => (where.push((r) => r[k] > v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      order: () => q,
      limit: (n: number) => ((lim = n), q),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (ok: any, bad?: any) => Promise.resolve().then(() => { const hit = run(); return { data: head ? null : hit, count: hit.length, error: null }; }).then(ok, bad),
    };
    return q;
  };
  return { from };
}

test('提議 → LINE 卡片 →「記住」才寫入（只寫本人、按兩次不會重複）；「不要」不寫', async () => {
  const tables: Record<string, any[]> = { pico_rules: [{ version: 2 }], pico_events: [], pico_memories: [], pico_reports: [], pico_proposals: [] };
  const db = fakeDb(tables);
  const pushed: any[] = [];
  const push = async (to: string, m: any[]) => void pushed.push([to, m]);
  const conn = { id: 7, line_user_id: U, app_name: 'Claude', scopes: ['agenda', 'memory'] };
  assert.match((await propose(db, push, conn, { rules_version: 1, items: [{ op: 'create', kind: 'todo', title: 'x' }] }, NOW) as any).error, /規則已更新/);
  const r: any = await propose(db, push, conn, { rules_version: 2, items: [{ op: 'create', kind: 'report', title: 'IG 現況', body: '粉絲 3200', topic: 'IG', highlights: ['粉絲 3200 人', '週三晚上互動最好'] }] }, NOW);
  assert.equal(r.status, 'pending');
  assert.equal(tables.pico_reports.length, 0, 'nothing written before 記住');
  const card = pushed[0][1][0];
  assert.equal(pushed[0][0], U);
  const yes = card.contents.footer.contents[0].action.data;
  assert.equal(yes, `pico_prop:${r.proposal}:y`);

  const replies: any[] = [];
  const deps = { authenticated: true, db, reply: async (_t: string, m: any[]) => void replies.push(m[0]), now: () => NOW };
  const tap = (user: string, data: string) => picoAppGateway({ type: 'postback', replyToken: 'r', source: { type: 'user', userId: user }, postback: { data } }, deps);
  await tap(B, yes); // B cannot accept A's proposal
  assert.equal(tables.pico_reports.length, 0);
  assert.match(replies[0].contents.header.contents[0].text, /處理過了/);
  await tap(U, yes);
  assert.deepEqual(tables.pico_reports.map((x) => [x.line_user_id, x.title, x.source, x.connection_id, x.app_name]), [[U, 'IG 現況', 'app', 7, 'Claude']]);
  assert.deepEqual(tables.pico_memories.map((m) => [m.fact, m.topic, m.layer, m.source]), [['粉絲 3200 人', 'IG', 'L1', 'app'], ['週三晚上互動最好', 'IG', 'L1', 'app']]);
  await tap(U, yes); // twice: nothing more
  assert.equal(tables.pico_reports.length, 1);
  const r2: any = await propose(db, push, conn, { rules_version: 2, items: [{ op: 'create', kind: 'todo', title: '回覆留言' }] }, NOW);
  await tap(U, `pico_prop:${r2.proposal}:n`);
  assert.equal(tables.pico_events.length, 0);
  assert.equal(await tap(U, 'sec_edit:{}'), false, 'other postbacks are left alone');
});

test('限時寫入：沒開放不能寫；開放中直接寫並記錄；到期送摘要；全部復原（修改回到原本）', async () => {
  const tables: Record<string, any[]> = {
    pico_rules: [{ version: 2 }],
    pico_events: [{ id: 1, line_user_id: U, kind: 'event', day: '2026-12-20', time: '09:00', title: '看牙醫', archived: false }],
    pico_memories: [], pico_reports: [], pico_write_log: [],
    pico_connections: [{ id: 7, line_user_id: U, app_name: 'Claude', scopes: ['agenda'], write_until: null, write_started_at: null, write_count: 0, write_summary_sent_at: null }],
  };
  const db = fakeDb(tables);
  const pushed: any[] = [];
  const push = async (to: string, m: any[]) => void pushed.push([to, m]);
  const conn = () => tables.pico_connections[0];
  const items = [{ op: 'create', kind: 'event', day: '2026-12-21', time: '10:00', title: '拍短影音' }, { op: 'update', kind: 'event', ref: 'e1', time: '14:00' }];
  assert.match((await write(db, push, conn(), { rules_version: 2, items }, NOW) as any).error, /沒有開放寫入/);
  Object.assign(conn(), { write_until: new Date(NOW + 3600000).toISOString(), write_started_at: new Date(NOW - 60000).toISOString() });
  const w: any = await write(db, push, conn(), { rules_version: 2, items }, NOW);
  assert.equal(w.left, 18);
  assert.equal(tables.pico_events.find((e) => e.id === 1).time, '14:00');
  assert.equal(tables.pico_events.length, 2);
  assert.deepEqual(tables.pico_write_log.map((l) => [l.op, l.row_id]), [['insert', tables.pico_events[1].id], ['update', 1]]);
  assert.match((await write(db, push, conn(), { rules_version: 2, items: [{ op: 'create', kind: 'memory', fact: 'x' }] }, NOW) as any).error, /沒有開放 memory/);

  // Window ends: one summary with 全部復原.
  assert.equal(await writeTick(db, push, NOW + 2 * 3600000), 1);
  assert.equal(await writeTick(db, push, NOW + 2 * 3600000), 0, 'summary sent once');
  const card = pushed.at(-1)[1][0];
  assert.match(card.contents.body.contents[0].text, /新增 1 筆、修改 1 筆/);
  const undo = card.contents.footer.contents[0].action.data;
  const replies: any[] = [];
  const tap = (user: string) => picoAppGateway({ type: 'postback', replyToken: 'r', source: { type: 'user', userId: user }, postback: { data: undo } }, { authenticated: true, db, reply: async (_t: string, m: any[]) => void replies.push(m[0]), now: () => NOW + 3 * 3600000 });
  await tap(B);
  assert.equal(tables.pico_events.length, 2, 'B cannot undo A');
  await tap(U);
  assert.deepEqual(tables.pico_events.map((e) => [e.id, e.time]), [[1, '09:00']]);
  assert.match(replies.at(-1).contents.body.contents[0].text, /撤銷了 2 筆/);
});

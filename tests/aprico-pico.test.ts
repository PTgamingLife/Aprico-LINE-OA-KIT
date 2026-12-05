import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanMemories, picoCharge, picoCounts } from '../supabase/functions/_shared/aprico-sec-pico.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { TIRED } from '../supabase/functions/_shared/aprico-sec-model.ts';
import { memberAction } from '../supabase/functions/_shared/aprico-member.ts';

const U = 'U' + 'a'.repeat(32);
const respond = (data: unknown, status = 200) => Response.json(data, { status });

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
    if (name === 'line_oa_kit_sec_take') return { data: take() };
    if (name === 'line_oa_kit_sec_user') {
      if (!tables.line_oa_kit_sec_users.some((u) => u.line_user_id === args.p_user)) tables.line_oa_kit_sec_users.push({ line_user_id: args.p_user, settings: {} });
      return { data: tables.line_oa_kit_sec_users.find((u) => u.line_user_id === args.p_user) };
    }
    return { data: null };
  };
  return { db: { from, rpc }, calls };
}
const ai = (payloads: any[]) => async () =>
  new Response(JSON.stringify({ model: 'm', id: 'm', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(payloads.shift()) }] }));
const msg = (text: string) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', text } });

test('皮可 memories: a known category, short, nothing secret; a repeat points at a known fact', () => {
  const known = [{ id: 7, category: '興趣', topic: '爬山', fact: '喜歡爬山' }];
  const out = cleanMemories(
    [
      { category: '興趣', topic: '爬山', fact: '週末常去爬山', same: 7 },
      { category: '工作', topic: '密碼', fact: '公司密碼是 abc', same: 0 },
      { category: '八卦', topic: 'x', fact: 'y', same: 0 },
      { category: '學習', topic: '考試準備中的主題名稱很長', fact: '在準備多益', same: 99 },
    ],
    known,
  );
  assert.deepEqual(out, [
    { category: '興趣', topic: '爬山', fact: '週末常去爬山', same: 7 },
    { category: '學習', topic: '考試準備中的主題名稱很長', fact: '在準備多益', same: 0 },
  ]);
});

test('each message in the window counts 0.2: the 1st, 6th, 11th count as one', async () => {
  assert.deepEqual([0, 1, 4, 5, 6, 10].map(picoCounts), [true, false, false, true, false, true]);
  const { db } = fakeDb({ line_oa_kit_sec_users: [{ line_user_id: U, pico_units: 3 }] }, () => null);
  let committed = 0;
  const take = await picoCharge(db, U, 3, Date.parse('2026-12-04T04:00:00Z'), async () => (committed++, { kind: 'member' }))();
  assert.equal(committed, 0);
  assert.deepEqual(take, { kind: 'pico' });
  assert.equal(db.from('line_oa_kit_sec_users') && (await db.from('line_oa_kit_sec_users').select().eq('line_user_id', U).maybeSingle()).data.pico_units, 4);
});

test('皮可聊天模式: small talk is answered and remembered; a record is kept; 6 messages count as 2', async () => {
  const tables: Record<string, any[]> = { line_oa_kit_sec_users: [], line_oa_kit_sec_memories: [], line_oa_kit_sec_messages: [], line_oa_kit_sec_events: [], line_oa_kit_runtime_keys: [] };
  const { db, calls } = fakeDb(tables, () => ({ allowed: true, kind: 'member', left: 18, used: 2 }));
  const sent: any[] = [];
  let now = Date.parse('2026-12-04T04:00:00Z');
  const payloads: any[] = [];
  const deps = () => ({ authenticated: true, db, aiKey: 'k', fetcher: ai(payloads), now: () => now, reply: async (_t: string, m: any[]) => void sent.push(...m) });
  // Outside the window, small talk is just kept (no AI sorting).
  await secretaryGateway(msg('皮可'), deps());
  assert.ok(Date.parse(tables.line_oa_kit_sec_users[0].pico_until) > now);
  const chat = { type: 'chat', reply: '爬山好棒！記得帶水 💪', memories: [{ category: '興趣', topic: '爬山', fact: '喜歡爬山', same: 0 }] };
  payloads.push(chat);
  sent.length = 0;
  await secretaryGateway(msg('我最近好喜歡爬山'), deps());
  assert.deepEqual(sent, [{ type: 'text', text: '爬山好棒！記得帶水 💪' }]);
  assert.deepEqual(tables.line_oa_kit_sec_memories.map((m) => [m.category, m.topic, m.fact]), [['興趣', '爬山', '喜歡爬山']]);
  // The same thing again: the star gets stronger instead of a new one.
  const id = tables.line_oa_kit_sec_memories[0].id;
  payloads.push({ ...chat, memories: [{ category: '興趣', topic: '爬山', fact: '又去爬山了', same: id }] });
  await secretaryGateway(msg('今天又去爬山'), deps());
  assert.equal(tables.line_oa_kit_sec_memories.length, 1);
  assert.equal(tables.line_oa_kit_sec_memories[0].weight, 2);
  // A record in the window goes the usual way (kept for 整理時間).
  payloads.push({ type: 'record', reply: '', memories: [] });
  sent.length = 0;
  await secretaryGateway(msg('明天九點看牙醫'), deps());
  assert.deepEqual(tables.line_oa_kit_sec_messages.map((m) => m.text), ['明天九點看牙醫']);
  assert.match(JSON.stringify(sent), /我記下了/);
  for (let i = 0; i < 3; i++) payloads.push(chat), await secretaryGateway(msg('哈哈'), deps());
  // 6 messages in the window: the 1st and the 6th counted.
  assert.equal(calls.filter((c) => c[0] === 'line_oa_kit_sec_take' && c[1].p_commit).length, 2);
  // 5 minutes after the last message the window is closed: back to the usual way, no AI.
  now += 6 * 60000;
  sent.length = 0;
  await secretaryGateway(msg('哈哈'), deps());
  assert.match(JSON.stringify(sent), /我記下了/);
  assert.equal(payloads.length, 0);
});

test('皮可聊天模式: when the allowance is used up, the prepaid messages of the window still work', async () => {
  const tables: Record<string, any[]> = { line_oa_kit_sec_users: [{ line_user_id: U, settings: {}, pico_until: '2026-12-04T04:03:00Z', pico_units: 2 }], line_oa_kit_sec_memories: [], line_oa_kit_runtime_keys: [] };
  const { db } = fakeDb(tables, () => ({ allowed: false, kind: 'member', left: 0, used: 20 }));
  const sent: any[] = [];
  const payloads: any[] = [{ type: 'chat', reply: '加油！', memories: [] }];
  const deps = { authenticated: true, db, aiKey: 'k', fetcher: ai(payloads), now: () => Date.parse('2026-12-04T04:00:00Z'), reply: async (_t: string, m: any[]) => void sent.push(...m) };
  await secretaryGateway(msg('好累喔'), deps);
  assert.deepEqual(sent, [{ type: 'text', text: '加油！' }]);
  tables.line_oa_kit_sec_users[0].pico_units = 5; // the next one would count: refused
  sent.length = 0;
  await secretaryGateway(msg('好累喔'), deps);
  assert.match(JSON.stringify(sent), /今天的 20 則用完了/);
  assert.ok(TIRED.some((t) => sent[0].text.includes(t)));
});

test('皮可記得的事: the friend sees only their own, and can forget one or a whole topic', async () => {
  const V = 'U' + 'b'.repeat(32);
  const tables: Record<string, any[]> = {
    line_oa_kit_sec_memories: [
      { id: 1, line_user_id: U, category: '興趣', topic: '爬山', fact: '喜歡爬山', weight: 3 },
      { id: 2, line_user_id: U, category: '興趣', topic: '爬山', fact: '想去玉山', weight: 1 },
      { id: 3, line_user_id: U, category: '工作', topic: '專案', fact: '在做新網站', weight: 1 },
      { id: 4, line_user_id: V, category: '工作', topic: '專案', fact: '別人的', weight: 1 },
    ],
  };
  const { db } = fakeDb(tables, () => null);
  const list = await (await memberAction({ action: 'sec_memories' }, db, U, respond)).json();
  assert.deepEqual(list.memories.map((m: any) => m.id).sort(), [1, 2, 3]);
  await memberAction({ action: 'sec_forget', id: 4 }, db, U, respond); // not theirs: nothing
  assert.equal(tables.line_oa_kit_sec_memories.length, 4);
  await memberAction({ action: 'sec_forget', id: 3 }, db, U, respond);
  const left = await (await memberAction({ action: 'sec_forget', category: '興趣', topic: '爬山' }, db, U, respond)).json();
  assert.deepEqual(left.memories, []);
  assert.deepEqual(tables.line_oa_kit_sec_memories.map((m) => m.id), [4]);
  assert.equal((await memberAction({ action: 'sec_forget' }, db, U, respond)).status, 400);
});

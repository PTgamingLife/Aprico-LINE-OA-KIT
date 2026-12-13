import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanBrain, cleanSources, entityRows, queryTerms, recallInput, usageUsd, withBrain } from '../supabase/functions/_shared/pico-brain-model.ts';
import { brainAsk } from '../supabase/functions/_shared/aprico-sec-brain.ts';
import { PICO_SCHEMA } from '../supabase/functions/_shared/aprico-sec-pico.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { catchUp, EMBED_MODEL, openaiBrain } from '../supabase/functions/_shared/pico-brain.ts';

const U = 'U' + 'a'.repeat(32);

test('全文關鍵詞：中文二字詞、略過太常見的組合、英數整個字', () => {
  assert.deepEqual(queryTerms('我跟小張下週在哪裡開會？'), ['跟小', '小張', '張下', '下週', '週在', '哪裡', '裡開', '開會']);
  assert.deepEqual(queryTerms('什麼時候 LINE OA'), ['麼時', '時候', 'line', 'oa']);
  assert.equal(queryTerms('一'.repeat(300)).length, 0);
});

test('AI 抽出的實體：已知類型、沒有機密、關係只連本次的實體', () => {
  const b = cleanBrain({
    entities: [
      { kind: 'person', name: '小張', aliases: ['張經理', '密碼123'], in: ['和小張開會'] },
      { kind: 'place', name: '信義區', aliases: [], in: [] },
      { kind: 'money', name: '500元', aliases: [], in: [] },
      { kind: 'person', name: '身分證 A123456789', aliases: [], in: [] },
    ],
    links: [{ a: '張經理', b: '信義區', label: '在' }, { a: '小張', b: '老王', label: '同事' }],
  });
  assert.deepEqual(b.entities.map((e) => e.name), ['小張', '信義區']);
  assert.deepEqual(b.entities[0].aliases, ['張經理']);
  assert.deepEqual(b.links, [{ a: '張經理', b: '信義區', label: '在' }]);
  const rows = entityRows(b, [{ kind: 'event', id: 5, title: '和小張開會' }, { kind: 'event', id: 6, title: '看牙醫' }], [{ kind: 'message', id: 9, title: 'x' }]);
  assert.deepEqual(rows[0].refs, [{ kind: 'event', id: 5 }, { kind: 'message', id: 9 }]);
  assert.deepEqual(rows[1].refs, [{ kind: 'message', id: 9 }]);
});

test('沒有大腦時請求和原本一模一樣；有大腦時加 brain 欄位與背景', () => {
  const base = { instructions: 'I', input: { a: 1 }, schema: PICO_SCHEMA };
  assert.deepEqual(brainAsk(base, false, null), { instructions: 'I', input: '{"a":1}', schema: PICO_SCHEMA });
  const rec = { items: [{ ref: 'e1', text: '看牙醫' }], profile: null, known: ['小張'] };
  const on = brainAsk(base, true, rec);
  assert.deepEqual(on.schema.required.slice(-2), ['brain', 'sources']);
  assert.deepEqual(JSON.parse(on.input).brain, { known: ['小張'], items: rec.items, profile: null });
  assert.deepEqual(withBrain(PICO_SCHEMA).required.slice(-1), ['brain']);
  assert.deepEqual(cleanSources(['e1', 'e9', 'e1'], rec.items), ['e1']);
  assert.equal(usageUsd({ input_tokens: 1000, output_tokens: 100 }), 0.003);
  assert.deepEqual(recallInput([{ ref: 'm2', body: '興趣／爬山：喜歡爬山' }], { people: [{ name: '小張', n: 3 }], topics: [], hours: {}, recent: [] }), {
    items: [{ ref: 'm2', text: '興趣／爬山：喜歡爬山' }],
    profile: { people: ['小張'], topics: [], hours: {}, recent: [] },
  });
});

// A fake database: tables are arrays and filters are applied for real.
function fakeDb(tables: Record<string, any[]>) {
  const calls: any[] = [];
  let nextId = 100;
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select', patch: any = null, head = false, lim = Infinity;
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: (_c?: string, o?: any) => ((head = !!o?.head), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      insert: (v: any[]) => {
        tables[table].push(...v.map((r) => ({ id: nextId++, weight: 1, brain_at: null, embedding: null, ...r })));
        return { error: null, then: (ok: any, bad?: any) => Promise.resolve({ error: null }).then(ok, bad) };
      },
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      not: (k: string, _op: string, v: any) => (where.push((r) => (r[k] ?? null) !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      order: () => q,
      limit: (n: number) => ((lim = n), q),
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok: any) => {
        const hit = rows().slice(0, lim);
        if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
        return ok({ data: head ? null : hit, count: hit.length, error: null });
      },
    };
    return q;
  };
  const rpc = async (name: string, args: any) => {
    calls.push([name, args]);
    if (name === 'pico_take') return { data: { allowed: true, kind: 'member', left: 18, used: 2 } };
    if (name === 'pico_recall') return { data: [{ ref: 'e1', body: '行程 2026-12-20 和小張開會' }, { ref: 'm2', body: '興趣／爬山：喜歡爬山' }] };
    return { data: null };
  };
  return { db: { from, rpc }, calls };
}

test('皮可聊天＋大腦：回覆前查大腦、同一次 AI 呼叫抽實體、存關係、記用量與來源', async () => {
  const tables: Record<string, any[]> = {
    pico_users: [{ line_user_id: U, settings: {}, pico_until: '2026-12-04T04:03:00Z', pico_units: 1 }],
    pico_memories: [], pico_entities: [{ line_user_id: U, name: '小張', mentions: 3 }], pico_profile: [], line_oa_kit_runtime_keys: [],
  };
  const { db, calls } = fakeDb(tables);
  const bodies: any[] = [];
  const fetcher = async (_u: any, init: any) => {
    bodies.push(JSON.parse(init.body));
    const out = {
      type: 'chat', reply: '和小張開會加油！', command: 'none', memories: [{ category: '人際', topic: '同事', fact: '小張是同事', same: 0 }],
      brain: { entities: [{ kind: 'person', name: '小張', aliases: [], in: ['小張是同事'] }], links: [] }, sources: ['e1', 'zz'],
    };
    return new Response(JSON.stringify({ model: 'claude-x', stop_reason: 'end_turn', usage: { input_tokens: 1200, output_tokens: 150 }, content: [{ type: 'text', text: JSON.stringify(out) }] }));
  };
  const embedded: string[] = [];
  const brain = { embed: async (t: string[]) => (embedded.push(...t), t.map(() => [0.1, 0.2])) };
  const sent: any[] = [];
  await secretaryGateway(
    { type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', text: '明天要跟小張開會' } },
    { authenticated: true, db, aiKey: 'k', fetcher: fetcher as any, now: () => Date.parse('2026-12-04T04:00:00Z'), reply: async (_t: string, m: any[]) => void sent.push(...m), brain },
  );
  assert.deepEqual(sent, [{ type: 'text', text: '和小張開會加油！' }]);
  const rec = calls.find((c) => c[0] === 'pico_recall')[1];
  assert.equal(rec.p_user, U);
  assert.ok(rec.p_terms.includes('小張'));
  assert.equal(rec.p_embedding, '[0.1,0.2]');
  // One AI call: the background went in, brain + sources were asked for.
  assert.equal(bodies.length, 1);
  const input = JSON.parse(bodies[0].messages[0].content);
  assert.deepEqual(input.brain.items.map((i: any) => i.ref), ['e1', 'm2']);
  assert.deepEqual(input.brain.known, ['小張']);
  assert.ok(bodies[0].output_config.format.schema.required.includes('sources'));
  // Saved: the entity is linked to the new memory; the memory is marked and embedded; usage logged.
  const save = calls.find((c) => c[0] === 'pico_brain_save')[1];
  const mem = tables.pico_memories[0];
  assert.deepEqual(save.p_entities, [{ kind: 'person', name: '小張', aliases: [], refs: [{ kind: 'memory', id: mem.id }] }]);
  assert.ok(mem.brain_at);
  assert.equal(mem.embedding, '[0.1,0.2]');
  assert.deepEqual(embedded.slice(-1), ['同事 小張是同事']);
  assert.deepEqual(
    tables.pico_ai_usage.map((u) => [u.purpose, u.input_tokens, u.output_tokens, u.recalled, u.sources]),
    [['chat', 1200, 150, 2, ['e1']]],
  );
});

test('補抽：一次一位使用者、標記已抽過、一天有上限', async () => {
  const tables: Record<string, any[]> = {
    pico_events: [
      { id: 1, line_user_id: U, title: '和小張開會', location: '信義區', note: '', brain_at: null, embedding: null },
      { id: 2, line_user_id: U, title: '看牙醫', location: '', note: '', brain_at: null, embedding: null },
    ],
    pico_memories: [], pico_messages: [], pico_entities: [], pico_ai_usage: [],
  };
  const { db, calls } = fakeDb(tables);
  const fetcher = async () =>
    new Response(JSON.stringify({ model: 'm', stop_reason: 'end_turn', usage: { input_tokens: 500, output_tokens: 300 }, content: [{ type: 'text', text: JSON.stringify({ brain: { entities: [{ kind: 'person', name: '小張', aliases: [], in: ['和小張開會 信義區'] }], links: [] } }) }] }));
  const n = await catchUp(db, 'k', { embed: async (t) => t.map(() => [1]) }, Date.parse('2026-12-04T04:00:00Z'), fetcher as any);
  assert.equal(n, 2);
  assert.ok(tables.pico_events.every((e) => e.brain_at && e.embedding));
  assert.deepEqual(calls.find((c) => c[0] === 'pico_brain_save')[1].p_entities[0].refs, [{ kind: 'event', id: 1 }]);
  assert.equal(tables.pico_ai_usage[0].purpose, 'backfill');
  // Nothing left: no AI call.
  assert.equal(await catchUp(db, 'k', { embed: async (t) => t.map(() => [1]) }, Date.parse('2026-12-04T04:30:00Z'), fetcher as any), 0);
  // Everything extracted but a vector missing: only vectors are filled, no AI call.
  tables.pico_events[0].embedding = null;
  let calls2 = 0;
  assert.equal(await catchUp(db, 'k', { embed: async (t) => t.map(() => [2]) }, Date.parse('2026-12-04T04:40:00Z'), (async () => (calls2++, new Response('{}'))) as any), 0);
  assert.equal(calls2, 0);
  assert.equal(tables.pico_events[0].embedding, '[2]');
  // Daily cap: 60 backfill calls today → nothing more, even with rows waiting.
  tables.pico_events.push({ id: 3, line_user_id: U, title: '游泳', location: '', note: '', brain_at: null, embedding: null });
  for (let i = 0; i < 60; i++) tables.pico_ai_usage.push({ purpose: 'backfill', at: '2026-12-04T03:00:00.000Z' });
  assert.equal(await catchUp(db, 'k', { embed: async (t) => t.map(() => [1]) }, Date.parse('2026-12-04T05:00:00Z'), fetcher as any), 0);
  assert.equal(tables.pico_events[2].brain_at, null);
});

test('OpenAI 向量：一次一批、依 index 對回、空字串與失敗回 null、記錄失敗不影響', async () => {
  const seen: any[] = [];
  const logged: number[] = [];
  const fetcher = async (url: any, init: any) => {
    seen.push([String(url), JSON.parse(init.body), init.headers.Authorization]);
    return Response.json({ data: [{ index: 1, embedding: [0.2] }, { index: 0, embedding: [0.1] }, { index: 2, embedding: [0.3] }], usage: { total_tokens: 12 } });
  };
  const brain = openaiBrain('sk-test', fetcher as any, async (n) => void logged.push(n));
  assert.deepEqual(await brain.embed(['看牙醫', '開會', '']), [[0.1], [0.2], null]);
  assert.deepEqual(seen[0], ['https://api.openai.com/v1/embeddings', { model: EMBED_MODEL, input: ['看牙醫', '開會', ' '] }, 'Bearer sk-test']);
  assert.deepEqual(logged, [12]);
  const broken = openaiBrain('sk-test', fetcher as any, () => { throw Error('no db'); });
  assert.deepEqual(await broken.embed(['a']), [[0.1]]);
  assert.deepEqual(await openaiBrain('', fetcher as any).embed(['a']), [null]);
  assert.deepEqual(await openaiBrain('k', (async () => new Response('no', { status: 429 })) as any).embed(['a', 'b']), [null, null]);
});

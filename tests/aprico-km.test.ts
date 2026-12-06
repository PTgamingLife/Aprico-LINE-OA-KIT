import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kmAction } from '../supabase/functions/_shared/aprico-km.ts';
import { KM_SUMMARY_ASK, kmIsSunday, kmThemeOf } from '../supabase/functions/_shared/aprico-km-model.ts';

const U = 'U' + 'a'.repeat(32);
const V = 'U' + 'b'.repeat(32);
// A fake database: tables are arrays and filters are applied for real.
function fakeDb(tables: Record<string, any[]>) {
  let nextId = 100;
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select', patch: any = null;
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      insert: async (v: any[]) => (tables[table].push(...v.map((r) => ({ id: nextId++, summary: '', status: 'open', ...r }))), { error: null }),
      upsert: async (v: any[]) => {
        for (const r of v) {
          const old = tables[table].find((x) => x.line_user_id === r.line_user_id);
          if (old) Object.assign(old, r);
          else tables[table].push({ ...r });
        }
        return { error: null };
      },
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      lt: (k: string, v: any) => (where.push((r) => r[k] < v), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok: any) => {
        const hit = rows();
        if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
        return ok({ data: hit, error: null });
      },
    };
    return q;
  };
  return { from };
}
const respond = (data: unknown, status = 200) => ({ data, status }) as any;
const paid = (who = U) => ({ line_oa_kit_subscriptions: [{ line_subject: who, status: 'active', paid_until: '2027-12-31' }] });
// 2026-12-08 is a Tuesday (Taipei).
const TUE = Date.parse('2026-12-08T02:00:00Z');
const aiSays = (outs: any[]) => {
  const calls: any[] = [];
  const fetcher = (async (_u: string, init: any) => {
    calls.push(JSON.parse(init.body));
    const out = outs.shift();
    return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }], usage: {} }), { status: 200 });
  }) as any;
  return { fetcher, calls };
};

test('themes take turns every week from 自我優勢; Sunday is a rest day', () => {
  assert.equal(kmThemeOf('2026-12-06').name, '自我優勢');
  assert.equal(kmThemeOf('2026-12-07').name, '財富實踐');
  assert.equal(kmThemeOf('2026-12-14').name, '人際互利');
  assert.equal(kmThemeOf('2026-12-21').name, '自我優勢');
  assert.ok(kmIsSunday('2026-12-06') && !kmIsSunday('2026-12-07'));
});

test('專注訓練 is for paid members; the save is only the member\'s own', async () => {
  const tables: any = paid();
  const db = fakeDb(tables);
  assert.equal((await kmAction({ action: 'km_home' }, db, V, respond, 'k', TUE)).status, 403);
  assert.equal((await kmAction({ action: 'fq_save', state: { fq_saved_at: 1 } }, db, U, respond, 'k', TUE)).status, 200);
  assert.equal((await kmAction({ action: 'fq_save', state: [1] }, db, U, respond, 'k', TUE)).status, 400);
  assert.deepEqual((await kmAction({ action: 'fq_load' }, db, U, respond, 'k', TUE)).data.state, { fq_saved_at: 1 });
});

test('a conversation: one question at a time, the summary in their own words, once a day', async () => {
  const tables: any = {
    ...paid(),
    line_oa_kit_sec_events: [{ line_user_id: U, kind: 'todo', day: '2026-12-05', title: '寫企劃', archived: false }],
    line_oa_kit_km_dialogues: [{ id: 1, line_user_id: U, day: '2026-12-07', theme: 'wealth', item: '記帳', turns: [{ q: 'x', a: '好' }], summary: '原本…', status: 'done' }],
  };
  const db = fakeDb(tables);
  const ai = aiSays([
    { question: '寫企劃，你想達成什麼？', item: '寫企劃', ready: false },
    { question: '比較像期待，還是想趕快完成？', item: '', ready: false },
    { question: '期待的感覺，是什麼讓你這樣想？', item: '', ready: false },
    { question: '如果順利，你會怎麼做？', item: '', ready: true },
    { question: '還有呢？', item: '', ready: true },
  ]);
  const go = (answer = '') => kmAction({ action: 'km_turn', answer }, db, U, respond, 'k', TUE, ai.fetcher);
  let r = await go();
  assert.equal(r.data.today.turns.at(-1).q, '寫企劃，你想達成什麼？');
  assert.equal(r.data.today.item, '寫企劃');
  const input = JSON.parse(ai.calls[0].messages[0].content.at?.(-1)?.text ?? ai.calls[0].messages[0].content);
  assert.equal(input.theme, '財富實踐');
  assert.deepEqual(input.yesterday, { picked: '記帳', summary: '原本…' });
  assert.ok(input.list.includes('待辦：寫企劃'));
  // Reopening the page does not ask again.
  assert.equal((await go()).data.today.turns.length, 1);
  for (const a of ['把第一段寫完', '期待', '想讓主管看見', '先列大綱']) r = await go(a);
  assert.equal(r.data.today.turns.at(-1).q, KM_SUMMARY_ASK);
  assert.equal((await go('多餘的')).status, 409);
  assert.equal((await kmAction({ action: 'km_finish', summary: '短' }, db, U, respond, 'k', TUE)).status, 400);
  r = await kmAction({ action: 'km_finish', summary: '原本我覺得很難，現在我想試試先列大綱' }, db, U, respond, 'k', TUE);
  assert.equal(r.data.today.status, 'done');
  assert.match(r.data.echo, /先列大綱/);
  assert.equal((await go('再一次')).status, 409);
  const home = (await kmAction({ action: 'km_home' }, db, U, respond, 'k', TUE)).data;
  assert.equal(home.theme.name, '財富實踐');
  assert.equal(home.archive.length, 2);
  // Nobody else sees it.
  tables.line_oa_kit_subscriptions.push({ line_subject: V, status: 'active', paid_until: '2027-12-31' });
  assert.equal((await kmAction({ action: 'km_home' }, db, V, respond, 'k', TUE)).data.archive.length, 0);
});

test('no new conversation on Sunday; an AI failure asks to send again', async () => {
  const db = fakeDb(paid());
  assert.equal((await kmAction({ action: 'km_turn' }, db, U, respond, 'k', Date.parse('2026-12-06T02:00:00Z'))).status, 409);
  const broken = (async () => new Response('x', { status: 500 })) as any;
  assert.equal((await kmAction({ action: 'km_turn' }, db, U, respond, 'k', TUE, broken)).status, 503);
});

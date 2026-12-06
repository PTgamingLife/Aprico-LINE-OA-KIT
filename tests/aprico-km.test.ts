import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kmAction } from '../supabase/functions/_shared/aprico-km.ts';
import { kmCheers, kmSettle, kmSynth } from '../supabase/functions/_shared/aprico-km-synth.ts';
import { pickClusters, poolShares } from '../supabase/functions/_shared/aprico-km-synth-model.ts';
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
      insert: (v: any[]) => {
        const added = v.map((r) => ({ id: nextId++, ...(table === 'line_oa_kit_km_dialogues' ? { summary: '', status: 'open' } : table === 'line_oa_kit_km_syntheses' ? { settled: false } : {}), ...r }));
        const dup = table === 'line_oa_kit_km_syntheses' && added.some((r) => tables[table].some((x) => x.vote_day === r.vote_day));
        if (!dup) tables[table].push(...added);
        const res = { data: dup ? null : added, error: dup ? { message: 'dup' } : null };
        return { then: (ok: any) => ok(res), select: () => ({ then: (ok: any) => ok(res), maybeSingle: async () => ({ data: added[0] }) }) };
      },
      upsert: async (v: any[], o: any = {}) => {
        const keys = String(o.onConflict ?? 'line_user_id').split(',');
        for (const r of v) {
          const old = tables[table].find((x) => keys.every((k) => x[k] === r[k]));
          if (old && !o.ignoreDuplicates) Object.assign(old, r);
          else if (!old) tables[table].push({ ...r });
        }
        return { error: null };
      },
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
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

test('三個想法: the most sources, the next, then the fewest of quality ≥ 3; one member counts once', () => {
  const u = (id: number, who: string, c: number, q = 2) => ({ id, line_user_id: who, cluster_id: c, quality: q, text: 't' });
  const units = [u(1, 'A', 1), u(2, 'B', 1), u(3, 'C', 1), u(4, 'A', 2), u(5, 'B', 2), u(6, 'A', 2), u(7, 'D', 3, 2), u(8, 'E', 3, 2), u(9, 'F', 4, 4)];
  assert.deepEqual(pickClusters(units).map((c) => c.id), [1, 2, 4]);
});

test('獎金池: by votes, then by units written; the outside share is void; at most people / 5 each', () => {
  const ideas: any[] = [
    { from: { A: 2, B: 2 }, outside: 0 },
    { from: { C: 1 }, outside: 1 },
  ];
  // 10 people: 7.5 to idea 1, 2.5 to idea 2. A, B 3.75 → capped at 2; C gets half of 2.5.
  assert.deepEqual(poolShares(ideas, [3, 1], 10), { A: 2, B: 2, C: 1.25 });
  assert.deepEqual(poolShares(ideas, [0, 0], 10), {});
});

const WED = Date.parse('2026-12-09T16:30:00Z'); // Thursday 00:30 Taipei
test('the night: 6 people needed; masked units, categories, three ideas; 對話分 then 投票分 and the pool', async () => {
  const people = [1, 2, 3, 4, 5, 6].map((i) => 'U' + 'abcdef'[i - 1].repeat(32));
  const dialogues = people.map((p, i) => ({ id: i + 1, line_user_id: p, day: '2026-12-09', theme: 'wealth', item: '記帳', turns: [{ q: 'q', a: '小明叫我記帳' }], summary: 's', status: 'done', synth_day: null }));
  const tables: any = { line_oa_kit_km_dialogues: dialogues.slice(0, 5) };
  const db = fakeDb(tables);
  const outs: any[] = [];
  const fetcher = (async (_u: string, init: any) => {
    const body = JSON.parse(init.body);
    const sys = JSON.stringify(body.system ?? body.messages);
    let out: any;
    if (sys.includes('viewpoint units for a small community')) out = { units: [{ text: '某人說先記一筆小開銷就好', quality: 3 }] };
    else if (sys.includes('sort viewpoint units')) out = { assign: [0, 1, 2, 3, 4, 5].map((i) => ({ unit: i, cluster: 0, name: i < 3 ? '小步記帳' : i < 5 ? '存錢目標' : '感謝花費' })) };
    else out = { ideas: [1, 2, 3].map((i) => ({ title: `想法${i}`, body: '內容'.repeat(30), action: '記一筆' })) };
    outs.push(out);
    return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }], usage: {} }), { status: 200 });
  }) as any;
  assert.equal(await kmSynth(db, 'k', '2026-12-10', fetcher), 0); // only 5 people: wait
  tables.line_oa_kit_km_dialogues.push(dialogues[5]);
  assert.equal(await kmSynth(db, 'k', '2026-12-10', fetcher), 3);
  const syn = tables.line_oa_kit_km_syntheses[0];
  assert.equal(syn.people, 6);
  assert.deepEqual(syn.ideas.map((i: any) => i.title), ['想法1', '想法2', '想法3']);
  assert.ok(tables.line_oa_kit_km_units.every((u: any) => !u.text.includes('小明')));
  assert.ok(tables.line_oa_kit_km_dialogues.every((d: any) => d.synth_day === '2026-12-10'));
  assert.equal(tables.line_oa_kit_km_points.filter((p: any) => p.kind === 'dialogue').length, 6);
  assert.equal(await kmSynth(db, 'k', '2026-12-10', fetcher), 0); // once a day

  // Members see the ideas (no counts, no authors) and vote; changing is fine.
  tables.line_oa_kit_subscriptions = people.map((p) => ({ line_subject: p, status: 'active', paid_until: '2027-12-31' }));
  const THU = Date.parse('2026-12-10T03:00:00Z');
  const home = (await kmAction({ action: 'km_home' }, db, people[0], respond, 'k', THU)).data;
  assert.deepEqual(Object.keys(home.ideas[0]), ['title', 'body', 'action']);
  assert.equal((await kmAction({ action: 'km_vote', idea: 5 }, db, people[0], respond, 'k', THU)).status, 400);
  for (const [i, p] of people.entries()) await kmAction({ action: 'km_vote', idea: i < 4 ? 0 : 1 }, db, p, respond, 'k', THU);
  await kmAction({ action: 'km_vote', idea: 0 }, db, people[5], respond, 'k', THU);
  assert.equal((await kmAction({ action: 'km_home' }, db, people[5], respond, 'k', THU)).data.myVote, 0);

  assert.equal(await kmSettle(db, '2026-12-11'), 1);
  const pts = tables.line_oa_kit_km_points;
  assert.equal(pts.filter((p: any) => p.kind === 'vote').length, 6);
  // 5 votes for idea 1 (小步記帳: 3 writers) → 5 points split, each capped at 6/5.
  assert.ok(pts.filter((p: any) => p.kind === 'pool').every((p: any) => p.points <= 1.2));
  assert.equal(await kmSettle(db, '2026-12-11'), 0);

  // Sunday: one note each, once.
  const sent: string[] = [];
  const cheerAi = (async () => new Response(JSON.stringify({ content: [{ type: 'text', text: '這週你把記帳變成小習慣了！' }], usage: {} }), { status: 200 })) as any;
  assert.equal(await kmCheers(db, 'k', '2026-12-13', async (to) => sent.push(to), cheerAi), 6);
  assert.equal(await kmCheers(db, 'k', '2026-12-13', async (to) => sent.push(to), cheerAi), 0);
  assert.equal(sent.length, 6);
  const SUN = Date.parse('2026-12-13T03:00:00Z');
  assert.match((await kmAction({ action: 'km_home' }, db, people[0], respond, 'k', SUN)).data.cheer, /記帳/);
});

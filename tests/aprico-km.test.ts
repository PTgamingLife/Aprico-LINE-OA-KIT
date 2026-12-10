import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kmAction } from '../supabase/functions/_shared/aprico-km.ts';
import { kmCheers, kmSettle, kmSynth } from '../supabase/functions/_shared/aprico-km-synth.ts';
import { pickClusters, poolShares } from '../supabase/functions/_shared/aprico-km-synth-model.ts';
import { KM_ENERGY_LEVELS, KM_REASONS_UP, KM_SUMMARY_ASK, kmIsSunday, kmThemeOf } from '../supabase/functions/_shared/aprico-km-model.ts';
import { kmAutoPick, kmFetch } from '../supabase/functions/_shared/aprico-km-ext.ts';
import { canPick, capOutside, cleanShare, extQuota, parseFeed } from '../supabase/functions/_shared/aprico-km-ext-model.ts';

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
        const added = v.map((r) => ({ id: nextId++, ...(table === 'line_oa_kit_km_dialogues' ? { summary: '', status: 'open' } : table === 'line_oa_kit_km_syntheses' ? { settled: false } : table === 'line_oa_kit_km_shares' ? { status: 'queued' } : {}), ...r }));
        const same = (r: any, x: any) =>
          table === 'line_oa_kit_km_syntheses' ? x.vote_day === r.vote_day : table === 'line_oa_kit_km_points' ? x.line_user_id === r.line_user_id && x.day === r.day && x.kind === r.kind : false;
        const dup = added.some((r) => tables[table].some((x) => same(r, x)));
        if (!dup) tables[table].push(...added);
        const res = { data: dup ? null : added, error: dup ? { message: 'dup' } : null };
        return { then: (ok: any) => ok(res), select: () => ({ then: (ok: any) => ok(res), maybeSingle: async () => ({ data: added[0] }) }) };
      },
      upsert: async (v: any[], o: any = {}) => {
        const keys = String(o.onConflict ?? 'line_user_id').split(',');
        for (const r of v) {
          const old = tables[table].find((x) => keys.every((k) => x[k] === r[k]));
          if (old && !o.ignoreDuplicates) Object.assign(old, r);
          else if (!old) tables[table].push({ id: nextId++, ...(table === 'line_oa_kit_km_ext_items' ? { status: 'candidate' } : {}), ...r });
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
    { question: '今天寫企劃，你的財富能量有幾格？', choices: ['🔋 滿格', '還不錯', '普通', '有點低'] },
    { question: '是什麼讓寫企劃這麼卡？', choices: ['想不出點子', '有點累', '自己寫', '怕寫不好'] },
    { question: '寫企劃，你想達成什麼？', item: '寫企劃', ready: false },
    { question: '比較像期待，還是想趕快完成？', item: '', ready: false },
    { question: '期待的感覺，是什麼讓你這樣想？', item: '', ready: false },
    { question: '如果順利，你會怎麼做？', item: '', ready: true },
    { question: '還有呢？', item: '', ready: true },
  ]);
  const go = (answer = '') => kmAction({ action: 'km_turn', answer }, db, U, respond, 'k', TUE, ai.fetcher);
  const inputOf = (i: number) => JSON.parse(ai.calls[i].messages[0].content.at?.(-1)?.text ?? ai.calls[i].messages[0].content);
  // 開頭兩題選擇題, written by the AI from the theme and today's list.
  let r = await go();
  assert.equal(r.data.today.turns.at(-1).q, '今天寫企劃，你的財富能量有幾格？');
  assert.deepEqual(r.data.today.turns.at(-1).choices, KM_ENERGY_LEVELS);
  assert.equal(inputOf(0).step, 1);
  assert.ok(inputOf(0).list.includes('待辦：寫企劃'));
  assert.equal((await go('超級好')).status, 400); // the energy question takes only its choices
  r = await go('有點低');
  assert.equal(r.data.today.turns.at(-1).q, '是什麼讓寫企劃這麼卡？');
  assert.deepEqual(r.data.today.turns.at(-1).choices, ['想不出點子', '有點累', '怕寫不好', '自己寫']); // 自己寫 always last
  assert.deepEqual(inputOf(1).first, { q: '今天寫企劃，你的財富能量有幾格？', tapped: '有點低' });
  assert.equal((await go('自己寫')).status, 400);
  r = await go('昨天睡太晚'); // their own words
  assert.equal(r.data.today.turns.at(-1).q, '寫企劃，你想達成什麼？');
  assert.equal(r.data.today.item, '寫企劃');
  const input = inputOf(2);
  assert.equal(input.theme, '財富實踐');
  assert.deepEqual(input.yesterday, { picked: '記帳', summary: '原本…' });
  assert.ok(input.list.includes('待辦：寫企劃'));
  assert.deepEqual(input.energy, [
    { q: '今天寫企劃，你的財富能量有幾格？', tapped: '有點低' },
    { q: '是什麼讓寫企劃這麼卡？', tapped: '昨天睡太晚' },
  ]);
  assert.equal(input.conversation.length, 0); // the warm-up is not in the conversation
  // Reopening the page does not ask again.
  assert.equal((await go()).data.today.turns.length, 3);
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
  const go = (answer = '') => kmAction({ action: 'km_turn', answer }, db, U, respond, 'k', TUE, broken);
  // The AI is down: the fixed tap questions still work, then 皮可 asks to send again.
  assert.equal((await go()).data.today.turns.at(-1).q, '今天的財富能量有幾格？');
  assert.deepEqual((await go('🔋 滿格')).data.today.turns.at(-1).choices, KM_REASONS_UP);
  assert.equal((await go('事情有進展')).status, 503);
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

// ---- 第三步：外部內容、分享、審核員 ----
test('feeds: RSS and Atom items; quotas by people; outside at most 30%; a share review', () => {
  const rss = '<rss><channel><item><title><![CDATA[先投資自己]]></title><link>https://a.tw/1</link><description>&lt;p&gt;把收入一成拿去學&lt;/p&gt;</description></item><item><title>沒連結</title></item></channel></rss>';
  assert.deepEqual(parseFeed(rss), [{ title: '先投資自己', url: 'https://a.tw/1', summary: '把收入一成拿去學' }]);
  const atom = '<feed><entry><title>Atom 標題</title><link href="https://b.tw/2"/><summary>摘要</summary></entry></feed>';
  assert.equal(parseFeed(atom)[0].url, 'https://b.tw/2');
  assert.deepEqual(extQuota(8), { total: 2, pair: true });
  assert.deepEqual(extQuota(16), { total: 1, pair: false });
  assert.equal(extQuota(20).total, 0);
  assert.ok(canPick([{ side: 'pro' }], 'con', 10) && !canPick([{ side: 'pro' }], 'pro', 10));
  assert.ok(!canPick([{ side: 'pro' }], 'con', 16));
  const out = Array.from({ length: 6 }, (_, i) => ({ quality: i }));
  assert.deepEqual(capOutside(out, 7).map((u) => u.quality), [5, 4, 3]); // 3 of 10 = 30%
  assert.equal(capOutside(out, 1).length, 0);
  assert.deepEqual(cleanShare({ ok: false, reason: '' }), { ok: false, reason: '這段內容還不太適合分享，換個說法再試試。' });
  assert.equal(cleanShare({ ok: true, reason: '', title: '', body: 'x', action: '' }), null);
});

const SIX = [1, 2, 3, 4, 5, 6].map((i) => 'U' + 'abcdef'[i - 1].repeat(32));
const nightAi = (log: string[] = []) =>
  (async (url: string, init: any) => {
    if (!url.includes('anthropic')) {
      log.push(url);
      return url.includes('darencademy')
        ? new Response('<rss><item><title>先投資自己</title><link>https://d.tw/1</link><description>學新技能</description></item><item><title>先存半年生活費</title><link>https://d.tw/2</link><description>預備金</description></item><item><title>選舉觀察</title><link>https://d.tw/3</link></item></rss>')
        : new Response('nope', { status: 404 });
    }
    const body = JSON.parse(init.body);
    const sys = JSON.stringify(body.system ?? body.messages);
    let out: any;
    if (sys.includes('outside reading')) out = { stance: '先投資自己比先存錢重要', items: [{ item: 0, side: 'pro', quality: 4, units: ['先學一項技能'] }, { item: 1, side: 'con', quality: 3, units: ['先存好預備金'] }] };
    else if (sys.includes('one idea a member wants to share')) {
      const text = JSON.parse(body.messages[0].content.at?.(-1)?.text ?? body.messages[0].content).text;
      out = /討厭/.test(text) ? { ok: false, reason: '換成正向的說法', title: '', body: '', action: '' } : { ok: true, reason: '', title: '先做五分鐘', body: '某人說先做五分鐘就好，做著做著就停不下來。', action: '挑一件事做五分鐘' };
    } else if (sys.includes('viewpoint units for a small community')) out = { units: [{ text: '先記一筆小開銷', quality: 3 }] };
    else if (sys.includes('sort viewpoint units')) {
      const n = JSON.parse(body.messages[0].content.at?.(-1)?.text ?? body.messages[0].content).units.length;
      out = { assign: Array.from({ length: n }, (_, i) => ({ unit: i, cluster: 0, name: i < 3 ? '小步記帳' : i < 5 ? '存錢目標' : '感謝花費' })) };
    } else out = { ideas: [1, 2, 3].map((i) => ({ title: `想法${i}`, body: '內容'.repeat(30), action: '記一筆' })) };
    return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }], usage: {} }), { status: 200 });
  }) as any;

test('外部內容: 週六 fetch for next week, a bad feed is skipped; reviewers pick within the quota; 週日 AI picks if nobody did', async () => {
  const OWNER = SIX[5];
  const tables: any = {
    line_oa_kit_subscriptions: SIX.map((p) => ({ line_subject: p, status: 'active', paid_until: '2027-12-31' })),
    line_oa_kit_km_dialogues: SIX.map((p, i) => ({ id: i + 1, line_user_id: p, day: '2026-12-10', status: 'done' })),
  };
  const db = fakeDb(tables);
  const log: string[] = [];
  assert.equal(await kmFetch(db, 'k', '2026-12-12', nightAi(log)), 2);
  assert.equal(log.length, 3); // every source tried
  const items = tables.line_oa_kit_km_ext_items;
  assert.ok(items.every((x: any) => x.week === '2026-12-14' && x.theme === 'mutual'));
  assert.equal(await kmFetch(db, 'k', '2026-12-12', nightAi()), 0); // once a week
  const SAT = Date.parse('2026-12-12T03:00:00Z');
  const ctx = { owner: OWNER, name: '' };
  // Not a reviewer: no tab, no picking.
  assert.equal((await kmAction({ action: 'km_home' }, db, SIX[0], respond, 'k', SAT, fetch, ctx)).data.review, null);
  assert.equal((await kmAction({ action: 'km_pick', id: items[0].id, pick: true }, db, SIX[0], respond, 'k', SAT, fetch, ctx)).status, 403);
  const rev = (await kmAction({ action: 'km_home' }, db, OWNER, respond, 'k', SAT, fetch, ctx)).data.review;
  assert.equal(rev.items.length, 2);
  assert.equal((await kmAction({ action: 'km_pick', id: items[0].id, pick: true }, db, OWNER, respond, 'k', SAT, fetch, ctx)).status, 200);
  items.push({ ...items[0], id: 999, url: 'https://d.tw/9', status: 'candidate' }); // another 正
  assert.equal((await kmAction({ action: 'km_pick', id: 999, pick: true }, db, OWNER, respond, 'k', SAT, fetch, ctx)).status, 409);
  items.pop();
  // Sunday night: already picked → AI leaves it alone; nothing picked → best 正 and 反.
  assert.equal(await kmAutoPick(db, '2026-12-13'), 0);
  items[0].status = 'candidate';
  assert.equal(await kmAutoPick(db, '2026-12-13'), 2);
  assert.ok(items.every((x: any) => x.status === 'picked' && x.picked_by === 'AI'));
});

test('分享想法: locked until enough points; a rejected share costs nothing; passed → 想法 2 with 💌, votes ÷ 2 to the sharer; 審核員 votes do not count', async () => {
  const OWNER = 'U' + '9'.repeat(32);
  const tables: any = {
    line_oa_kit_subscriptions: SIX.map((p) => ({ line_subject: p, status: 'active', paid_until: '2027-12-31' })),
    line_oa_kit_km_dialogues: SIX.map((p, i) => ({ id: i + 1, line_user_id: p, day: '2026-12-09', theme: 'wealth', item: '記帳', turns: [{ q: 'q', a: 'a' }], summary: 's', status: 'done', synth_day: null })),
    line_oa_kit_km_points: [{ line_user_id: SIX[0], day: '2026-12-01', kind: 'pool', points: 6 }],
  };
  const db = fakeDb(tables);
  const WEDn = Date.parse('2026-12-09T03:00:00Z');
  const ctx = { owner: OWNER, name: '小美' };
  const act = (b: any, who: string) => kmAction(b, db, who, respond, 'k', WEDn, nightAi(), ctx);
  assert.equal((await act({ action: 'km_home' }, SIX[1])).data.shareOpen, false);
  assert.equal((await act({ action: 'km_share', text: '我想分享一個方法給大家看看' }, SIX[1])).status, 409);
  assert.equal((await act({ action: 'km_home' }, SIX[0])).data.shareOpen, true);
  assert.equal((await act({ action: 'km_share', text: '我好討厭那個同事一直這樣做' }, SIX[0])).data.rejected, '換成正向的說法');
  assert.equal(tables.line_oa_kit_km_points.length, 1); // nothing spent
  const ok = await act({ action: 'km_share', text: '先做五分鐘就好，做著做著就停不下來', named: true }, SIX[0]);
  assert.equal(ok.data.ok, true);
  assert.equal(tables.line_oa_kit_km_points.at(-1).points, -6);
  assert.equal(tables.line_oa_kit_km_shares[0].name, '小美');
  assert.equal((await act({ action: 'km_home' }, SIX[0])).data.shareOpen, false);

  // The night: this week's picked outside articles join (at most 30%); the share takes 想法 2's place.
  tables.line_oa_kit_km_ext_items = [1, 2, 3].map((id) => ({ id, week: '2026-12-07', status: id < 3 ? 'picked' : 'candidate', quality: 4, units: [`外部觀點${id}`, `外部觀點${id}b`] }));
  assert.equal(await kmSynth(db, 'k', '2026-12-10', nightAi()), 3);
  const ext = tables.line_oa_kit_km_units.filter((u: any) => u.ext_id);
  assert.equal(ext.length, 4); // the picked ones only
  assert.ok(ext.every((u: any) => u.line_user_id === null));
  assert.equal(tables.line_oa_kit_km_units.filter((u: any) => u.ext_id && u.cluster_id).length, 2); // 6 member units → room for 2
  const syn = tables.line_oa_kit_km_syntheses[0];
  assert.deepEqual(syn.ideas.map((i: any) => i.title), ['想法1', '先做五分鐘', '想法3']);
  assert.equal(tables.line_oa_kit_km_shares[0].status, 'used');
  const THU = Date.parse('2026-12-10T03:00:00Z');
  const seen = (await kmAction({ action: 'km_home' }, db, SIX[2], respond, 'k', THU, fetch, ctx)).data.ideas[1];
  assert.deepEqual(seen, { title: '先做五分鐘', body: syn.ideas[1].body, action: '挑一件事做五分鐘', share: true, by: '小美' });
  // SIX[5] is this week's 審核員: their vote does not count.
  tables.line_oa_kit_km_reviewers = [{ week: '2026-12-07', line_user_id: SIX[5] }];
  for (const [i, p] of SIX.entries()) await kmAction({ action: 'km_vote', idea: i < 2 ? 0 : 1 }, db, p, respond, 'k', THU, fetch, ctx);
  assert.equal(await kmSettle(db, '2026-12-11'), 1);
  const bonus = tables.line_oa_kit_km_points.filter((p: any) => p.kind === 'bonus');
  assert.deepEqual(bonus.map((p: any) => [p.line_user_id, p.points]), [[SIX[0], 1.5]]); // 3 counted votes ÷ 2
  assert.equal(tables.line_oa_kit_km_points.filter((p: any) => p.kind === 'vote').length, 6);
});

test('自薦審核員: spends the reward once, gets next week\'s 審核 tab', async () => {
  const tables: any = { ...paid(), line_oa_kit_km_points: [{ line_user_id: U, day: '2026-12-01', kind: 'pool', points: 3 }] };
  const db = fakeDb(tables);
  const ctx = { owner: '', name: '' };
  const r = await kmAction({ action: 'km_nominate' }, db, U, respond, 'k', TUE, fetch, ctx);
  assert.equal(r.data.week, '2026-12-14');
  assert.equal((await kmAction({ action: 'km_nominate' }, db, U, respond, 'k', TUE, fetch, ctx)).status, 409);
  const SAT = Date.parse('2026-12-12T03:00:00Z');
  assert.equal((await kmAction({ action: 'km_home' }, db, U, respond, 'k', SAT, fetch, ctx)).data.review.week, '2026-12-14');
});

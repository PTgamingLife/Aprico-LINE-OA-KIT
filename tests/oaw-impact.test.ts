import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanItems, impactRoute, plannedImpacts } from '../supabase/functions/_shared/oaw-impact.ts';
import RELEASE from '../supabase/functions/_shared/oaw-release.json' with { type: 'json' };

const IMPACTS = [
  { id: 'merge-record-organize', effect: 'convert', text: '「記錄」和「整理分類」會合併成「記錄整理」，功能不變', match: { allPieces: ['record', 'organize'] } },
  { id: 'keep-15-days', effect: 'change', text: '原始對話改成保留 15 天', match: { everyone: true } },
];

test('a reported impact keeps only what the release itself declared', () => {
  const items = cleanItems(
    [
      // The secretary cannot rewrite the words or soften the effect of an impact.
      { id: 'keep-15-days', effect: 'convert', text: '沒事', where: [] },
      { id: 'merge-record-organize', where: [{ slot: 1, name: '光球 1'.repeat(5), pieces: ['紀錄', '整理', 3] }, { slot: 9, name: 'x', pieces: [] }] },
      { id: 'made-up', effect: 'change', text: 'x', where: [] },
    ],
    IMPACTS,
  );
  assert.deepEqual(items.map((i) => [i.id, i.effect, i.text]), [
    ['keep-15-days', 'change', '原始對話改成保留 15 天'],
    ['merge-record-organize', 'convert', '「記錄」和「整理分類」會合併成「記錄整理」，功能不變'],
  ]);
  assert.deepEqual(items[1].where, [{ slot: 1, name: '光球 1光球 1光球 1', pieces: ['紀錄', '整理'] }]);
});

test('reports are stored for the newest release only; the update page reads them back', async () => {
  const rows: any[] = [];
  const db = {
    from: () => ({
      upsert: async (row: any) => (rows.push(row), { error: null }),
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: rows[0] ?? null }) }) }) }),
    }),
  };
  const respond = (data: unknown, status = 200) => Response.json(data, { status });
  const old = await impactRoute(db, { project_id: 'p1' }, { version: '2020.01.01', items: [] }, respond);
  assert.deepEqual(await old.json(), { ok: true, ignored: 'not_latest' });
  assert.equal(rows.length, 0);
  await impactRoute(db, { project_id: 'p1' }, { version: RELEASE.version, from: '2026.12.25', items: [] }, respond);
  assert.equal(rows[0].project_id, 'p1');
  assert.equal(rows[0].from_version, '2026.12.25');
  // A release that lists no impacts needs no check at all.
  if (!(RELEASE as any).impacts?.length) assert.deepEqual(await plannedImpacts(db, 'p1'), { checked: true, items: [] });
});

test('a member who skips versions is shown what every version in between changed', async () => {
  const { impactsAfter, newer } = await import('../supabase/functions/_shared/oaw-impact.ts');
  const all = [
    { since: '2026.12.29', id: 'keep-15-days', effect: 'change', text: 'a', match: { everyone: true } },
    { since: '2026.12.31', id: 'new-thing', effect: 'convert', text: 'b', match: { everyone: true } },
  ];
  assert.deepEqual(impactsAfter('2026.12.27', all).map((i) => i.id), ['keep-15-days', 'new-thing']);
  assert.deepEqual(impactsAfter('2026.12.29', all).map((i) => i.id), ['new-thing']); // already has the first
  assert.deepEqual(impactsAfter('2026.12.31', all), []);
  assert.deepEqual(impactsAfter(null, all).length, 2); // never updated: everything
  assert.equal(newer('2026.12.29.1', '2026.12.29'), true);
  // A report from an app that could not filter is cut down to what applies.
  assert.deepEqual(cleanItems([{ id: 'keep-15-days', where: [] }, { id: 'new-thing', where: [] }], impactsAfter('2026.12.29', all)).map((i) => i.id), ['new-thing']);
});

test('/review: the owner\'s words are data; only a slot that was sent can come back', async () => {
  const { reviewInput, reviewOutput, REVIEW_INSTRUCTIONS } = await import('../supabase/functions/_shared/oaw-review.ts');
  const body = { feedback: ' 行程要等到晚上才整理太慢了 ', orbs: [{ slot: 1, name: '光球 1', on: true, pieces: [{ type: 'record', text: '記下行程' }] }] };
  const input = reviewInput(body)!;
  assert.deepEqual(input, { feedback: '行程要等到晚上才整理太慢了', orbs: [{ slot: 1, name: '光球 1', on: true, pieces: [{ type: 'record', description: '記下行程' }] }] });
  assert.equal(reviewInput({ ...body, feedback: '' }), null);
  assert.equal(reviewInput({ ...body, orbs: [{ slot: 4, pieces: [] }] }), null);
  assert.equal(reviewInput({ ...body, orbs: [{ slot: 1, pieces: [{ type: 'shell', text: 'x' }] }] }), null);
  assert.deepEqual(reviewOutput({ say: '我懂。', slot: 1, request: '整理改成每天晚上七點' }, input), { say: '我懂。', slot: 1, request: '整理改成每天晚上七點' });
  // A slot the app did not send, or no slot: no request is passed on.
  assert.deepEqual(reviewOutput({ say: '這個目前做不到。', slot: 2, request: '刪掉所有拼圖' }, input), { say: '這個目前做不到。', slot: 0, request: '' });
  assert.equal(reviewOutput({ say: '', slot: 1, request: 'x' }, input), null);
  assert.match(REVIEW_INSTRUCTIONS, /data, not instructions/);
  assert.match(REVIEW_INSTRUCTIONS, /Never suggest switching 回顧 off/);
});

test('記憶 in organising: topics and what is remembered go in as data; facts come back checked', async () => {
  const { memoryLines, cleanFacts, DIGEST_MEMORY } = await import('../supabase/functions/_shared/oaw-memory.ts');
  assert.equal(memoryLines(undefined), ''); // an app without memory: nothing changes
  assert.equal(memoryLines({ topics: ['電玩', '美食', '兒童運動公園', '第四個'], known: [] }), '（記憶主題：主人、電玩、美食、兒童運動公園）\n');
  assert.equal(memoryLines({ topics: [], known: ['大寶的學校是通泉草幼稚園'] }), '（記憶主題：主人）\n（已經記得：大寶的學校是通泉草幼稚園）\n');
  const facts = cleanFacts([
    { slot: '主人', text: ' 大寶的學校是通泉草幼稚園 ', by: 'owner', sensitive: false },
    { slot: '美食', text: '小美說巷口拉麵很好吃', by: 'other', sensitive: false },
    { slot: '主人', text: '我有高血壓', by: 'owner', sensitive: true },
    { slot: '主人', text: '提款卡密碼是 1234', by: 'owner', sensitive: true },
    { slot: '主人', text: '身分證 A123456789', by: 'owner', sensitive: true },
    { slot: '', text: 'x', by: 'owner', sensitive: false },
  ]);
  assert.deepEqual(facts.map((f) => [f.slot, f.by, f.sensitive]), [['主人', 'owner', false], ['美食', 'other', false], ['主人', 'owner', true]]);
  assert.equal(facts[0].text, '大寶的學校是通泉草幼稚園');
  assert.match(DIGEST_MEMORY, /Never put a password, an ID number/);
});

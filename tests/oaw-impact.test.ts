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

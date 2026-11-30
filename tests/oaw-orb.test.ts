import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orbInput, orbOutput } from '../supabase/functions/_shared/oaw-orb.ts';

const pieces = [
  { id: 1, type: 'record', text: '記下跟行程有關的內容' },
  { id: 4, type: 'push', text: '推播行事曆', answer: '每天 21:00' },
];

test('orb input is validated', () => {
  assert.equal(orbInput({ target: 'x', pieces }), null);
  assert.equal(orbInput({ target: 'me', pieces: [] }), null);
  assert.equal(orbInput({ target: 'me', pieces: [{ id: 1, type: 'hack', text: 'a' }] }), null);
  assert.equal(orbInput({ target: 'me', pieces: [pieces[0], pieces[0]] }), null);
  const input = orbInput({ target: 'group', pieces });
  assert.equal(input?.conversation, 'one or more groups');
  assert.deepEqual(input?.pieces[1], { id: 4, type: 'push', description: '推播行事曆', ownerAnswer: '每天 21:00' });
});

test('orb output must cover every piece that was asked about', () => {
  const input = orbInput({ target: 'me', pieces })!;
  assert.equal(orbOutput({ pieces: [{ id: 1, text: 'a', question: '', params: {} }] }, input), null);
  const out = orbOutput(
    {
      note: '會記下行程並每天 21:00 推播。',
      pieces: [
        { id: 4, text: '每天 21:00 推播行事曆', question: '', params: { time: '21:00', show: 'calendar' } },
        { id: 1, text: '', question: '', params: { topic: '行程' } },
        { id: 99, text: 'extra', question: '', params: {} },
      ],
    },
    input,
  );
  assert.deepEqual(out?.pieces.map((p) => p.id), [1, 4]);
  assert.equal(out?.pieces[0].text, '記下跟行程有關的內容'); // empty rewrite falls back
});

test('layouts: only one from the offered list is passed on; a request is carried as data', () => {
  const pieces = [{ id: 1, type: 'stats', text: '統計便當' }];
  const input = orbInput({ target: 'group', pieces, face: 'stats', template: 'hologram', request: '改成看每個人點什麼' })!;
  assert.deepEqual((input as any).templates, ['rank', 'detail', 'trend', 'total']);
  assert.equal((input as any).template, 'rank');
  assert.equal((input as any).request, '改成看每個人點什麼');
  const reply = (template: string) =>
    orbOutput({ note: '', template, pieces: [{ id: 1, text: 'a', question: '', params: {} }] }, input)!.template;
  assert.equal(reply('detail'), 'detail');
  assert.equal(reply('3d-pie'), 'rank'); // not on the list: the current layout stays
  // Unknown face: no layout is offered, so none comes back.
  const plain = orbInput({ target: 'me', pieces: [{ id: 1, type: 'record', text: 'x' }], face: 'hologram' })!;
  assert.equal((plain as any).face, undefined);
  assert.equal(orbOutput({ note: '', template: 'rank', pieces: [{ id: 1, text: 'a', question: '', params: {} }] }, plain)!.template, '');
  assert.equal(orbInput({ target: 'me', pieces, request: 'x'.repeat(301) }), null);
});

test('proposals: an empty orb may ask; suggestions are limited to known pieces, drops to real ids', () => {
  assert.equal(orbInput({ target: 'group', pieces: [] }), null);
  const empty = orbInput({ target: 'group', pieces: [], request: '幫我統計午餐群的便當' })!;
  assert.deepEqual(empty.pieces, []);
  const out = orbOutput(
    {
      note: '會統計便當。',
      template: '',
      face: 'stats',
      pieces: [],
      suggest: [
        { type: 'record', text: '記下大家要訂什麼' },
        { type: 'stats', text: '統計便當，11:00 截止' },
        { type: 'rm -rf', text: 'x' },
        { type: 'push', text: '   ' },
      ],
      drop: [7],
    },
    empty,
  )!;
  assert.deepEqual(out.suggest.map((s) => s.type), ['record', 'stats']);
  assert.deepEqual(out.drop, []);
  assert.equal(out.face, 'stats');
  // An orb that already has a face keeps it: the model cannot switch it by itself.
  const has = orbInput({ target: 'me', face: 'calendar', pieces: [{ id: 1, type: 'record', text: 'x' }], request: '加提醒' })!;
  const o2 = orbOutput({ note: '', template: 'month', face: 'notes', suggest: [], drop: [1, 9], pieces: [{ id: 1, text: 'x', question: '', params: {} }] }, has)!;
  assert.equal(o2.face, '');
  assert.deepEqual(o2.drop, [1]);
});

test('apps where 記錄 and 整理分類 are one piece get their own wording and are never offered 整理', async () => {
  const { orbInstructions, ORB_INSTRUCTIONS } = await import('../supabase/functions/_shared/oaw-orb.ts');
  assert.equal(orbInstructions(false), ORB_INSTRUCTIONS); // older apps: unchanged
  const merged = orbInstructions(true);
  assert.match(merged, /record \(記錄整理: keeps content and organises it every night\)/);
  assert.match(merged, /There is no separate organize piece/);
  assert.doesNotMatch(merged, /record \| organize/);
  assert.match(ORB_INSTRUCTIONS, /record \| organize/);
  const input = orbInput({ target: 'me', merged: true, request: '幫我記行程', pieces: [] })!;
  assert.equal((input as any).merged, true);
  const out = orbOutput({ pieces: [], note: '', template: '', face: '', drop: [], suggest: [{ type: 'record', text: '記下行程' }, { type: 'organize', text: '整理' }] }, input)!;
  assert.deepEqual(out.suggest.map((s) => s.type), ['record']);
  const older = orbInput({ target: 'me', request: '幫我記行程', pieces: [] })!;
  assert.deepEqual(orbOutput({ pieces: [], note: '', template: '', face: '', drop: [], suggest: [{ type: 'record', text: 'a' }, { type: 'organize', text: 'b' }] }, older)!.suggest.map((s) => s.type), ['record', 'organize']);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { suggestInput, suggestOutput } from '../supabase/functions/_shared/oaw-suggest.ts';

test('用說的: the request goes in as data; the suggestion is limited to what that conversation may hold', () => {
  assert.equal(suggestInput({ requestId: 'short', request: 'x', target: 'me' }), null);
  assert.equal(suggestInput({ requestId: 'suggest-00001', request: '  ', target: 'me' }), null);
  assert.deepEqual(suggestInput({ requestId: 'suggest-00001', request: ' 幫我記行程和花費 ', target: 'me', current: ['calendar', 'nope'] }), { request: '幫我記行程和花費', target: 'me', current: ['calendar'] });
  const f = (key: string, more = {}) => ({ key, organize: '', morning: '', night: '', word: '', subject: '', close: '', reminders: [], quiz: '', review: '', text: '', ...more });
  const out = suggestOutput({ features: [f('calendar', { morning: 'off', organize: '22:00' }), f('tally'), f('calendar'), f('remind', { reminders: [{ say: '喝水', time: '15:00', days: 'x' }] }), f('money'), f('hack')], note: ' 建議放行事曆。 ' }, 'me');
  assert.deepEqual(out.features.map((x: any) => x.key), ['calendar', 'remind', 'money']); // group-only, repeats and unknown keys are dropped
  assert.equal(out.features[0].morning, 'off');
  assert.deepEqual(out.features[1].reminders, [{ say: '喝水', time: '15:00', days: 'all' }]);
  assert.equal(out.note, '建議放行事曆。');
  assert.deepEqual(suggestOutput({ features: [f('divine'), f('tally')] }, 'group').features.map((x: any) => x.key), ['tally']);
});

test('every route an app calls is handed to the app API, not to the older runtime', () => {
  const index = readFileSync('supabase/functions/line-oa-kit-runtime-ai/index.ts', 'utf8');
  const routes = index.slice(index.indexOf('OAW_ROUTES = new Set(['), index.indexOf(']);', index.indexOf('OAW_ROUTES = new Set([')));
  for (const r of ['status', 'digest', 'compose', 'orb', 'review', 'impact', 'image', 'suggest']) assert.ok(routes.includes(`'${r}'`), r);
});

test('整理: a to-do keeps the label of whoever asked for it; anything else is dropped', async () => {
  const { cleanDigest } = await import('../supabase/functions/_shared/oaw-api.ts');
  const d = cleanDigest({ todos: [{ text: '幫忙影印 20 份', by: 'M2' }, { text: '買咖啡', by: '小美' }, { text: '寄合約' }] });
  assert.deepEqual(d.todos, [{ text: '幫忙影印 20 份', by: 'M2' }, { text: '買咖啡', by: '' }, { text: '寄合約', by: '' }]);
});

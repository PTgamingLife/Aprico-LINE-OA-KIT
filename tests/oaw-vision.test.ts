import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visionInput, visionScan } from '../supabase/functions/_shared/oaw-vision.ts';

const key = 'aprico_' + 'a'.repeat(64);
const db = () => {
  const calls: any[] = [];
  const q: any = { select: () => q, eq: () => q, is: () => q, maybeSingle: async () => ({ data: { project_id: '11111111-1111-4111-8111-111111111111', line_subject: 'U' + 'b'.repeat(32) } }) };
  return { calls, from: () => q, rpc: async (name: string, args: any) => (calls.push({ name, args }), { data: { reserved: 1 } }) };
};
const req = (body: unknown) => new Request('https://x/functions/v1/line-oa-kit-runtime-ai/vision', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: JSON.stringify(body) });
const ai = (payload: unknown, seen: any[] = []) => async (_u: any, o: any) => {
  seen.push(JSON.parse(String(o.body)));
  return Response.json({ id: 'm', model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 300 }, content: [{ type: 'text', text: JSON.stringify(payload) }] });
};
const img = { type: 'image/jpeg', data: 'AAAA' };

test('讀圖: the picture goes to Claude as an image; what comes back is cleaned like a digest', async () => {
  const seen: any[] = [], d = db();
  const res = await visionScan(
    req({ requestId: 'vision-0000001', image: img, today: '2026-12-01', focus: '行程與花費', sort: '行程整理成行事曆' }),
    d,
    'k',
    ai({ events: [{ date: '2026-12-05', time: '14:00', title: '親師座談', place: '通泉草幼稚園', note: '示範：世華；PM：智傑', sure: true }, { date: '2026-12-04', time: '', title: 'RC', place: '', note: '', sure: false }, { date: '12/6', time: '', title: '日期看不清楚', place: '' }], expenses: [{ date: '2026-12-01', amount: 1280, note: '全聯' }, { date: '2026-12-01', amount: -5, note: 'x' }], todos: [{ text: '回條週五前交' }], summary: '12 月的行事曆' }, seen),
  );
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.deepEqual(out.events, [
    { date: '2026-12-05', time: '14:00', title: '親師座談', place: '通泉草幼稚園', note: '示範：世華；PM：智傑', sure: true },
    { date: '2026-12-04', time: '', title: 'RC', place: '', note: '', sure: false },
  ]);
  assert.equal(seen[0].max_tokens, 5000);
  assert.deepEqual(out.expenses, [{ date: '2026-12-01', amount: 1280, note: '全聯' }]);
  assert.deepEqual(out.todos, [{ text: '回條週五前交', by: '' }]);
  assert.equal(out.life, undefined);
  const content = seen[0].messages[0].content;
  assert.equal(content[0].type, 'image');
  assert.match(content[1].text, /今天是 2026-12-01。\n（只需要記下和「行程與花費」有關的內容，其他略過）\n（主人的分類方式：「行程整理成行事曆」）/);
  assert.equal(seen[0].output_config.format.type, 'json_schema');
  assert.equal(d.calls[0].name, 'line_oa_kit_quota_reserve');
});

test('a request without a usable picture is refused before anything is billed', async () => {
  const d = db();
  for (const body of [{ requestId: 'vision-0000002' }, { requestId: 'vision-0000002', image: { type: 'image/gif', data: 'AAAA' } }, { requestId: 'short', image: img }, { requestId: 'vision-0000002', image: { type: 'image/png', data: 'not base64!' } }])
    assert.equal((await visionScan(req(body), d, 'k', ai({}))).status, 400);
  assert.equal(d.calls.length, 0);
  assert.match(visionInput({}), /^今天是 \d{4}-\d{2}-\d{2}。\n請讀這張圖。$/);
});

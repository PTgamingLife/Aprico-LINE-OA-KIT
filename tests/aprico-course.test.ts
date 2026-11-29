import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COURSE_SAY, courseDay, courseGateway } from '../supabase/functions/_shared/aprico-course.ts';

const U = 'U' + 'a'.repeat(32);
const DAY = Date.parse('2026-11-29T02:00:00Z'); // 10:00 in Taipei
const msg = (text: string, source: any = { type: 'user', userId: U }) => ({ type: 'message', replyToken: 'r', source, message: { type: 'text', text } });
function fixture(stored: Record<string, any> = {}) {
  const sent: any[] = [], uploads: string[] = [], tts: any[] = [];
  const store = {
    download: async (name: string) => (stored[name] ? { data: { text: async () => stored[name] } } : { data: null }),
    upload: async (name: string, body: any) => (uploads.push(name), (stored[name] = typeof body?.text === 'function' ? await body.text() : 'bytes'), { error: null }),
  };
  const deps = (over: object = {}) => ({
    authenticated: true,
    db: { storage: { from: () => store, createBucket: async () => ({}) } },
    ttsKey: 'k',
    storageUrl: 'https://x.supabase.co',
    now: () => DAY,
    reply: async (_t: string, m: any[]) => void sent.push(...m),
    // One second of silence at 24 kHz, 16-bit.
    fetcher: (async (_u: any, o: any) => (tts.push(JSON.parse(o.body)), new Response(new ArrayBuffer(48000)))) as any,
    encode: async () => new Uint8Array([1, 2, 3]),
    ...over,
  });
  return { sent, uploads, tts, deps };
}

test('on the course day 「課程開始」 gets the mascot card and the spoken welcome', async () => {
  const f = fixture();
  assert.equal(await courseGateway(msg(' 課程開始 '), f.deps()), true);
  assert.equal(f.tts[0].input, '歡迎來到今天的課程，期待我能為你創造生活更多精彩。今天要帶大家體驗，有我幫你做完事情是一件多快樂的事情。');
  assert.equal(f.tts[0].input, COURSE_SAY);
  assert.deepEqual(f.uploads, ['welcome-20261129-2.mp3', 'welcome-20261129-2.json']);
  assert.equal(f.sent[0].type, 'flex');
  assert.match(JSON.stringify(f.sent[0]), /mascot\/secretary\.png/);
  assert.match(JSON.stringify(f.sent[0]), /歡迎來到今天的課程，期待我能為你創造生活更多精彩/);
  assert.match(JSON.stringify(f.sent[0]), /今天要帶大家體驗，有我幫你做完事情是一件多快樂的事情/);
  assert.equal(f.sent[1].type, 'audio');
  assert.equal(f.sent[1].originalContentUrl, 'https://x.supabase.co/storage/v1/object/public/line-oa-kit-course/welcome-20261129-2.mp3');
  assert.ok(f.sent[1].duration > 500 && f.sent[1].duration < 2000);
  // The next person reuses the stored speech: no second TTS call.
  assert.equal(await courseGateway(msg('課程開始'), f.deps()), true);
  assert.equal(f.tts.length, 1);
  assert.equal(f.sent[3].type, 'audio');
});

test('other days, other words, groups and unsigned requests are left alone', async () => {
  const f = fixture();
  assert.equal(courseDay(Date.parse('2026-11-29T15:59:00Z')), true); // 23:59 Taipei
  assert.equal(courseDay(Date.parse('2026-11-29T16:00:00Z')), false); // the next day in Taipei
  assert.equal(await courseGateway(msg('課程開始'), f.deps({ now: () => Date.parse('2026-11-30T02:00:00Z') })), false);
  assert.equal(await courseGateway(msg('課程開始了嗎'), f.deps()), false);
  assert.equal(await courseGateway(msg('課程開始', { type: 'group', groupId: 'C1', userId: U }), f.deps()), false);
  assert.equal(await courseGateway(msg('課程開始'), f.deps({ authenticated: false })), false);
  assert.equal(f.sent.length, 0);
});

test('when the speech cannot be made the card still goes out', async () => {
  const f = fixture();
  assert.equal(await courseGateway(msg('課程開始'), f.deps({ fetcher: async () => new Response('no', { status: 500 }) })), true);
  assert.deepEqual(f.sent.map((m) => m.type), ['flex']);
  const g = fixture();
  await courseGateway(msg('課程開始'), g.deps({ ttsKey: '' }));
  assert.deepEqual(g.sent.map((m) => m.type), ['flex']);
});

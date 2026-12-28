import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { fallbackTitle, isShortVoice, voiceClean, voiceUsd } from '../supabase/functions/_shared/aprico-sec-voice.ts';

const U = 'U' + 'b'.repeat(32);
const voice = (ms: number) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'audio', id: '555', duration: ms } });
const MEMBER = { allowed: true, kind: 'member', left: 90, day_pct: 90, month_pct: 95 };

function fixture(take: any[], existing: Record<string, any[]> = {}) {
  const sent: any[] = [],
    rows: Record<string, any[]> = {},
    calls: string[] = [];
  const db = {
    rpc: async (name: string, args: any) => (calls.push(`${name}:${args?.p_commit}`), { data: name === 'pico_take' ? take.shift() : null }),
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        gte: () => q,
        lte: () => q,
        in: () => q,
        is: () => q,
        order: () => q,
        update: () => q,
        limit: (n: number) => (n === 1 ? q : Promise.resolve({ data: existing[table] ?? [] })),
        maybeSingle: async () => ({ data: null }),
        then: (ok: any, no: any) => Promise.resolve({ data: [], error: null }).then(ok, no),
        insert: (r: any) => {
          const list = [r].flat();
          (rows[table] ??= []).push(...list);
          const done: any = Promise.resolve({ error: null });
          done.select = () => ({ single: async () => ({ data: { id: 7, created_at: '2026-12-21T03:18:00Z', ...list[0] }, error: null }) });
          return done;
        },
      };
      return q;
    },
  };
  let whispered = 0;
  const deps = (heard: unknown, ok = true, digest: any = { events: [], todos: [], memos: [], reminds: [] }) => ({
    authenticated: true,
    db,
    aiKey: 'k',
    whisperKey: 'w',
    now: () => Date.parse('2026-12-21T03:18:00Z'),
    audio: async (id: string) => (id === '555' ? { bytes: new Uint8Array([1, 2, 3]), type: 'audio/m4a' } : null),
    fetcher: (async (url: string) => {
      if (String(url).includes('audio/transcriptions')) return (whispered++, ok ? new Response(JSON.stringify(heard)) : new Response('{}', { status: 500 }));
      if (String(url).includes('api.anthropic.com'))
        return digest === null ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify(digest) }] }));
      throw new Error('unexpected call: ' + url);
    }) as any,
    reply: async (_t: string, m: any[]) => void sent.push(...m),
  });
  return { deps, sent, rows, calls, whispered: () => whispered };
}

test('a voice message under a minute is written out and made into to-dos and events right away', async () => {
  const f = fixture([MEMBER, { ...MEMBER, left: 89 }]);
  const said = '明天下午三點去郵局寄包裹，還有週五前交報告。';
  const ok = await secretaryGateway(
    voice(32000),
    f.deps({ text: said, duration: 31.6 }, true, { events: [{ date: '2026-12-22', time: '15:00', end: '', title: '去郵局寄包裹', location: '' }], todos: ['週五前交報告'], memos: [], reminds: [] }),
  );
  assert.equal(ok, true);
  assert.equal(f.whispered(), 1);
  // 存成一則訊息後馬上整理（標成已整理），行程和待辦直接進去
  assert.deepEqual(f.rows.pico_messages, [{ line_user_id: U, text: said }]);
  assert.deepEqual(f.rows.pico_events.map((r: any) => [r.kind, r.day, r.time, r.title]), [
    ['event', '2026-12-22', '15:00', '去郵局寄包裹'],
    ['todo', '2026-12-21', '', '週五前交報告'],
  ]);
  // Whisper 和整理的費用都記進每月額度
  assert.deepEqual(f.rows.pico_ai_usage.map((r: any) => r.purpose), ['voice', 'organize']);
  assert.equal(f.rows.pico_ai_usage[0].usd, voiceUsd(31.6));
  // 先看額度、整理好才算一則
  assert.deepEqual(f.calls, ['pico_take:false', 'pico_take:true']);
  const sent = JSON.stringify(f.sent);
  assert.equal(f.sent.length, 1);
  assert.match(sent, /記好了/);
  assert.match(sent, /我聽到：「明天下午三點去郵局寄包裹/);
  assert.match(sent, /週五前交報告/);
});

test('a voice question is still kept as a to-do, never answered as chat', async () => {
  const f = fixture([MEMBER, MEMBER]);
  await secretaryGateway(voice(8000), f.deps({ text: '我這週有什麼事？', duration: 8 }));
  assert.deepEqual(f.rows.pico_events.map((r: any) => [r.kind, r.title]), [['todo', '我這週有什麼事？']]);
  assert.match(JSON.stringify(f.sent), /記好了/);
});

test('nothing to organise: the whole sentence becomes one to-do', async () => {
  const f = fixture([MEMBER, MEMBER]);
  await secretaryGateway(voice(10000), f.deps({ text: '任務待辦都可以庫存起來了。', duration: 10 }));
  assert.deepEqual(f.rows.pico_events.map((r: any) => [r.kind, r.title]), [['todo', '任務待辦都可以庫存起來了']]);
});

test('the organising AI fails: the words stay for 整理時間, nothing is counted', async () => {
  const f = fixture([MEMBER]);
  await secretaryGateway(voice(10000), f.deps({ text: '下週一交企劃', duration: 10 }, true, null));
  assert.deepEqual(f.rows.pico_messages, [{ line_user_id: U, text: '下週一交企劃' }]);
  assert.equal(f.rows.pico_events, undefined);
  assert.deepEqual(f.calls, ['lm_vocab_claim:undefined', 'pico_take:false']);
  assert.match(JSON.stringify(f.sent), /不會扣次數/);
});

test('no allowance: the voice is not written out (no Whisper cost)', async () => {
  const f = fixture([{ allowed: false, kind: 'member', reason: 'month' }]);
  assert.equal(await secretaryGateway(voice(20000), f.deps({ text: '不該被轉', duration: 20 })), true);
  assert.equal(f.whispered(), 0);
  assert.equal(f.rows.pico_ai_usage, undefined);
  assert.equal(f.sent.length, 1);
});

test('Whisper fails: nothing is kept or counted, the friend is told to send it again', async () => {
  const f = fixture([MEMBER]);
  await secretaryGateway(voice(20000), f.deps(null, false));
  assert.equal(f.rows.pico_messages, undefined);
  assert.equal(f.rows.pico_ai_usage, undefined);
  assert.deepEqual(f.calls, ['lm_vocab_claim:undefined', 'pico_take:false']);
  assert.match(JSON.stringify(f.sent), /不會扣次數/);
});

test('silence: the cost is logged but nothing is kept', async () => {
  const f = fixture([MEMBER]);
  await secretaryGateway(voice(5000), f.deps({ text: '  ', duration: 5 }));
  assert.equal(f.rows.pico_messages, undefined);
  assert.equal(f.rows.pico_ai_usage.length, 1);
  assert.match(JSON.stringify(f.sent), /聽不出字/);
});

test('a minute or more is still 語音轉短影音, not written out here', () => {
  assert.equal(isShortVoice(voice(59999)), true);
  assert.equal(isShortVoice(voice(60000)), false);
  assert.equal(isShortVoice({ type: 'message', message: { type: 'text', text: 'hi' } }), false);
});

test('the words are tidied; a to-do title fits pico_events', () => {
  assert.equal(voiceClean('  明天  九點看牙醫 '), '明天 九點看牙醫');
  assert.equal(voiceClean('字'.repeat(600)).length, 500);
  assert.equal(fallbackTitle('記得繳停車費。'), '記得繳停車費');
  assert.equal(fallbackTitle('字'.repeat(300)).length, 80);
  assert.equal(voiceUsd(30), 0.003);
});

test('the purpose voice is allowed by the database', () => {
  const sql = readFileSync(new URL('../supabase/brain/migrations/20261221000100_pico_usage_voice.sql', import.meta.url), 'utf8');
  assert.match(sql, /'challenge_auto','voice'\)/);
});

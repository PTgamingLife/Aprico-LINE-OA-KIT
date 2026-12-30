import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { fallbackTitle, voiceClean, voiceKind, voiceParts, voiceUsd } from '../supabase/functions/_shared/aprico-sec-voice.ts';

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
          done.select = () => ({ order: async () => ({ data: list.map((x: any, i: number) => ({ id: 7 + i, created_at: '2026-12-21T03:18:00Z', ...x })), error: null }) });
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

test('語音的長短：1 分鐘以上算長的，超過 3 分鐘請分段', () => {
  assert.deepEqual([59999, 60000, 180000, 180001].map((ms) => voiceKind(voice(ms))), ['short', 'long', 'long', 'over']);
  assert.equal(voiceKind({ type: 'message', message: { type: 'text', text: 'hi' } }), null);
});

test('1 分鐘以上的語音整理成行程和待辦，不做成影片', async () => {
  const f = fixture([MEMBER, MEMBER]);
  const said = '今天拜訪客戶的重點先記一下。'.repeat(50) + '明天下午三點去郵局寄包裹。';
  await secretaryGateway(voice(150000), f.deps({ text: said, duration: 150 }, true, { events: [{ date: '2026-12-22', time: '15:00', end: '', title: '去郵局寄包裹', location: '' }], todos: [], memos: [], reminds: [] }));
  assert.equal(f.rows.line_oa_kit_sv_jobs, undefined);
  // 超過 500 字分成幾則存，一個字都不少
  assert.ok(f.rows.pico_messages.length === 2 && f.rows.pico_messages.every((m: any) => m.text.length <= 500));
  assert.equal(f.rows.pico_messages.map((m: any) => m.text).join(''), said);
  assert.deepEqual(f.rows.pico_events.map((r: any) => r.title), ['去郵局寄包裹']);
  assert.equal(f.rows.pico_ai_usage[0].usd, voiceUsd(150));
  assert.deepEqual(f.calls.filter((c) => c.startsWith('pico_take')), ['pico_take:false', 'pico_take:true']);
  const sent = JSON.stringify(f.sent);
  assert.match(sent, /記好了/);
  assert.match(sent, /15:00 去郵局寄包裹/); // 聽到的很長，整理的結果還是看得到
  assert.doesNotMatch(sent, /短影音|影片/);
});

test('長語音裡提到「提醒我」：整段都整理，不會只設一個提醒就丟掉其他的', async () => {
  const f = fixture([MEMBER, MEMBER]);
  await secretaryGateway(voice(90000), f.deps({ text: '明天早上九點提醒我開會。還有週五前要交報告。', duration: 90 }, true, { events: [], todos: ['週五前要交報告'], memos: [], reminds: [] }));
  assert.equal(f.rows.pico_messages.length, 1);
  assert.deepEqual(f.rows.pico_events.map((r: any) => r.title), ['週五前要交報告']);
});

test('超過 3 分鐘：請分段傳，不聽寫、不扣次數、不做影片', async () => {
  const f = fixture([MEMBER]);
  assert.equal(await secretaryGateway(voice(240000), f.deps({ text: 'x', duration: 240 })), true);
  assert.equal(f.whispered(), 0);
  assert.deepEqual([f.rows.pico_messages, f.rows.pico_ai_usage, f.rows.line_oa_kit_sv_jobs], [undefined, undefined, undefined]);
  assert.ok(!f.calls.some((c) => c.startsWith('pico_take')));
  assert.match(JSON.stringify(f.sent), /3 分鐘.*錄短影音/);
});

test('長的在句尾切開，沒有標點也不會超過上限', () => {
  const a = '這是一句話。'.repeat(100);
  assert.equal(voiceParts(a).join(''), a);
  assert.ok(voiceParts(a).every((p) => p.length <= 500 && p.endsWith('。')));
  assert.deepEqual(voiceParts('字'.repeat(1100)).map((p) => p.length), [500, 500, 100]);
  assert.equal(voiceParts('短的').length, 1);
  assert.deepEqual(voiceParts(' '), []);
});

test('the words are tidied; a to-do title fits pico_events', () => {
  assert.equal(voiceClean('  明天  九點看牙醫 '), '明天 九點看牙醫');
  assert.equal(voiceClean('字'.repeat(3000)).length, 2000);
  assert.equal(fallbackTitle('記得繳停車費。'), '記得繳停車費');
  assert.equal(fallbackTitle('字'.repeat(300)).length, 80);
  assert.equal(voiceUsd(30), 0.003);
});

test('the purpose voice is allowed by the database', () => {
  const sql = readFileSync(new URL('../supabase/brain/migrations/20261221000100_pico_usage_voice.sql', import.meta.url), 'utf8');
  assert.match(sql, /'challenge_auto','voice'\)/);
});

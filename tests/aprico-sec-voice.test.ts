import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { isShortVoice, voiceClean, voiceUsd } from '../supabase/functions/_shared/aprico-sec-voice.ts';

const U = 'U' + 'b'.repeat(32);
const voice = (ms: number) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'audio', id: '555', duration: ms } });
const MEMBER = { allowed: true, kind: 'member', left: 90, day_pct: 90, month_pct: 95 };

function fixture(take: any[]) {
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
        limit: (n: number) => (n === 1 ? q : Promise.resolve({ data: [] })),
        maybeSingle: async () => ({ data: null }),
        insert: (r: any) => ((rows[table] ??= []).push(...[r].flat()), Promise.resolve({ error: null })),
      };
      return q;
    },
  };
  let whispered = 0;
  const deps = (heard: unknown, ok = true) => ({
    authenticated: true,
    db,
    aiKey: 'k',
    whisperKey: 'w',
    now: () => Date.parse('2026-12-21T03:18:00Z'),
    audio: async (id: string) => (id === '555' ? { bytes: new Uint8Array([1, 2, 3]), type: 'audio/m4a' } : null),
    fetcher: (async (url: string) => {
      if (String(url).includes('audio/transcriptions')) return (whispered++, ok ? new Response(JSON.stringify(heard)) : new Response('{}', { status: 500 }));
      throw new Error('no AI call expected: ' + url);
    }) as any,
    reply: async (_t: string, m: any[]) => void sent.push(...m),
  });
  return { deps, sent, rows, calls, whispered: () => whispered };
}

test('a voice message under a minute is written out and kept like the same words typed', async () => {
  const f = fixture([MEMBER, { ...MEMBER, left: 89 }]);
  const ok = await secretaryGateway(voice(32000), f.deps({ text: '明天下午記得去郵局寄包裹，還有週五前交報告。', duration: 31.6 }));
  assert.equal(ok, true);
  assert.equal(f.whispered(), 1);
  // 存成一則訊息，等整理時間（或「整理」）整理成待辦
  assert.deepEqual(f.rows.pico_messages, [{ line_user_id: U, text: '明天下午記得去郵局寄包裹，還有週五前交報告。' }]);
  // Whisper 費用記進每月額度
  assert.equal(f.rows.pico_ai_usage.length, 1);
  assert.equal(f.rows.pico_ai_usage[0].purpose, 'voice');
  assert.equal(f.rows.pico_ai_usage[0].usd, voiceUsd(31.6));
  // 先看額度、回覆後才算一則
  assert.deepEqual(f.calls, ['pico_take:false', 'pico_take:false', 'pico_take:true']);
  // 回覆先說聽到什麼，再給「收到」卡
  assert.equal(f.sent[0].type, 'text');
  assert.match(f.sent[0].text, /我聽到：「明天下午記得去郵局寄包裹/);
  assert.match(JSON.stringify(f.sent[1]), /收到/);
});

test('saying 「整理」 by voice organises right away', async () => {
  const f = fixture([MEMBER]);
  await secretaryGateway(voice(2000), f.deps({ text: '整理。', duration: 1.2 }));
  assert.match(JSON.stringify(f.sent), /沒有要整理的訊息/);
  assert.equal(f.rows.pico_messages, undefined);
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
  assert.deepEqual(f.calls, ['pico_take:false']);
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

test('a single spoken command loses the full stop Whisper adds; long words keep theirs', () => {
  assert.equal(voiceClean(' 整理。 '), '整理');
  assert.equal(voiceClean('行事曆！'), '行事曆');
  assert.equal(voiceClean('明天九點看牙醫，記得帶健保卡。'), '明天九點看牙醫，記得帶健保卡。');
  assert.equal(voiceClean('字'.repeat(600)).length, 500);
  assert.equal(voiceUsd(30), 0.003);
});

test('the purpose voice is allowed by the database', () => {
  const sql = readFileSync(new URL('../supabase/brain/migrations/20261221000100_pico_usage_voice.sql', import.meta.url), 'utf8');
  assert.match(sql, /'challenge_auto','voice'\)/);
});

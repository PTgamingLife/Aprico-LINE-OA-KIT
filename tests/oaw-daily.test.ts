import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAY_LONG,
  SAY_SHORT,
  TTS_HOLD_USD,
  TTS_PITCH,
  TTS_RATE,
  clipSpoken,
  morningInput,
  morningOutput,
  nightInput,
  nightOutput,
  raisePitch,
  speak,
  speechUsd,
} from '../supabase/functions/_shared/oaw-daily.ts';

const NOW = Date.parse('2026-11-29T23:00:00Z'); // Monday 07:00 in Taipei
const events = [
  { day: '2026-11-30', time: '10:00', title: '跟王先生開會' },
  { day: '2026-12-01', time: '', title: '媽媽生日' },
];

test('morning input: a full briefing when today has something, ten seconds when it does not', () => {
  const full = morningInput({ events, todos: ['買牛奶'], notes: [{ day: '2026-11-29', text: '跑步五公里' }] }, NOW)!;
  assert.equal(full.short, false);
  assert.equal(full.input.today, '2026-11-30（週一）');
  assert.equal(full.input.length, 'long');
  // Only tomorrow's event and one todo: little to say.
  assert.equal(morningInput({ events: [events[1]], todos: ['買牛奶'] }, NOW)!.short, true);
  assert.equal(morningInput({ events: [] }, NOW)!.input.length, 'short');
  // Last night's mood is always worth a full reply.
  const mood = morningInput({ events: [], mood: { text: '有點累', score: 4 } }, NOW)!;
  assert.equal(mood.short, false);
  assert.deepEqual(mood.input.mood, { text: '有點累', score: 4 });
});

test('morning input is validated', () => {
  assert.equal(morningInput({}, NOW), null);
  assert.equal(morningInput({ events: [{ day: 'today', time: '', title: 'x' }] }, NOW), null);
  assert.equal(morningInput({ events: [], todos: ['x'.repeat(121)] }, NOW), null);
  assert.equal(morningInput({ events: [], notes: [{ day: 'x', text: 'y' }] }, NOW), null);
  assert.equal(morningInput({ events: [], mood: { text: 'x', score: 11 } }, NOW), null);
  assert.equal(morningInput({ events: [], persona: 'x'.repeat(801) }, NOW), null);
});

test('morning output: the spoken text is clipped at a sentence end, the card is trimmed', () => {
  const long = '早安。' + '今天要開會。'.repeat(80);
  const o = morningOutput({ headline: ' 早安 ', points: ['十點開會', '', 'a', 'b', 'c', 'd'], cheer: '加油', say: long }, { short: false })!;
  assert.ok(o.say.length <= SAY_LONG && o.say.endsWith('。'));
  assert.equal(o.points.length, 4);
  assert.equal(o.headline, '早安');
  assert.ok(morningOutput({ headline: '早安', points: [], cheer: '', say: long }, { short: true })!.say.length <= SAY_SHORT);
  assert.equal(morningOutput({ headline: '', points: [], cheer: '', say: '早安' }, { short: true }), null);
  assert.equal(morningOutput({ headline: '早安', points: [], cheer: '', say: ' ' }, { short: true }), null);
  assert.equal(clipSpoken('沒有句號的一段話', 4), '沒有句號');
});

test('night input and output', () => {
  assert.deepEqual(nightInput({ plans: ' 明天三點開會 ', mood: '', score: 8 }), { plans: '明天三點開會', mood: '', score: 8 });
  assert.deepEqual(nightInput({}), { plans: '', mood: '', score: 0 });
  assert.equal(nightInput({ score: 11 }), null);
  assert.equal(nightInput({ mood: 'x'.repeat(501) }), null);
  assert.deepEqual(nightOutput({ say: ' 辛苦了，\n早點休息。 ' }), { say: '辛苦了， 早點休息。' });
  assert.equal(nightOutput({ say: '' }), null);
});

/** Raw speech as the API sends it: 24 kHz, 16-bit, mono. */
const pcm = (seconds: number) => new Uint8Array(TTS_RATE * 2 * seconds);
const encode = async (samples: Int16Array) => new Uint8Array(samples.length >> 4 || 1);

test('the voice is raised by resampling, and speech is billed by the character', () => {
  const up = raisePitch(Int16Array.from({ length: 1190 }, (_, i) => i));
  assert.equal(up.length, 1000);
  assert.equal(up[0], 0);
  assert.equal(up[100], 119);
  assert.equal(up[999], 1189);
  assert.equal(speechUsd(300), 0.009);
  assert.equal(speechUsd(2), 0.001);
  assert.equal(speechUsd(5000), TTS_HOLD_USD); // never more than what was held
});

function quotaDb(reserve: unknown = { reserved: 1 }) {
  const calls: any[] = [];
  return {
    calls,
    rpc: async (name: string, args: any) => {
      calls.push({ name, args });
      return name === 'line_oa_kit_quota_reserve' ? { data: reserve } : { data: 0 };
    },
  };
}
const request = { id: 'oaw-speak:p:r', projectId: 'p', subject: 'U' + 'b'.repeat(32), text: '早安' };

test('speech is held first and charged by the length of the text', async () => {
  const db = quotaDb();
  const r = await speak(db, 'k', request, (async (_u: string, init: any) => {
    const sent = JSON.parse(init.body);
    assert.equal(sent.input, '早安');
    assert.equal(sent.response_format, 'pcm');
    return new Response(pcm(30));
  }) as any, encode);
  assert.equal(r.ms, Math.round((Math.floor((TTS_RATE * 30) / TTS_PITCH) / TTS_RATE) * 1000));
  assert.deepEqual(db.calls.map((c) => c.name), ['line_oa_kit_quota_reserve', 'line_oa_kit_quota_settle_usd']);
  assert.equal(db.calls[0].args.p_max_usd, TTS_HOLD_USD);
  assert.equal(db.calls[1].args.p_usd, 0.001);
});

test('speech: no quota means no call; a refusal is free; an unknown outcome keeps the hold', async () => {
  let called = 0;
  const count = (async () => (called++, new Response(pcm(1)))) as any;
  await assert.rejects(speak(quotaDb({ error: 'points_insufficient' }), 'k', request, count), /points_insufficient/);
  await assert.rejects(speak(quotaDb(), '', request, count), /platform_ai_unavailable/);
  assert.equal(called, 0);
  const refused = quotaDb();
  await assert.rejects(speak(refused, 'k', request, (async () => new Response('no', { status: 400 })) as any), /platform_ai_incomplete/);
  assert.equal(refused.calls[1].args.p_usd, 0);
  const broken = quotaDb();
  await assert.rejects(speak(broken, 'k', request, (async () => { throw Error('network'); }) as any), /network/);
  assert.equal(broken.calls[1].args.p_usd, null);
});

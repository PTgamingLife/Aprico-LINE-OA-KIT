import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lmCheerBlock, lmCheers, lmCheerStep } from '../supabase/functions/_shared/lm-cheer.ts';
import { secTick } from '../supabase/functions/_shared/aprico-sec-tick.ts';

const id = (c: string) => 'U' + c.repeat(32);
const [A, B, S, T, F, OFF, MUTE] = ['a', 'b', 'c', 'd', 'e', 'f', '1'].map(id);
const at = (t: string) => Date.parse(t + '+08:00');
const iso = (t: string) => new Date(at(t)).toISOString();

function fakeDb(tables: Record<string, any[]>, fail: string[] = []) {
  const from = (table: string) => {
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select', patch: any = null;
    const run = () => {
      if (fail.includes(table)) return { data: null, error: { message: 'down' } };
      const hit = (tables[table] ??= []).filter((r) => where.every((w) => w(r)));
      if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
      if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
      return { data: hit.map((r) => ({ ...r })), count: hit.length, error: null };
    };
    const q: any = {
      select: () => q, order: () => q, limit: () => q, gt: () => q,
      delete: () => ((mode = 'delete'), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      insert: async (v: any) => ((tables[table] ??= []).push(...[v].flat()), { error: null }),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] != null && r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      maybeSingle: async () => ({ data: run().data?.[0] ?? null }),
      then: (ok: any) => ok(run()),
    };
    return q;
  };
  return { from, rpc: async () => ({ data: null }) };
}
let calls = 0;
async function tick(tables: Record<string, any[]>, taipei: string, fail: string[] = []) {
  const t = createHash('sha256').update(taipei + fail).digest('hex');
  tables.pico_ticks = [{ token_hash: createHash('sha256').update(t).digest('hex') }];
  const pushed: [string, any[]][] = [];
  await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': t } }), fakeDb(tables, fail), 'k', async (to, m) => void pushed.push([to, m]), at(taipei) + 2000,
    (async () => { calls++; throw Error('no AI here'); }) as any);
  return pushed;
}

const friends = { id: 'c1', goal: '每天關心五個朋友', category: 'contacts', process: '每天挑 3 位朋友，各傳一則問候\n每天回覆 1 則積壓的訊息\n每天寫 1 筆人脈筆記', metric_unit: '人', daily_target: '3', direction: 'up', start_date: '2026-12-19', end_date: '2026-12-25', status: 'active' };
const drinks = { id: 'c2', goal: '少喝含糖飲料', category: 'health', process: null, metric_unit: '杯', daily_target: 1, direction: 'down', start_date: '2026-12-22', end_date: '2026-12-28', status: 'active' };
const mem = (challenge_id: string, member_id: string, role = 'partner', over: object = {}) => ({ challenge_id, member_id, role, status: 'accepted', accepted_at: iso('2026-12-18T10:00:00'), ...over });
const ck = (challenge_id: string, member_id: string, day_no: number, value: number) => ({ challenge_id, member_id, day_no, value });

test('the step of the day: one 做法 a day in turn, without 每天, never longer than 40', () => {
  assert.equal(lmCheerStep(friends.process, 1), '挑 3 位朋友，各傳一則問候');
  assert.equal(lmCheerStep(friends.process, 2), '回覆 1 則積壓的訊息');
  assert.equal(lmCheerStep(friends.process, 4), '挑 3 位朋友，各傳一則問候');
  assert.equal(lmCheerStep('1. 每天走路 30 分鐘。', 3), '走路 30 分鐘');
  assert.equal(lmCheerStep('3 位朋友各問一句', 1), '3 位朋友各問一句');
  assert.equal(lmCheerStep(null, 1), '');
  assert.equal(lmCheerStep('先把手機放到另一個房間裡面去，' + '很長'.repeat(30), 1), '先把手機放到另一個房間裡面去');
  assert.ok(lmCheerStep('很長'.repeat(40), 1).length <= 40);
});

test('what it says follows the person’s own numbers up to yesterday', () => {
  const say = (day: number, ks: [number, number][], joined = 1, c: any = friends) => lmCheerBlock(c, day, ks.map(([d, v]) => ck(c.id, A, d, v)), joined);
  assert.match(say(1, []), /第 1\/7 天[\s\S]*第一步最難[\s\S]*今天目標 3 人，先從這一步開始：挑 3 位朋友/);
  assert.match(say(3, [[2, 5]]), /昨天 5 人，/);
  assert.match(say(4, [[1, 3], [2, 3], [3, 4]]), /連續 3 天達標/);
  assert.match(say(4, [[3, 1]]), /昨天做到 1 人/);
  assert.match(say(3, [[1, 3], [2, 0]]), /老實記下來/);
  assert.match(say(6, [[1, 3], [2, 0], [3, 3]]), /昨天(沒看到你的打卡|空了一天)/);
  assert.match(say(7, [[1, 3], [2, 3], [4, 1], [6, 3]]), /到昨天你已經達標 3 天/);
  assert.doesNotMatch(say(7, []), /達標/);
  // Today's own number (打卡 before the 早安) is not taken for yesterday's.
  assert.match(say(3, [[3, 3]]), /昨天(沒看到你的打卡|空了一天)/);
  // Joined late: the days before are not called missed.
  assert.match(say(3, [], 3), /你加入的第一天/);
  assert.doesNotMatch(say(3, [], 3), /昨天/);
  // 越少越好: at or under the target is met.
  assert.match(say(3, [[2, 0]], 1, drinks), /昨天 0 杯，(達標|有做到)[\s\S]*守在 1 杯以內。$/);
  assert.match(say(3, [[2, 3]], 1, drinks), /比目標多了一些/);
  for (let d = 1; d <= 7; d++) {
    const t = say(d, [[1, 3], [2, 1], [3, 0]]);
    assert.ok(t.length <= 130, t);
    assert.equal(t.split('\n').length, 3);
  }
});

test('players only, running ones only, each sees only their own', async () => {
  const tables = {
    lm_challenges: [friends, drinks, { ...friends, id: 'p', status: 'pending' }, { ...friends, id: 'x', status: 'cancelled' }, { ...friends, id: 'z', start_date: '2026-12-10', end_date: '2026-12-16' }],
    lm_challenge_members: [mem('c1', A, 'owner'), mem('c1', B), mem('c1', S, 'supervisor'), mem('c1', T, 'partner', { status: 'invited' }), mem('p', T), mem('x', T), mem('z', T), mem('c2', A)],
    lm_challenge_checkins: [ck('c1', A, 5, 3), ck('c1', B, 5, 1)],
  };
  const m = await lmCheers(fakeDb(tables), [A, B, S, T], '2026-12-24');
  assert.deepEqual([...m.keys()].sort(), [A, B]);
  assert.match(m.get(A)!, /昨天 3 人/);
  assert.match(m.get(A)!, /少喝含糖飲料（第 3\/7 天）/); // two challenges, one text
  assert.match(m.get(B)!, /昨天做到 1 人/);
  assert.equal((await lmCheers(fakeDb(tables), [B], '2026-12-24')).has(A), false);
  assert.equal((await lmCheers(fakeDb(tables), [], '2026-12-24')).size, 0);
  // Five at once: three are written, the rest counted.
  const many = { lm_challenges: [1, 2, 3, 4, 5].map((n) => ({ ...friends, id: 'm' + n })), lm_challenge_members: [1, 2, 3, 4, 5].map((n) => mem('m' + n, A)), lm_challenge_checkins: [] };
  assert.match((await lmCheers(fakeDb(many), [A], '2026-12-24')).get(A)!, /另外還有 2 個挑戰/);
  await assert.rejects(lmCheers(fakeDb(tables, ['lm_challenge_checkins']), [A], '2026-12-24'));
});

const world = () => {
  const paid = [A, B, S, OFF, MUTE].map((line_subject) => ({ line_subject, status: 'active', paid_until: '2027-06-01' }));
  const u = (line_user_id: string, settings: object = {}, over: object = {}) => ({ line_user_id, settings, trial_until: null, ...over });
  return {
    line_oa_kit_subscriptions: paid,
    pico_users: [
      u(A), u(B, { cal: { morning: { on: true, time: '08:00' } }, todo: { morning: { on: true, time: '09:30' } } }), u(S),
      u(T, {}, { trial_until: iso('2026-12-26T10:00:00') }), u(F, {}, { trial_until: iso('2026-12-01T10:00:00') }),
      u(OFF, { cal: { morning: { on: false, time: '07:00' } }, todo: { morning: { on: false, time: '08:00' } } }), u(MUTE, { remind: false }),
    ],
    pico_messages: [], ob_queue: [] as any[], tg_events: [],
    pico_events: [{ id: 1, line_user_id: A, kind: 'event', day: '2026-12-24', time: '10:00', title: '開會', archived: false }],
    lm_challenges: [friends],
    lm_challenge_members: [mem('c1', A, 'owner'), ...[B, T, F, OFF, MUTE].map((x) => mem('c1', x)), mem('c1', S, 'supervisor')],
    lm_challenge_checkins: [ck('c1', A, 5, 3)],
  } as Record<string, any[]>;
};

test('sec-tick: one push with the 早安, also with nothing on the calendar; members and trial only; no AI', async () => {
  const tables = world();
  tables.ob_queue.push({ id: 1, to_user: B, kind: 'lm_note', messages: [{ type: 'text', text: '朋友確認了你的打卡' }], sent_at: null, created_at: iso('2026-12-23T22:00:00') });
  const p7 = await tick(tables, '2026-12-24T07:00:00');
  assert.deepEqual(p7.map((x) => x[0]).sort(), [A, T].sort()); // S supervises, F's trial is over, OFF has no 早安, MUTE no pushes
  const a = p7.find((x) => x[0] === A)![1];
  assert.equal(a.length, 1);
  assert.match(a[0].text, /^☀️ 早安，今天的安排：\n10:00 開會\n\n🏁 每天關心五個朋友（第 6\/7 天）/);
  assert.match(p7.find((x) => x[0] === T)![1][0].text, /^☀️ 早安！\n\n🏁/);
  const p8 = await tick(tables, '2026-12-24T08:00:00');
  assert.deepEqual(p8.map((x) => x[0]), [B]);
  assert.match(p8[0][1][0].text, /^☀️ 早安！\n\n🏁[\s\S]*朋友確認了你的打卡$/);
  assert.equal((await tick(tables, '2026-12-24T09:30:00')).length, 0); // once a day
  assert.equal((await tick(tables, '2026-12-26T07:00:00')).length, 0); // the challenge is over: back to 有事才傳
  assert.equal(calls, 0);
});

test('sec-tick: a failed challenge read leaves the 早安 as it was', async () => {
  const p = await tick(world(), '2026-12-24T07:00:00', ['lm_challenges']);
  assert.deepEqual(p.map((x) => x[0]), [A]);
  assert.equal(p[0][1][0].text, '☀️ 早安，今天的安排：\n10:00 開會');
});

test('體重、體脂的舊挑戰：不說達標，也不說少一點就是進步；新規則的由 lm-habit 寫，不重複', async () => {
  const body = { ...drinks, goal: '每天量體重', metric_name: '體重', metric_unit: 'kg', daily_target: 60 };
  for (const v of [59, 63]) assert.doesNotMatch(lmCheerBlock(body as any, 3, [ck('c2', A, 2, v)]), /達標|進步|60|63|59/);
  const tables = { lm_challenges: [{ ...friends, lm_rules: 2 }], lm_challenge_members: [mem('c1', A, 'owner')], lm_challenge_checkins: [] };
  assert.equal((await lmCheers(fakeDb(tables), [A], '2026-12-24')).size, 0);
});

test('新規則的挑戰：早上併進早安，晚上明天沒行程也送復盤卡，都只有一次推播；沒有推播資格的人不送', async () => {
  const habit = (member: string) => ({
    id: '00000000-0000-4000-8000-000000000001', member, role: 'owner', goal: '每天聯絡 3 個人', category: 'contacts', mode: 'contacts', setup: { purpose: '找合作' }, process: null, metric: '聯絡人數', unit: '人',
    base: 3, target: 3, direction: 'up', status: 'active', round: 1, start: '2026-12-23', end: '2026-12-29', day: 2, joined: 1, paused: false, muted: false, remind: 'both', asked: false, players: 1, total: 1,
    rounds: [{ r: 1, s: '2026-12-23', e: '2026-12-29' }], days: [{ r: 1, d: 1, v: 3, ok: true }], rv: [],
  });
  const run = async (taipei: string) => {
    const tables: any = { line_oa_kit_subscriptions: [{ line_subject: A, status: 'active', paid_until: '2027-12-31' }] };
    const t = createHash('sha256').update('habit' + taipei).digest('hex');
    tables.pico_ticks = [{ token_hash: createHash('sha256').update(t).digest('hex') }];
    const pushed: [string, any[]][] = [];
    const db: any = { ...fakeDb(tables), rpc: async (n: string, a: any) => ({ data: n === 'lm_habit_load' ? [habit(A), habit(F)].filter((h) => a.p_users.includes(h.member)) : null, error: null }) };
    await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': t } }), db, 'k', async (to, m) => void pushed.push([to, m]), at(taipei) + 2000, (async () => { throw Error('no AI here'); }) as any);
    return pushed;
  };
  const morning = await run('2026-12-24T07:00:00');
  assert.deepEqual(morning.map((x) => x[0]), [A]);
  assert.match(morning[0][1][0].text, /今天聯絡 3 人，目的是找合作/);
  const night = await run('2026-12-24T21:00:00');
  assert.deepEqual(night.map((x) => x[0]), [A]);
  assert.match(night[0][1].at(-1).altText, /今天聯絡了幾人/);
  assert.deepEqual(await run('2026-12-24T15:00:00'), []);
});

test('職場英文：晚上的單字卡、早上作答卡都併進那一則；早安和明天行程是空的也送；一人一次推播', async () => {
  const st = (user: string, today: string, set: any) => ({ user, member: true, on: true, level: 'low', consent: true, pos: 5, today, set, due: [], recent: [], ch: null });
  const run = async (taipei: string, set: any) => {
    const tables: any = { line_oa_kit_subscriptions: [{ line_subject: A, status: 'active', paid_until: '2027-12-31' }] };
    const t = createHash('sha256').update('vocab' + taipei).digest('hex');
    tables.pico_ticks = [{ token_hash: createHash('sha256').update(t).digest('hex') }];
    const pushed: [string, any[]][] = [];
    const rpc = async (n: string, a: any) => ({
      data: n === 'lm_vocab_state' ? a.p_users.map((u: string) => st(u, taipei.slice(0, 10), set)) : n === 'lm_vocab_give' ? { ok: true, id: 4, words: a.p_words, review: null } : n === 'lm_vocab_round' ? { ok: true } : null, error: null,
    });
    const db: any = { ...fakeDb(tables), rpc, storage: { from: () => ({ createSignedUrl: async (p: string) => ({ data: { signedUrl: 'https://s/' + p } }) }) } };
    await secTick(new Request('https://x/sec-tick', { method: 'POST', headers: { 'x-sec-tick': t } }), db, 'k', async (to, m) => void pushed.push([to, m]), at(taipei) + 2000, (async () => { throw Error('no AI here'); }) as any);
    return pushed;
  };
  const set = { id: 3, words: ['airport', 'passport', 'luggage', 'suitcase', 'umbrella'], review: null, quiz: true, given: '2026-12-23', done: false, answered: 0 };
  const night = await run('2026-12-24T21:00:00', { ...set, done: true });
  assert.deepEqual(night.map((x) => x[0]), [A]);
  assert.match(night[0][1][0].text, /今晚的五個字.*停止英文/);
  assert.match(JSON.stringify(night[0][1][1].contents), /開始學.*vocab\.html\?set=4/);
  const morning = await run('2026-12-24T07:00:00', set);
  assert.deepEqual(morning.map((x) => x[0]), [A]);
  assert.match(JSON.stringify(morning[0][1]), /開始作答/);
  assert.equal((await run('2026-12-24T12:00:00', set)).length, 0);
});

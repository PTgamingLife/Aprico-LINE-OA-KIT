// 群組「挑戰結束」：什麼時候觸發、誰能用、確認卡、成績卡；圖表頁的「目前分數」。
import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as any).Deno ??= { env: { get: () => undefined } };
const { lmGroupOA } = await import('../supabase/functions/_shared/lm-challenge-oa.ts');
const { lmbModel } = await import('../src/challenge-board-model.js');

const ME = 'U' + 'a'.repeat(32), F = 'U' + 'b'.repeat(32), G = 'C' + '1'.repeat(32), G2 = 'C' + '2'.repeat(32);
const CH = '11111111-1111-4111-8111-111111111111', CH2 = '22222222-2222-4222-8222-222222222222';
const NOW = Date.parse('2026-12-28T10:00:00Z');
const one = (o: any = {}) => ({ id: CH, goal: '每天聯絡 3 個人', status: 'active', owner_id: ME, group_id: G, created_at: '2026-12-25T01:00:00Z', ...o });

function world(list: any[], answer: (a: any) => any = () => ({ ok: true, dry: true, goal: '每天聯絡 3 個人', status: 'active', day_no: 4, rules: 1 })) {
  const calls: any[] = [];
  const db: any = {
    rpc: async (n: string, a: any) => (calls.push([n, a]), { data: answer(a), error: null }),
    from: (t: string) => {
      const w: ((r: any) => boolean)[] = [];
      const q: any = {
        select: () => q, order: () => q, limit: () => q, delete: () => q, upsert: () => q,
        eq: (c: string, v: any) => (w.push((r) => r[c] === v), q), in: (c: string, v: any[]) => (w.push((r) => v.includes(r[c])), q),
        maybeSingle: async () => ({ data: null }),
        then: (a: any, b: any) => Promise.resolve({ data: t === 'lm_challenges' ? list.filter((r) => w.every((f) => f(r))) : [] }).then(a, b),
      };
      return q;
    },
  };
  const deps: any = { now: NOW, gid: G, who: async () => '阿發', limit: () => ({}), memberUrl: '' };
  return {
    calls,
    say: (text: string, uid = ME) => lmGroupOA({ type: 'message', message: { type: 'text', text } }, uid, db, deps),
    tap: (data: string, uid = ME) => lmGroupOA({ type: 'postback', postback: { data: 'lm_ch=' + data } }, uid, db, deps),
  };
}
const body = (m: any) => m.contents.body.contents[0].text as string;
const acts = (m: any) => m.contents.footer.contents.map((b: any) => b.action.data ?? b.action.uri);

test('整則訊息剛好是「挑戰結束」才觸發，聊天提到不會', async () => {
  const w = world([one()]);
  for (const t of ['挑戰結束了', '挑戰結束！', '挑戰結束？', '這次挑戰結束後去吃飯', '我的挑戰結束', '挑戰 結束', '結束挑戰', '停止挑戰', '挑戰結束 +1', '「挑戰結束」', '皮可 挑戰結束', '挑戰結束\n辛苦了'])
    assert.equal(await w.say(t), null, t);
  assert.equal(w.calls.length, 0);
  const [card] = (await w.say(' 挑戰結束 '))!;
  assert.match(card.contents.header.contents[0].text, /要結束這個挑戰嗎/);
  assert.equal(w.calls[0][1].p_dry, true);
});

test('群組沒有挑戰時不回話；別的群組的不算', async () => {
  assert.equal(await world([]).say('挑戰結束'), null);
  assert.equal(await world([one({ status: 'done' })]).say('挑戰結束'), null);
  assert.equal(await world([one({ group_id: G2 })]).say('挑戰結束'), null);
});

test('只有發起人：別人打字、別人按按鈕都擋下來', async () => {
  const w = world([one()], () => ({ error: 'not_owner' }));
  assert.deepEqual((await w.say('挑戰結束', F))!.map((m: any) => m.text), ['只有發起人可以結束這個挑戰喔。']);
  assert.equal(w.calls.length, 0);
  assert.equal((await w.tap(`ey:${CH}`, F))![0].text, '只有發起人可以結束這個挑戰喔。');
  assert.equal(w.calls[0][1].p_member, F);
  assert.equal(w.calls[0][1].p_group, G);
});

test('確認卡：按「不結束」不會動，按「結束挑戰」才結束', async () => {
  const w = world([one()]);
  const [card] = (await w.say('挑戰結束'))!;
  assert.match(body(card), /第 4\/7 天/);
  assert.match(body(card), /不能恢復/);
  assert.match(body(card), /還沒確認的不會算進分數/);
  assert.deepEqual(acts(card), [`lm_ch=en:${CH}`, `lm_ch=ey:${CH}`]);
  assert.match((await w.tap(`en:${CH}`))![0].text, /繼續進行/);
  assert.ok(w.calls.every((c) => c[1].p_dry === true));
  await w.tap(`ey:${CH}`);
  assert.equal(w.calls.at(-1)[1].p_dry, false);
  const n = world([one()], () => ({ ok: true, dry: true, goal: 'x', status: 'active', day_no: 2, rules: 2 }));
  assert.doesNotMatch(body((await n.say('挑戰結束'))![0]), /確認過的打卡/);
});

test('同一個群組有兩個自己發起的挑戰：先問哪一個', async () => {
  const w = world([one(), one({ id: CH2, goal: '每天走路 30 分鐘' })]);
  const [m] = (await w.say('挑戰結束'))!;
  assert.deepEqual(m.quickReply.items.map((i: any) => i.action.data), [`lm_ch=eg:${CH}`, `lm_ch=eg:${CH2}`]);
  assert.equal(w.calls.length, 0);
  assert.match(body((await w.tap(`eg:${CH2}`))![0]), /要|第 4\/7 天/);
});

test('成績卡：名次、分數、沒確認的另外列出、看分數按鈕', async () => {
  const view = 'ab'.repeat(24);
  const w = world([one()], () => ({
    ok: true, goal: '每天聯絡 3 個人', day_no: 4, rules: 1, view, view_until: '2027-01-03',
    scores: [{ name: '阿發', days: 2, score: 166.7, wait: 0 }, { name: '小明', days: 0, score: 0, wait: 2 }],
  }));
  const [card] = (await w.tap(`ey:${CH}`))!;
  assert.equal(card.contents.header.contents[0].text, '🏁 挑戰已結束');
  assert.match(body(card), /做到第 4\/7 天/);
  assert.match(body(card), /1\. 阿發　166\.7 分（2 天）/);
  assert.match(body(card), /2\. 小明　0 分（0 天）\n.*另有 2 天沒確認，沒有算/);
  assert.match(body(card), /可以看到 1\/3/);
  assert.match(acts(card)[0], new RegExp(`challenge\\.html#lmb_v=${view}$`));
});

test('十個人、名字和目標都很長，也放得進一張卡', async () => {
  const w = world([one()], () => ({
    ok: true, goal: '目'.repeat(200), day_no: 7, rules: 1, view: 'ab'.repeat(24), view_until: '2027-01-03',
    scores: Array.from({ length: 10 }, () => ({ name: '名'.repeat(40), days: 7, score: 699.9, wait: 7, success: true, xp: 100 })),
  }));
  const [card] = (await w.tap(`ey:${CH}`))!;
  assert.match(body(card), /分數頁可以看到 1\/3。$/);
  assert.match(body(card), /10\. /);
});

test('已經結束、還沒開始、讀不到資料時都有一句話', async () => {
  assert.match((await world([one()], () => ({ error: 'already_closed' })).tap(`ey:${CH}`))![0].text, /已經結束了/);
  assert.match((await world([one()], () => ({ ok: true, cancelled: true, goal: 'x' })).tap(`ey:${CH}`))![0].text, /還沒開始，已經取消/);
  assert.match((await world([one()], () => null).tap(`ey:${CH}`))![0].text, /稍後再按一次/);
  assert.match(body((await world([one({ status: 'pending' })], () => ({ ok: true, status: 'pending', goal: 'x', day_no: 1, rules: 2 })).say('挑戰結束'))![0]), /就是取消，不會有分數/);
});

const board = (ch: any, members: any[]) => lmbModel({
  lmb_challenge: { goal: 'g', metric_name: '人數', metric_unit: '人', daily_target: 3, direction: 'up', days: 7, day_no: 4, status: 'done', lm_rules: 1, ...ch }, lmb_members: members });
const people = [
  { label: '小明', role: 'partner', me: false, days: [{ day: 1, value: 3, confirmed: false }, { day: 2, value: 2, confirmed: false }], result: { confirmed_days: 0, total_score: 0 } },
  { label: '阿發', role: 'owner', me: false, days: [{ day: 1, value: 3, confirmed: true }, { day: 2, value: 2, confirmed: true }], result: { confirmed_days: 2, total_score: 166.7 } },
];

test('圖表頁：提早結束才有目前分數，自然滿 7 天的照舊', () => {
  const m = board({ lm_ended: true }, people);
  assert.equal(m.ended, true);
  assert.deepEqual(m.scores.map((r: any) => [r.label, r.score, r.confirmedDays, r.waitDays]), [['阿發', 166.7, 2, 0], ['小明', 0, 0, 2]]);
  assert.equal(m.me, null);
  assert.equal(m.rows[0].cells[3].state, 'missed');
  assert.equal(m.rows[0].cells[4].state, 'future');
  const n = board({ day_no: 7 }, people);
  assert.equal(n.ended, false);
  assert.deepEqual(n.scores, []);
});

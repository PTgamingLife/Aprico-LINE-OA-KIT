import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as any).Deno ??= { env: { get: () => undefined } };
import { promoAsk, promoBare } from '../supabase/functions/_shared/aprico-promo-model.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { groupGateway } from '../supabase/functions/_shared/aprico-sec-group.ts';
import { operatorGateway } from '../supabase/functions/_shared/aprico-operator.ts';
import { pclInbound } from '../supabase/functions/_shared/pico-chatlog.ts';
import { isHowTo, PICO_GUIDE } from '../supabase/functions/_shared/pico-guide.ts';

const U = 'U' + 'a'.repeat(32);
const G = 'C' + '1'.repeat(32);
const CODE = 'TEST2099'; // 測試用，不是真的碼
const NOW = Date.parse('2026-12-30T04:00:00Z');

/** redeem：line_oa_kit_promo_redeem 的回答；live：現在有沒有有效的碼；real：資料庫裡有沒有這組。 */
function fixture(redeem: any, { live = true, real = false, ask = null as string | null } = {}) {
  const calls: any[] = [], sent: any[] = [], wrote: any[] = [], ai: any[] = [];
  const db = {
    rpc: async (name: string, args: any) => {
      calls.push([name, args]);
      if (name === 'line_oa_kit_promo_redeem') return redeem instanceof Error ? { data: null, error: { message: redeem.message } } : { data: redeem, error: null };
      if (name === 'line_oa_kit_quota_status') return { data: { paid: true, paidUntil: '2027-02-15' } };
      if (name === 'pico_take') return { data: { allowed: true, kind: 'paid' } };
      return { data: null };
    },
    from: (table: string) => {
      let hash = false;
      const one = () => {
        if (table === 'line_oa_kit_promo_codes') return (hash ? real : live) ? { code_hash: 'x' } : null;
        if (table === 'pico_users') return { settings: {}, pico_ask: ask, pico_ask_until: ask ? '2026-12-30T04:05:00Z' : null };
        return null;
      };
      const q: any = new Proxy({}, {
        get: (_t, k) => {
          if (k === 'then') return (ok: any) => ok({ data: [], count: 0, error: null });
          if (k === 'maybeSingle') return async () => ({ data: one() });
          if (k === 'insert') return async (rows: any) => (wrote.push([table, ...[rows].flat()]), { error: null });
          if (k === 'eq') return (c: string) => ((hash ||= c === 'code_hash'), q);
          return () => q;
        },
      });
      return q;
    },
  };
  const deps: any = {
    authenticated: true, db, aiKey: 'k', now: () => NOW,
    fetcher: async (...a: any[]) => (ai.push(a), new Response('{}', { status: 500 })),
    reply: async (_t: string, m: any[]) => void sent.push(...m),
    push: async () => assert.fail('加值不用推播'),
  };
  const redeemed = () => calls.filter((c) => c[0] === 'line_oa_kit_promo_redeem').map((c) => c[1]);
  return { deps, calls, sent, wrote, ai, redeemed };
}
const dm = (text: string) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', id: '1', text } });
const inGroup = (text: string) => ({ ...dm(text), source: { type: 'group', groupId: G, userId: U } });
const quiet = (f: any) => assert.deepEqual([f.wrote, f.ai], [[], []], '不存、不送 AI');

test('看得出是在輸入加值碼：單獨打碼、前面加字、大小寫、全形、空白', () => {
  for (const t of [CODE, 'test2099', ' TEST2099\n', 'ＴＥＳＴ２０９９', '皮可 TEST2099'])
    assert.deepEqual([promoAsk(t)?.code.toUpperCase(), promoAsk(t)?.explicit], [CODE, false], t);
  for (const t of ['加值碼 TEST2099', '加值碼：TEST2099', '加值碼TEST2099', '加值 TEST2099', '我的加值碼是 TEST2099', '輸入加值碼「TEST2099」', '皮可，加值碼 TEST2099', '兌換碼 TEST2099', '加值碼 TEST 2099', '我要用加值碼 TEST2099。'])
    assert.deepEqual([promoAsk(t)?.code, promoAsk(t)?.explicit], [CODE, true], t);
  assert.equal(promoAsk('加值碼 新年快樂')?.code, '新年快樂'); // 營運者自訂的中文碼要先說「加值碼」
  assert.equal(promoAsk('加值碼 HELLO')?.code, 'HELLO');
  for (const t of ['加值碼', '輸入加值碼', '皮可 加值碼']) assert.equal(promoAsk(t)?.code, '', t);
});

test('平常的話不會被當成加值碼', () => {
  for (const t of ['加值碼是什麼', '加值碼怎麼用', '加值碼 怎麼輸入', '加值碼在哪裡輸入', '加值碼可以用幾次？', '加值', '我要加值', '加值 500', '幫我記加值碼發給王經理',
    '明天三點開會', '新年快樂', 'hello', 'airport', '80kg', '1000ml', '2026-12-30', '0912345678', 'iPhone 15 要送修', 'APR-7K2M', 'apr7k2m', 'GPT5', 'https://a.co/abc123'])
    assert.equal(promoAsk(t), null, t);
  assert.equal(promoBare('A'.repeat(40) + '1'), false);
});

test('打碼就加值：回覆寫到哪一天，不存、不送 AI、不扣則數', async () => {
  for (const said of ['test2099', `加值碼 ${CODE}`]) {
    const f = fixture({ ok: true, months: 1, paidUntil: '2027-02-15', plan: 'secretary' });
    assert.equal(await secretaryGateway(dm(said), f.deps), true);
    assert.equal(f.redeemed().length, 1);
    assert.equal(f.redeemed()[0].p_subject, U);
    assert.equal(f.redeemed()[0].p_code.toUpperCase(), CODE);
    assert.equal(f.sent.length, 1);
    assert.match(f.sent[0].altText, /加值成功：會員加值 1 個月，可以用到 2027\/02\/15。/);
    assert.doesNotMatch(JSON.stringify(f.sent), /test2099/i); // 回覆會進對話紀錄，不重複碼
    assert.ok(!f.calls.some((c) => c[0] === 'pico_take'));
    quiet(f);
  }
});

test('用過、過期、額滿、試太多次、資料庫出錯：各自說清楚，一樣不存、不送 AI', async () => {
  const cases: [any, string, RegExp][] = [
    [{ error: 'already' }, CODE, /每組每人一次，這次沒有再加。[\s\S]*你的會員到 2027\/02\/15/],
    [{ error: 'expired' }, CODE, /已經過期/],
    [{ error: 'full' }, CODE, /名額已經用完/],
    [{ error: 'navigator_member' }, CODE, /限秘書版/],
    [{ error: 'unknown' }, `加值碼 ${CODE}`, /找不到這組加值碼/],
    [{ error: 'too_many' }, `加值碼 ${CODE}`, /今天試太多次/],
    [new Error('timeout'), `加值碼 ${CODE}`, /暫時無法使用/],
    [new Error('timeout'), CODE, /暫時無法使用/],
  ];
  for (const [answer, said, want] of cases) {
    const f = fixture(answer);
    assert.equal(await secretaryGateway(dm(said), f.deps), true);
    assert.match(JSON.stringify(f.sent), want);
    quiet(f);
  }
  const f = fixture({ ok: true });
  await secretaryGateway(dm('加值碼'), f.deps);
  assert.match(JSON.stringify(f.sent), /把加值碼直接傳給我/);
  assert.equal(f.redeemed().length, 0);
});

test('單獨一個像碼的字但找不到：先說找不到，按「幫我記下來」才存', async () => {
  for (const [error, want] of [['unknown', /看起來像加值碼，但找不到/], ['too_many', /今天試太多次/]] as const) {
    const f = fixture({ error });
    assert.equal(await secretaryGateway(dm('TSET2099'), f.deps), true);
    assert.match(f.sent[0].altText, want);
    assert.deepEqual(f.sent[0].quickReply.items.map((i: any) => i.action.label), ['幫我記下來']);
    quiet(f);
    const tap = fixture(null);
    await secretaryGateway({ type: 'postback', replyToken: 'r', source: { type: 'user', userId: U }, postback: { data: f.sent[0].quickReply.items[0].action.data } }, tap.deps);
    assert.deepEqual(tap.wrote.map((w: any) => [w[0], w[1].text]), [['pico_messages', 'TSET2099']]);
  }
});

test('沒有有效的碼、或皮可正在等回答時：像碼的字照平常處理', async () => {
  for (const o of [{ live: false }, { ask: '要改哪些行程？' }]) {
    const f = fixture({ error: 'unknown' }, o);
    await secretaryGateway(dm('iPhone15'), f.deps);
    assert.doesNotMatch(JSON.stringify(f.sent), /加值碼/);
  }
});

test('群組：不兌換；明講加值碼請他私訊；貼真的碼不存、不送 AI、不出聲；不透露碼對不對', async () => {
  for (const real of [true, false])
    for (const said of [`加值碼 ${CODE}`, `皮可 ${CODE}`]) {
      const f = fixture({ ok: true }, { real });
      assert.equal(await groupGateway(inGroup(said), f.deps), true);
      assert.equal(f.sent.length, 1);
      assert.match(f.sent[0].text, /請私訊我輸入/);
      assert.equal(f.redeemed().length, 0);
      quiet(f);
    }
  const f = fixture({ ok: true }, { real: true });
  assert.equal(await groupGateway(inGroup(CODE), f.deps), true);
  assert.deepEqual([f.sent, f.redeemed()], [[], []]);
  quiet(f);
});

test('對話紀錄遮掉像碼的文字；一般訊息照記', () => {
  assert.equal(pclInbound(dm(CODE))?.text, '[像加值碼的文字]');
  assert.equal(pclInbound(dm(`加值碼 ${CODE}`))?.text, '[像加值碼的文字]');
  assert.equal(pclInbound(dm('加值碼怎麼用'))?.text, '加值碼怎麼用');
});

test('營運者打還有效的長期碼：不會被改成 15 分鐘，交給後面兌換', async () => {
  const f = fixture(null);
  const deps = { ...f.deps, operator: U, db: { rpc: async () => ({ data: null, error: { message: 'promo code is live' } }) } };
  assert.equal(await operatorGateway(dm(`加值碼 ${CODE}`), deps), false);
  assert.equal(f.sent.length, 0);
});

test('問「加值碼怎麼用」會帶使用說明', () => {
  assert.ok(isHowTo('加值碼怎麼用'));
  assert.match(PICO_GUIDE, /把拿到的加值碼直接私訊給我就加值/);
});

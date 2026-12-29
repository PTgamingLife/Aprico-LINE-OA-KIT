// 單字網頁（lm_vocab_）：只給本人收過的字、網址 1 小時、看完那一張說什麼；發音一次只播一個。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { lmvPlayer } from '../src/lm-vocab-player.js';
import { LMV_PAGE_ACTIONS, lmvPageAction } from '../supabase/functions/_shared/lm-vocab-page.ts';

const ME = 'U' + 'a'.repeat(32), OTHER = 'U' + 'b'.repeat(32);
const NOW = Date.parse('2027-01-05T13:00:00Z'); // 台灣 21:00
const row = (o: any) => ({ lm_user_id: ME, lm_words: ['airport', 'passport', 'luggage', 'suitcase', 'umbrella'], lm_review: null, lm_quiz: true, lm_given_on: '2027-01-05', lm_done_at: null, ...o });
function world(rows: any[], fail: { sets?: boolean; urls?: boolean } = {}) {
  const signed: any[] = [];
  const db: any = {
    from: (t: string) => {
      assert.equal(t, 'lm_vocab_sets');
      let out = [...rows];
      const q: any = {
        select: () => q, eq: (k: string, v: any) => ((out = out.filter((x) => x[k] === v)), q), order: () => ((out = out.sort((a, b) => b.id - a.id)), q),
        limit: (n: number) => ((out = out.slice(0, n)), q), then: (ok: any) => ok(fail.sets ? { data: null, error: {} } : { data: out, error: null }),
      };
      return q;
    },
    storage: { from: (b: string) => ({ createSignedUrls: async (p: string[], sec: number) => (signed.push([b, p, sec]), fail.urls ? { data: null, error: {} } : { data: p.map((x) => ({ signedUrl: `https://s/${b}/${x}?t` })), error: null }) }) },
  };
  return { db, signed };
}
const respond = (body: unknown, status = 200) => Response.json(body, { status });
const ask = async (b: any, w: any, uid = ME) => {
  const r = await lmvPageAction({ action: 'lm_vocab_page', ...b }, w.db, uid, respond, NOW);
  return { status: r.status, body: await r.json() };
};

test('最新的一組：五個字、三段例句、圖和兩個發音；網址 1 小時', async () => {
  const w = world([row({ id: 7 }), row({ id: 9, lm_review: 'suitcase' })]);
  const { body } = await ask({}, w);
  assert.deepEqual([body.set.id, body.set.tonight, body.set.next, body.set.words.length], [9, true, 'tomorrow', 5]);
  const s = body.set.words[3];
  assert.deepEqual([s.w, s.zh, s.en, s.review], ['suitcase', '行李箱', ['He packed his clothes in a large ', 'suitcase', '.'], true]);
  assert.match(s.image, /line-oa-kit-draw\/lm-vocab-trial\/suitcase\.jpg/);
  assert.match(s.word, /line-oa-kit-sv\/lm-vocab-50-audio\/suitcase-word\.mp3/);
  assert.match(s.sentence, /suitcase-sentence\.mp3/);
  assert.deepEqual(w.signed.map((x) => x[2]), [3600, 3600]);
  assert.match(body.credit, /CC BY-SA 4\.0.*AI 合成/);
});

test('卡片帶哪一組就看哪一組；別人的那一組拿不到；舊按鈕只帶字，找最近有這個字的', async () => {
  const w = world([row({ id: 3, lm_words: ['invoice', 'receipt'], lm_given_on: '2027-01-02' }), row({ id: 7 }), row({ id: 8, lm_user_id: OTHER, lm_words: ['banquet'] })]);
  assert.equal((await ask({ set: 3 }, w)).body.set.id, 3);
  assert.equal((await ask({ set: 3 }, w)).body.set.tonight, false);
  assert.equal((await ask({ set: 8 }, w)).body.set.id, 7, '別人的編號：給自己最新的');
  assert.equal((await ask({ word: 'invoice' }, w)).body.set.id, 3);
  assert.equal((await ask({ word: 'banquet' }, w)).body.set.id, 7);
  for (const set of ['8', -1, 1.5, {}, null]) assert.equal((await ask({ set }, w)).body.set.id, 7);
  assert.equal((await ask({ set: 7 }, w, OTHER)).body.set.id, 8);
  assert.deepEqual((await ask({ set: 7 }, w, 'U' + 'c'.repeat(32))).body, { set: null }, '還沒開始英文');
});

test('看完那一張：明天考、今天還能答、沒有要考', async () => {
  const next = async (o: any) => (await ask({}, world([row({ id: 1, ...o })]))).body.set.next;
  assert.equal(await next({}), 'tomorrow');
  assert.equal(await next({ lm_given_on: '2027-01-04' }), 'now');
  assert.equal(await next({ lm_given_on: '2027-01-04', lm_done_at: 'x' }), 'none');
  assert.equal(await next({ lm_quiz: false }), 'none');
});

test('讀不到資料或網址：回錯誤，不露出內部訊息', async () => {
  for (const f of [{ sets: true }, { urls: true }]) {
    const r = await ask({}, world([row({ id: 1 })], f));
    assert.equal(r.status, 503);
    assert.deepEqual(r.body, { error: '單字暫時打不開，請稍後再試。' });
  }
});

test('要先驗過 LINE 登入才拿得到：studio 用驗過的身分', () => {
  assert.deepEqual(LMV_PAGE_ACTIONS, ['lm_vocab_page']);
  const s = readFileSync(new URL('../supabase/functions/line-oa-kit-studio/index.ts', import.meta.url), 'utf8');
  assert.ok(s.indexOf('oauth2/v2.1/verify') < s.indexOf('await lmvPageAction(b, db, identity.sub, response)'));
  for (const f of ['../vocab.html', '../src/lm-vocab-page.js']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /多益|TOEIC/i);
});

function fakeAudio(play: () => Promise<void> = async () => {}) {
  const on: Record<string, () => void> = {};
  const a: any = { src: '', paused: 0, played: 0, addEventListener: (k: string, f: any) => (on[k] = f), pause: () => a.paused++, play: () => (a.played++, play()), fire: (k: string) => on[k]() };
  return a;
}
const tick = () => new Promise((ok) => setTimeout(ok, 0));
test('發音：一次只播一個；換卡就停；播完回到原樣；再按重播', async () => {
  const a = fakeAudio(), log: string[] = [];
  const p = lmvPlayer(a, (k: string, s: string) => log.push(`${k} ${s}`));
  p.play('0:word', 'u1');
  assert.equal(a.played, 1, '按下去就直接播，iPhone 才給出聲');
  a.fire('playing');
  p.play('0:sentence', 'u2');
  assert.deepEqual(log, ['0:word loading', '0:word playing', '0:word idle', '0:sentence loading']);
  assert.equal(a.src, 'u2');
  p.stop();
  assert.equal(p.key, null);
  a.fire('error');
  assert.equal(log.at(-1), '0:sentence idle', '停掉以後的錯誤不算');
  p.play('0:word', 'u1');
  a.fire('playing');
  a.fire('ended');
  p.play('0:word', 'u1');
  assert.deepEqual(log.slice(-4), ['0:word loading', '0:word playing', '0:word idle', '0:word loading']);
  p.stop();
});
test('發音播不出來：沒有網址、被擋、太久都說；換字造成的中斷不算', async () => {
  const log: string[] = [];
  const on = (k: string, s: string) => log.push(`${k} ${s}`);
  lmvPlayer(fakeAudio(), on).play('0:word', '');
  assert.deepEqual(log.splice(0), ['0:word error']);
  lmvPlayer(fakeAudio(() => Promise.reject(Object.assign(Error('no'), { name: 'NotAllowedError' }))), on).play('0:word', 'u');
  await tick();
  assert.deepEqual(log.splice(0), ['0:word loading', '0:word error']);
  const p = lmvPlayer(fakeAudio(() => Promise.reject(Object.assign(Error('x'), { name: 'AbortError' }))), on);
  p.play('0:word', 'u');
  await tick();
  p.stop();
  assert.deepEqual(log.splice(0), ['0:word loading', '0:word idle']);
  lmvPlayer(fakeAudio(() => new Promise(() => {})), on, { timeoutMs: 5 }).play('1:word', 'u');
  await new Promise((ok) => setTimeout(ok, 30));
  assert.deepEqual(log, ['1:word loading', '1:word error']);
});

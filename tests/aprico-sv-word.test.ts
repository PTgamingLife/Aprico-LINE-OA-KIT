import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.APRICO_BUILD_CENTER_OPEN = 'true';
import { cleanRoute } from '../supabase/functions/_shared/aprico-sec-route.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { SV_PAGE_URL, SV_REC_URL, svWord } from '../supabase/functions/_shared/aprico-sv-word.ts';
import { lmvSay, lmvTopic } from '../supabase/functions/_shared/lm-vocab-model.ts';

const OPEN = ['短影音', '錄短影音', '開始錄音', '開始錄短影音', '我要錄短影音', '我想錄短影音', '我想要錄短影音', '幫我錄短影音', '請幫我錄短影音', '皮可，錄短影音', '皮可 短影音', '皮可錄短影音', '打開短影音', '打開短影音頁面', '短影音頁', '短影音功能', '來錄短影音吧', '錄一支短影音', '現在錄短影音', '錄短影片', '錄製短影音', '短 影音！', '開始錄音吧', '我要開始錄音', '打開錄音頁', '看稿錄音', '開始看稿錄音', '錄短影音。'];
const ASK = ['錄音', '我要錄音', '拍短影音', '做短影音', '我想做短影音', '剪短影音', '製作短影音', '今天錄短影音', '開始錄音了', '開始錄影', '錄口播', '看短影音', '提詞機', '再錄一支短影音'];
const NOT = ['明天三點拍短影音', '下午三點錄短影音', '1/5 錄短影音', '週五拍短影音', '提醒我錄短影音', '記得錄短影音', '每天錄短影音', '錄短影音 30 分鐘', '跟小明拍短影音', '幫客戶剪短影音', '短影音腳本', '短影音課程', '短影音三支', '短影音企劃會議', '取消短影音', '不要錄短影音', '取消明天的短影音', '開會錄音', '會議錄音整理', '聽錄音', '錄音檔傳給老闆', '買錄音筆', '錄短影音嗎', '短影音？', '怎麼錄短影音', '短影音要多少錢', '拍影片', '拍照', '開始', '做', '來', '去看醫生', '今天', ''];
test('哪些話直接打開、哪些先問、哪些照平常處理', () => {
  for (const t of OPEN) assert.equal(svWord(t), 'open', t);
  for (const t of ASK) assert.equal(svWord(t), 'ask', t);
  for (const t of NOT) assert.equal(svWord(t), null, t);
});
test('和英文練習的說法不打架', () => {
  for (const t of [...OPEN, ...ASK]) assert.ok(!lmvTopic(t) && !lmvSay(t), t);
  for (const t of ['英文練習', '開始英文', '停止英文', '練英文', '背單字']) assert.equal(svWord(t), null, t);
});

const U = 'U' + 'c'.repeat(32), BOSS = 'U' + 'd'.repeat(32);
/** 走整條 secretaryGateway：記下回了什麼、寫了哪些表、叫了幾次 AI。 */
function world(me: any = {}, route: any = null, heard = '') {
  const sent: any[] = [], inserts: any[] = [], takes: any[] = [], ai: any[] = [];
  const db = {
    rpc: async (name: string, a: any) => (name === 'pico_take' && takes.push(a.p_commit), { data: name === 'pico_take' ? { allowed: true, kind: 'member', used: 3, day_pct: 90, month_pct: 95 } : null }),
    from: (table: string) => {
      const q: any = {};
      for (const k of ['select', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'is', 'or', 'not', 'update', 'upsert', 'delete', 'order', 'contains']) q[k] = () => q;
      q.maybeSingle = q.single = async () => ({ data: table === 'pico_users' ? me : null });
      q.limit = (n: number) => (n === 1 ? q : Promise.resolve({ data: [] }));
      q.insert = (rows: any) => (inserts.push([table, ...[rows].flat()]), q);
      q.then = (ok: any) => ok({ data: [], count: 0, error: null });
      return q;
    },
  };
  const deps = (operator = BOSS) => ({
    authenticated: true, db, aiKey: 'k', whisperKey: 'w', route: true, operator, now: () => Date.parse('2026-12-30T09:14:00Z'),
    audio: async () => ({ bytes: new Uint8Array([1]), type: 'audio/m4a' }),
    reply: async (_t: string, m: any[]) => void sent.push(...m),
    fetcher: async (url: any, init: any) => {
      if (String(url).includes('/audio/transcriptions')) return new Response(JSON.stringify({ text: heard, duration: 2 }));
      ai.push(init);
      return new Response(JSON.stringify({ model: 'claude-haiku-5-5', id: 'm', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(route) }] }));
    },
  });
  const say = (text: string, userId = U) => secretaryGateway({ type: 'message', replyToken: 'r', source: { type: 'user', userId }, message: { type: 'text', text } }, deps() as any);
  const speak = (userId = U) => secretaryGateway({ type: 'message', replyToken: 'r', source: { type: 'user', userId }, message: { type: 'audio', id: '1', duration: 2000 } }, deps() as any);
  const tap = (data: string, userId = U) => secretaryGateway({ type: 'postback', replyToken: 'r', source: { type: 'user', userId }, postback: { data } }, deps() as any);
  return { say, speak, tap, sent, inserts, takes, ai, kept: () => inserts.filter(([t]) => ['pico_messages', 'pico_events'].includes(t)) };
}
const uris = (m: any) => (m.contents.footer?.contents ?? []).map((b: any) => b.action.uri);

test('「短影音」「開始錄音」：回卡片，不存記事、不用 AI、不扣則數', async () => {
  for (const t of ['短影音', '開始錄音', '錄短影音']) {
    const w = world();
    assert.equal(await w.say(t), true);
    assert.equal(w.sent.length, 1, t);
    assert.deepEqual(uris(w.sent[0]), [SV_REC_URL, SV_PAGE_URL]);
    assert.deepEqual(w.sent[0].quickReply.items.map((x: any) => x.action.data), ['lm_vq=note:' + t]);
    assert.deepEqual([w.kept().length, w.ai.length, w.takes.length], [0, 0, 0]);
  }
});
test('會員和營運者看到同一張卡，測試頁不再出現', async () => {
  const w = world();
  await w.say('錄短影音');
  await w.say('錄短影音', BOSS);
  assert.doesNotMatch(JSON.stringify(w.sent), /sv-mic|測試/);
  assert.deepEqual(w.sent[1], w.sent[0]);
  assert.deepEqual(uris(w.sent[1]), [SV_REC_URL, SV_PAGE_URL]);
});
test('意思不確定先問；皮可聊天模式中交給聊天；皮可剛反問時不攔', async () => {
  const a = world();
  await a.say('拍短影音');
  assert.match(a.sent[0].altText, /要打開短影音嗎/);
  assert.equal(a.kept().length, 0);
  const chat = world({ pico_until: '2099-01-01T00:00:00Z' }, { kind: 'record' });
  await chat.say('拍短影音').catch(() => {});
  assert.doesNotMatch(JSON.stringify(chat.sent), /要打開短影音嗎/);
  const asked = world({ pico_ask: { q: 'x' }, pico_ask_until: '2099-01-01T00:00:00Z' }, { kind: 'record', command: 'none', needs: [], wish: '', time: '' });
  await asked.say('短影音').catch(() => {});
  assert.doesNotMatch(JSON.stringify(asked.sent), /tab=sv/);
});
test('「明天三點拍短影音」照平常記下來', async () => {
  const w = world({}, { kind: 'record', command: 'shorts', needs: [], wish: '', time: '' });
  await w.say('明天三點拍短影音');
  assert.deepEqual(w.kept().map((r) => [r[0], r[1].text]), [['pico_messages', '明天三點拍短影音']]);
  assert.doesNotMatch(JSON.stringify(w.sent), /tab=sv/);
});
test('按「幫我記下來」才照原句存', async () => {
  const w = world();
  await w.tap('lm_vq=note:短影音');
  assert.match(JSON.stringify(w.sent), /我記下了/);
  assert.deepEqual(w.kept().map((r) => r[1].text), ['短影音']);
  assert.deepEqual(w.takes, [false, true]);
});
test('用語音說「錄短影音」也打開，不記成待辦', async () => {
  const w = world({}, null, '錄短影音。');
  await w.speak();
  assert.deepEqual(uris(w.sent[1]), [SV_REC_URL, SV_PAGE_URL]);
  assert.equal(w.kept().length, 0);
});
test('長一點的自然說法由分類判斷，打開同一張卡', async () => {
  assert.equal(cleanRoute({ kind: 'command', command: 'shorts' })?.command, 'shorts');
  const w = world({}, { kind: 'command', command: 'shorts', needs: [], wish: '', time: '' });
  await w.say('我想把剛寫好的稿子錄成短影音');
  assert.equal(w.ai.length, 1); // 只分類一次
  assert.deepEqual(uris(w.sent[0]), [SV_REC_URL, SV_PAGE_URL]);
  assert.equal(w.kept().length, 0);
});

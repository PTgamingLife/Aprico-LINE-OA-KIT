import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as any).Deno ??= { env: { get: () => undefined } };
const { LMV_WORDS } = await import('../supabase/functions/_shared/lm-vocab-words.ts');
const M = await import('../supabase/functions/_shared/lm-vocab-model.ts');
const { lmVocabMornings, lmVocabNights, lmVocabOA, lmVocabTopic } = await import('../supabase/functions/_shared/lm-vocab.ts');
const { lmChallengeOA, lmGroupOA } = await import('../supabase/functions/_shared/lm-challenge-oa.ts');
const { lmHabitMornings, lmHabitNights, lmHabitSay, lmHabitTap, lmEndPick } = await import('../supabase/functions/_shared/lm-habit.ts');
const { obPack } = await import('../supabase/functions/_shared/aprico-ob-model.ts');
const { pclOutbound } = await import('../supabase/functions/_shared/pico-chatlog.ts');
const { secretaryGateway } = await import('../supabase/functions/_shared/aprico-secretary.ts');
const { PICO_GUIDE } = await import('../supabase/functions/_shared/pico-guide.ts');

const ME = 'U' + 'a'.repeat(32);
const NOW = Date.parse('2027-01-05T07:30:00+08:00');
const w = (x: string) => LMV_WORDS.find((y) => y.w === x)!;
const all = (x: any) => JSON.stringify(x);
const datas = (x: any): string[] => [...all(x).matchAll(/"data":"([^"]+)"/g)].map((m) => m[1]);

test('字庫：50 個不重複，例句剛好出現一次，每晚五個字', () => {
  assert.equal(LMV_WORDS.length, 50);
  assert.equal(new Set(LMV_WORDS.map((x) => x.w)).size, 50);
  for (const x of LMV_WORDS) {
    assert.equal(x.en.match(new RegExp(`\\b${x.w}\\b`, 'gi'))?.length, 1, x.w);
    assert.ok(x.ms[0] > 300 && x.ms[1] > 1000, x.w);
    assert.doesNotMatch(all(x), /多益|TOEIC/i);
  }
});

test('挖空：低少一兩個、中少一半、高只留第一個；頭尾留著，字數不變', () => {
  assert.equal(M.lmvMask('suitcase', 'low'), 'su_tc_se');
  assert.equal(M.lmvMask('invoice', 'mid'), 'i__o__e');
  assert.equal(M.lmvMask('banquet', 'high'), 'b______');
  for (const x of LMV_WORDS)
    for (const l of M.LMV_LEVELS) {
      const m = M.lmvMask(x.w, l);
      const gone = [...m].filter((c) => c === '_').length;
      assert.equal(m.length, x.w.length);
      assert.equal(m[0], x.w[0]);
      if (l === 'low') assert.ok(gone >= 1 && gone <= 2, m);
      if (l === 'mid') assert.ok(gone >= 2 && m.at(-1) === x.w.at(-1), m);
      // 題目裡不能露出答案。
      assert.ok(!M.lmvCloze(x, l).toLowerCase().includes(x.w), x.w);
    }
});

test('比對單字：念對、同音、拆成兩個字都算對；念成別的字算錯；沒聲音、雜音、中文不算用掉', () => {
  const j = (t: string, x: string, l: any = 'low') => M.lmvJudge(t, w(x), l).result;
  for (const [t, x] of [['Suitcase.', 'suitcase'], ['Suit case', 'suitcase'], ['a photo copy', 'photocopy'], ['Sine.', 'sign'], ['AIRPORT', 'airport'], ['Umm, umbrella!', 'umbrella']]) assert.equal(j(t, x), 'right', t);
  for (const [t, x] of [['sweet case', 'suitcase'], ['design', 'sign'], ['assign', 'sign'], ['conductor', 'contract']]) assert.equal(j(t, x), 'wrong', t);
  for (const t of ['', '  ', '...', '行李箱', 'Thank you.', 'Thanks for watching!', 'Um', 'you', 'Bye bye.']) assert.equal(j(t, 'suitcase'), 'unclear', t);
});

test('比對整句：單字要對，其他字聽到七成；數字寫成阿拉伯數字也算', () => {
  const j = (t: string, x: string) => M.lmvJudge(t, w(x), 'mid');
  for (const x of LMV_WORDS) assert.equal(M.lmvJudge(x.en, x, 'high').result, 'right', x.w);
  assert.equal(j('The supplier sent us an invoice for 50 office chairs.', 'invoice').result, 'right');
  assert.equal(j('Take the elevator to the 10th floor', 'elevator').result, 'right');
  assert.equal(j('300 guests enjoyed a 10-course banquet at the hotel', 'banquet').result, 'right');
  assert.deepEqual([j('invoice', 'invoice').result, j('invoice', 'invoice').why], ['wrong', 'sentence']);
  assert.deepEqual([j('The supplier sent us an envoy for fifty office chairs.', 'invoice').result, j('The supplier sent us an envoy for fifty office chairs.', 'invoice').why], ['wrong', 'word']);
  assert.deepEqual(M.lmvTokens('21st, 300 and 45; I’ll'), ['twenty', 'first', 'three', 'hundred', 'and', 'forty', 'five', 'ill']);
});

test('選字：照順序五個；有要複習的放最後一格；學完 50 個從頭；複習的字剛好是新字就不重複', () => {
  const names = LMV_WORDS.map((x) => x.w);
  assert.deepEqual(M.lmvPick({ pos: 0, due: [] }), { words: names.slice(0, 5), review: null, used: 5 });
  assert.deepEqual(M.lmvPick({ pos: 10, due: ['suitcase', 'airport'] }), { words: [...names.slice(10, 14), 'suitcase'], review: 'suitcase', used: 4 });
  assert.deepEqual(M.lmvPick({ pos: 50, due: [] }).words, names.slice(0, 5));
  const p = M.lmvPick({ pos: 50, due: [names[1]] });
  assert.equal(new Set(p.words).size, 5);
  assert.equal(p.used, 5, '跳過的那個字也算走過');
  assert.deepEqual(M.lmvPick({ pos: 0, due: ['notaword'] }).review, null);
  assert.equal(M.lmvNextNo(35), 36);
  assert.equal(M.lmvNextNo(50), 1);
});

const state = (o: any = {}): any => ({
  user: ME, member: true, on: true, level: 'low', consent: true, pos: 5, today: '2027-01-05', due: [], recent: [],
  set: { id: 7, words: ['airport', 'passport', 'luggage', 'suitcase', 'umbrella'], review: null, quiz: true, given: '2027-01-04', done: false, answered: 0 },
  ch: { id: 'c1', status: 'active', start: '2027-01-05', end: '2027-01-11', round: 1, total: 0 }, ...o,
});
test('難度建議：連兩天全對調高、連兩天最多兩題調低，已經到頂就不問', () => {
  const r = (a: number, b: number, n = 5) => [{ right: a, n }, { right: b, n }];
  assert.equal(M.lmvSuggest({ recent: r(5, 5), level: 'low' }), 'up');
  assert.equal(M.lmvSuggest({ recent: r(5, 5), level: 'high' }), null);
  assert.equal(M.lmvSuggest({ recent: r(5, 4), level: 'low' }), null);
  assert.equal(M.lmvSuggest({ recent: r(2, 0), level: 'mid' }), 'down');
  assert.equal(M.lmvSuggest({ recent: r(2, 0), level: 'low' }), null);
  assert.equal(M.lmvSuggest({ recent: r(5, 5).slice(0, 1), level: 'low' }), null);
});

test('晚上送不送：停了、今天給過都不送；沒答完再給同一組；答完或只看卡片就給新的', () => {
  assert.equal(M.lmvTonight(state()), 'again');
  assert.equal(M.lmvTonight(state({ on: false })), 'no');
  assert.equal(M.lmvTonight(state({ member: false })), 'no');
  assert.equal(M.lmvTonight(state({ today: '2027-01-04' })), 'no');
  assert.equal(M.lmvTonight(state({ set: { ...state().set, done: true } })), 'new');
  assert.equal(M.lmvTonight(state({ set: { ...state().set, quiz: false } })), 'new');
  assert.equal(M.lmvTonight(state({ set: null })), 'new');
});

test('今晚的卡：一張、五個字和中文、打開單字網頁的那一組；沒有圖也能送', () => {
  const words = ['banquet', 'withdrawal', 'congestion', 'diagnose', 'questionnaire'];
  const c: any = M.lmvCards(words, 'banquet', 'https://x.supabase.co/' + 'a'.repeat(400), 7);
  assert.equal(c.contents.type, 'bubble');
  assert.ok(Buffer.byteLength(all(c.contents)) < 30000);
  assert.ok(c.altText.length <= 400);
  for (const x of words) assert.ok(all(c.contents.body).includes(`"text":"${x}"`) && all(c.contents.body).includes(w(x).zh), x);
  assert.match(all(c.contents.body), /宴會（複習）/);
  assert.deepEqual(datas(c), [], '聊天室裡沒有發音按鈕');
  assert.deepEqual(c.contents.footer.contents[0].action, { type: 'uri', label: '開始學', uri: 'https://liff.line.me/2012197506-Vmb4O5iT/vocab.html?set=7' });
  assert.ok(!('hero' in (M.lmvCards(words, null, '', 7) as any).contents));
  assert.equal(M.lmvPage(), 'https://liff.line.me/2012197506-Vmb4O5iT/vocab.html');
  assert.match(M.lmvPage(7, 'suitcase'), /\?set=7&w=suitcase$/);
  // 例句切三段：每個字都找得到，接起來是原句。
  for (const x of LMV_WORDS) {
    const [p, m, q] = M.lmvSplit(x);
    assert.equal(p + m + q, x.en);
    assert.equal(m.toLowerCase(), x.w.toLowerCase());
  }
  // 併進晚上那一則：通知文字不重複五次。
  const { messages } = obPack('📘 今晚的五個字', [{ id: -1, messages: [c] }]);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].altText.match(/banquet/g).length, 1);
});

/** 假資料庫：照順序回 rpc 的答案，記下叫過什麼。 */
function world(rpc: Record<string, any>, settings: any = {}) {
  const calls: [string, any][] = [];
  const db: any = {
    rpc: async (n: string, a: any) => {
      calls.push([n, a]);
      const r = rpc[n];
      const v = typeof r === 'function' ? r(a) : Array.isArray(r) && r[0]?.seq ? r.shift().seq : r;
      return v instanceof Error ? { data: null, error: v } : { data: v ?? null, error: null };
    },
    from: (t: string) => {
      const q: any = {
        select: () => q, eq: () => q, in: () => q, limit: () => q, order: () => q, is: () => q, gte: () => q,
        maybeSingle: async () => ({ data: t === 'pico_users' ? { settings } : null }),
        insert: async (r: any) => (calls.push(['insert ' + t, r]), { error: null }),
        upsert: async (r: any) => (calls.push(['upsert ' + t, r]), { error: null }),
        update: (r: any) => (calls.push(['update ' + t, r]), q),
        delete: () => (calls.push(['delete ' + t, null]), q),
        then: (ok: any) => ok({ data: [], error: null }),
      };
      return q;
    },
    storage: { from: (b: string) => ({ createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://s/${b}/${p}?t` } }) }) },
  };
  return { db, calls, names: () => calls.map((c) => c[0]) };
}
const deps = (o: any = {}): any => ({ now: NOW, memberUrl: 'https://m', key: 'k', audio: async () => ({ bytes: new Uint8Array([1]), type: 'audio/m4a' }), ...o });
const heard = (text: string | null, seen: any = {}) => async (_u: any, init: any) => {
  seen.model = init.body.get('model');
  seen.languages = init.body.getAll('languages[]');
  seen.keys = [...init.body.keys()];
  return text === null ? new Response('no', { status: 500 }) : Response.json({ text });
};
const say = (text: string) => ({ type: 'message', message: { type: 'text', text } });
const tap = (data: string) => ({ type: 'postback', postback: { data: 'lm_vq=' + data } });
const voice = (ms = 2000) => ({ type: 'message', message: { type: 'audio', id: '9', duration: ms } });

test('開始：先選難度，再看錄音說明，同意才接挑戰；馬上給今晚的卡', async () => {
  const fresh = state({ on: false, consent: false, pos: 0, set: null, ch: null });
  const a = world({ lm_vocab_state: [fresh] });
  assert.deepEqual(datas(await lmVocabOA(say('開始英文'), ME, a.db, deps())), ['lm_vq=s:low', 'lm_vq=s:mid', 'lm_vq=s:high']);
  const b = await lmVocabOA(tap('s:mid'), ME, a.db, deps());
  assert.match(all(b), /OpenAI/);
  assert.match(all(b), /刪除英文紀錄/);
  assert.deepEqual(datas(b), ['lm_vq=c:y:mid', 'lm_vq=c:n:mid']);
  assert.ok(!a.names().includes('lm_vocab_open'), '沒同意以前什麼都不開');

  const give = (x: any) => ({ ok: true, again: false, id: 1, words: x.p_words, review: x.p_review });
  const c = world({ lm_vocab_state: [fresh], lm_vocab_open: { ok: true, consent: true }, lm_vocab_give: give, lm_vocab_round: { ok: true } });
  const out: any = await lmVocabOA(tap('c:y:mid'), ME, c.db, deps());
  assert.equal(c.calls.find((x) => x[0] === 'lm_vocab_open')![1].p_consent, M.LMV_CONSENT);
  assert.ok(c.names().includes('lm_vocab_round'));
  assert.match(out[0].text, /今晚的五個字，明天早上考你。想停就說「停止英文」/);
  assert.match(out[0].text, /CC BY-SA 4\.0/);
  assert.match(out[0].text, /AI 合成/);
  assert.match(all(out[1].contents), /vocab\.html\?set=1"/);
  assert.doesNotMatch(all(out), /多益|TOEIC/i);

  const d = world({ lm_vocab_state: [fresh], lm_vocab_open: { ok: true, consent: false }, lm_vocab_give: give }, { remind: false });
  const no: any = await lmVocabOA(tap('c:n:low'), ME, d.db, deps());
  assert.equal(d.calls.find((x) => x[0] === 'lm_vocab_open')![1].p_consent, null);
  assert.ok(!d.names().includes('lm_vocab_round'), '不錄音就不接挑戰');
  assert.match(no[0].text, /早上不考/);
  assert.match(no[0].text, /提醒現在是關的/);
  // 不是會員也不在試用。
  assert.match(all(await lmVocabOA(say('開始英文'), ME, world({ lm_vocab_state: [state({ member: false, on: false })] }).db, deps())), /會員方案/);
});

test('其他話、其他按鈕都不攔；沒在答題的錄音和太長的錄音照平常處理', async () => {
  const a = world({ lm_vocab_claim: null });
  for (const e of [say('明天九點看牙醫'), say('我想開始英文課'), { type: 'postback', postback: { data: 'lm_ch=mine' } }, voice()]) assert.equal(await lmVocabOA(e, ME, a.db, deps()), null);
  const b = world({ lm_vocab_claim: { word: 'airport' } });
  assert.equal(await lmVocabOA(voice(45000), ME, b.db, deps()), null);
  assert.deepEqual(b.calls, []);
  // 資料表還沒建好（先部署程式）時，語音照舊。
  assert.equal(await lmVocabOA(voice(), ME, world({ lm_vocab_claim: Error('missing') }).db, deps()), null);
});

test('自然的說法也能開始和停止；記事、行程、提問和聊天不會誤觸', async () => {
  const START = ['開始英文', '開始英文練習', '開始英文練習！', '開始 英文 練習', '開始英文單字', '開始職場英文', '開始職場英文單字', '開始每天的英文練習', '我要開始英文練習', '我想開始英文', '皮可，幫我開始英文練習', '請開始英文練習',
    '繼續英文', '繼續英文練習', '重新開始英文', '恢復英文練習', '開始練英文', '開始背英文單字', '開始學英文', '開始英語練習', '英文練習開始', '開始英文練習吧'];
  const STOP = ['停止英文', '停止英文練習', '停止英文單字', '我要停止英文練習', '皮可，幫我停止英文', '暫停英文', '先暫停英文練習', '結束英文練習', '取消英文練習', '關掉英文', '停止練英文', '停止送英文單字', '不要再送英文了', '別再傳英文單字', '英文先暫停', '英文練習停止'];
  const NOT = ['明天開始英文練習', '下午三點開始英文練習', '1/5 開始英文練習', '開始英文練習 30 分鐘', '我想開始英文課', '開始英文課', '取消英文課', '取消週五的英文練習', '取消明天英文練習', '我想開始學英文', '我要開始練英文', '開始英文練習了', '小孩開始學英文了', '提醒我開始英文練習',
    '開始英文練習嗎', '怎麼開始英文練習？', '可以停止英文練習嗎', '英文練習', '練英文', '英文', '不想練英文了', '英文練習結束', '結束英文練習了', '停止英文補習', '不要開始英文', '不要停止英文', '開始英文練習和運動', '跟同事說開始英文練習', '開始日文練習', '暫停挑戰', '開始', '停止'];
  for (const t of START) assert.equal(M.lmvSay(t)?.act, 'start', t);
  for (const t of STOP) assert.equal(M.lmvSay(t)?.act, 'stop', t);
  for (const t of NOT) assert.equal(M.lmvSay(t), null, t);

  const off = state({ on: false, consent: false, pos: 0, set: null, ch: null });
  assert.deepEqual(datas(await lmVocabOA(say('開始英文練習'), ME, world({ lm_vocab_state: [off] }).db, deps())), ['lm_vq=s:low', 'lm_vq=s:mid', 'lm_vq=s:high']);
  const on = world({ lm_vocab_state: [state()], lm_vocab_stop: { ok: true, pos: 5, open: false } });
  assert.match(all(await lmVocabOA(say('停止英文練習'), ME, on.db, deps())), /今晚起不再送英文/);
  assert.ok(on.names().includes('lm_vocab_stop'));
  // 沒在學：照著指令打才回「還沒開始」，其他說法（可能是要改行程）照平常處理。
  const idle = world({ lm_vocab_state: [off], lm_vocab_stop: { error: 'off' } });
  assert.equal(await lmVocabOA(say('取消英文練習'), ME, idle.db, deps()), null);
  assert.ok(!idle.names().includes('lm_vocab_stop'));
  assert.match(all(await lmVocabOA(say('停止英文'), ME, idle.db, deps())), /英文還沒開始/);
});

// 直接打開：只說名稱。
const NAMES = ['英文練習', '英文單字', '學英文', '練英文', '英文', '英語', '英文練習！', '英文 練習', '背英文單字', '複習英文', '念英文', '練習英文', '職場英文', '職場英文單字', '今晚的英文單字', '看英文單字', '來英文練習', '打開英文練習', '皮可，英文練習', '請幫我打開英文單字', '英文學習', '練一下英文'];
// 先問：字都跟練英文有關，但可能是在聊或要記事。
const ASKS = ['我想練英文', '我要學英文', '我想開始學英文', '我要開始練英文', '開始英文練習了', '今天背英文單字', '每天英文練習', '晚上練英文', '今天的英文', '英文題目', '單字網頁英文', 'English', '英文發音練習', '繼續看英文單字吧'];
const HALTS = ['不想練英文了', '英文練習結束', '結束英文練習了', '不要停止英文', '今天不練英文'];
const WEAKS = ['單字練習', '今晚的單字', '背單字', '多益單字', '練多益'];
// 照舊：行程、記事、提問、別人的事。
const OTHERS = ['英文課改到三點', '明天英文考試', '買英文單字書', '英文課', '英文補習', '英文老師', '英文作業', '英文會議', '明天開始英文練習', '下午三點英文練習', '1/5 英文練習', '英文練習 30 分鐘', '週五英文練習', '小孩練英文', '接小孩學英文', '提醒我練英文', '跟同事練英文', '英文練習和運動', '英文練習嗎', '怎麼練英文？', '英文履歷', '英文信', '看英文電影', '練日文', '日文練習', '練習', '學習', '挑戰', '結束', '今天', '練吉他', '背單字書', '英文練習繳費', ''];
test('沒說「開始」的短句：名稱直接打開，不確定的先問，行程、記事和提問照舊', () => {
  for (const t of NAMES) assert.deepEqual([M.lmvSay(t), M.lmvTopic(t)?.act], [null, 'name'], t);
  for (const t of ASKS) assert.deepEqual(M.lmvTopic(t), { act: 'ask', halt: false, weak: false }, t);
  for (const t of HALTS) assert.deepEqual(M.lmvTopic(t), { act: 'ask', halt: true, weak: false }, t);
  for (const t of WEAKS) assert.deepEqual(M.lmvTopic(t), { act: 'ask', halt: false, weak: true }, t);
  for (const t of OTHERS) assert.deepEqual([M.lmvSay(t), M.lmvTopic(t)], [null, null], t);
  // 很長的重複字也不會卡住。
  const at = performance.now();
  for (const t of ['不要'.repeat(8), '想要'.repeat(200) + '課', '練習'.repeat(7) + '課']) M.lmvTopic(t);
  assert.ok(performance.now() - at < 100);
});

test('短句：在學的人拿到今晚的卡，還沒開始的先選難度，不是會員看方案；都留「幫我記下來」', async () => {
  const off = state({ on: false, consent: false, pos: 0, set: null, ch: null });
  const go = async (t: string, s: any, chatting = false) => lmVocabTopic(t, ME, world({ lm_vocab_state: s instanceof Error ? s : [s] }).db, deps(), chatting);
  const night = state({ set: { ...state().set, given: '2027-01-05' } });
  const on: any = await go('英文練習', night);
  assert.match(all(on.at(-1).contents), /開始學.*vocab\.html\?set=7"/);
  assert.deepEqual(on.at(-1).quickReply.items.map((x: any) => [x.action.label, x.action.data]), [['幫我記下來', 'lm_vq=note:英文練習']]);
  assert.match(all(await go('英文單字', state())), /開始作答/, '早上還沒答的，給作答卡');
  assert.deepEqual(datas(await go('學英文', off)), ['lm_vq=s:low', 'lm_vq=s:mid', 'lm_vq=s:high', 'lm_vq=note:學英文']);
  assert.match(all(await go('英文練習', state({ member: false, on: false }))), /會員方案/);
  // 不確定的：一張卡，兩個選擇；正在學又說到停的，多一個停止。
  assert.deepEqual(datas(await go('我想練英文', off)), ['lm_vq=open', 'lm_vq=note:我想練英文']);
  assert.deepEqual(datas(await go('不想練英文了', state())), ['lm_vq=open', 'lm_vq=stop', 'lm_vq=note:不想練英文了']);
  assert.deepEqual(datas(await go('多益單字', state())), ['lm_vq=open', 'lm_vq=note:多益單字']);
  // 沒在學：說停、只說單字或多益都照平常處理；聊天模式裡不確定的也交給皮可聊；資料讀不到就照平常處理。
  for (const [t, s, c] of [['不想練英文了', off], ['背單字', off], ['多益單字', off], ['我想練英文', state({ member: false, on: false })], ['我想練英文', state(), true], ['英文練習', Error('x')], ['我想練英文', Error('x')], ['英文課改到三點', state()]] as any) assert.equal(await go(t, s, c), null, t);
  // 按鈕：打開、停止。
  assert.match(all(await lmVocabOA(tap('open'), ME, world({ lm_vocab_state: [night] }).db, deps())), /開始學/);
  assert.match(all(await lmVocabOA(tap('stop'), ME, world({ lm_vocab_state: [state()], lm_vocab_stop: { ok: true, pos: 5, open: false } }).db, deps())), /今晚起不再送英文/);
});

test('整條接起來：「英文練習」打開英文、不存成記事也不用 AI；按「幫我記下來」才照原句存', async () => {
  const run = async (e: any, tables: any = {}, answers: any = {}) => {
    const kept: string[] = [], took: boolean[] = [], sent: any[] = [];
    let ai = 0;
    const base = world({ lm_vocab_state: [state({ set: { ...state().set, given: '2027-01-05' } })], ...answers }).db;
    const from = (t: string) => {
      if (!['pico_users', 'pico_messages', 'lm_ch_drafts', 'pico_draw_drafts'].includes(t)) return base.from(t);
      const q: any = {};
      for (const k of ['select', 'eq', 'in', 'is', 'gte', 'order', 'limit', 'update', 'upsert', 'delete', 'neq']) q[k] = () => q;
      q.maybeSingle = q.single = async () => ({ data: tables[t] ?? null });
      q.insert = async (r: any[]) => (kept.push(...r.map((x) => x.text)), { error: null });
      q.then = (ok: any) => ok({ data: tables[t] ? [tables[t]] : [], error: null });
      return q;
    };
    const rpc = async (n: string, a: any) => (n === 'pico_take' ? (took.push(a.p_commit), { data: { allowed: true, kind: 'member', left: 9 } }) : base.rpc(n, a));
    await secretaryGateway({ ...e, replyToken: 'r', source: { type: 'user', userId: ME } }, { authenticated: true, db: { ...base, from, rpc }, aiKey: 'k', now: () => NOW, reply: async (_t: any, m: any) => void sent.push(...m), fetcher: async () => (ai++, new Response('no', { status: 500 })) } as any);
    return { kept, took, sent, ai };
  };
  const a = await run(say('英文練習'));
  assert.match(all(a.sent), /開始學/);
  assert.deepEqual([a.kept, a.took, a.ai], [[], [], 0]);
  const b = await run(say('我想練英文'));
  assert.match(all(b.sent), /要打開英文練習嗎/);
  assert.deepEqual([b.kept, b.took, b.ai], [[], [], 0]);
  const c = await run(tap('note:我想練英文'));
  assert.match(all(c.sent), /我記下了/);
  assert.deepEqual([c.kept, c.took, c.ai], [['我想練英文'], [false, true], 0]);
  // 皮可剛反問「要改哪些行程」，「英文練習」是在回答，不打開英文。
  const d = await run(say('英文練習'), { pico_users: { pico_ask: '改行程', pico_ask_until: new Date(NOW + 60000).toISOString() } });
  assert.doesNotMatch(all(d.sent), /開始學|要打開英文練習嗎/);
  // 正在發起挑戰（說目標）、正在畫圖（說要畫什麼）：也是在回答。
  const later = new Date(NOW + 60000).toISOString();
  const g = await run(say('學英文'), { lm_ch_drafts: { step: 'goal', data: { category: 'skills' }, expires_at: later, updated_at: later } });
  assert.doesNotMatch(all(g.sent), /開始學|要打開英文練習嗎/);
  const h = await run(say('英文單字'), { pico_draw_drafts: { draw_step: 'wish', draw_expires_at: later } });
  assert.doesNotMatch(all(h.sent), /開始學|要打開英文練習嗎/);
  const f = await run(say('英文課改到三點'));
  assert.doesNotMatch(all(f.sent), /開始學|要打開英文練習嗎/);
});

test('以前的卡片按發音：給網頁的入口，不再傳語音', async () => {
  const a = world({});
  for (const k of ['w', 's']) {
    const out: any = await lmVocabOA(tap(`say:suitcase:${k}`), ME, a.db, deps());
    assert.deepEqual(out.map((m: any) => m.type), ['flex']);
    assert.match(all(out), /發音搬到網頁了.*vocab\.html\?w=suitcase/);
  }
  assert.deepEqual(a.calls, []);
});

const q = { set: 7, slot: 4, n: 5, word: 'suitcase', level: 'low', tries: 0 };
test('答對接下一題；不告訴聽寫模型答案；費用記成 vocab，錄音不存', async () => {
  const a = world({ lm_vocab_claim: q, lm_vocab_answer: { ok: true, result: 'right', left: 1, right: 4, n: 4 }, lm_vocab_ask: { ok: true, set: 7, slot: 5, n: 5, word: 'umbrella', level: 'low' } });
  const seen: any = {};
  const out: any = await lmVocabOA(voice(), ME, a.db, deps({ fetcher: heard('Suitcase.', seen) }));
  assert.equal(out.length, 1);
  assert.match(out[0].text, /答對了，suitcase。\n\n第 5 題（共 5 題）\n雨傘/);
  assert.doesNotMatch(out[0].text, /umbrella/);
  assert.equal(out[0].quickReply.items[0].action.inputOption, 'openVoice');
  assert.deepEqual([seen.model, seen.languages], ['gpt-transcribe', ['en']]);
  assert.deepEqual(seen.keys, ['file', 'model', 'languages[]']);
  const use = a.calls.find((x) => x[0] === 'insert pico_ai_usage')![1][0];
  assert.equal(use.purpose, 'vocab');
  assert.equal(a.calls.find((x) => x[0] === 'lm_vocab_answer')![1].p_heard, 'Suitcase.');
});

test('答錯：說聽到什麼、給答案和發音，可以按「我念對了」；對話紀錄不留聽到的字', async () => {
  const a = world({ lm_vocab_claim: q, lm_vocab_answer: { ok: true, result: 'wrong', left: 1, right: 3, n: 4 }, lm_vocab_void: { ok: true, word: 'suitcase', left: 1 }, lm_vocab_ask: { ok: true, set: 7, slot: 5, n: 5, word: 'umbrella', level: 'low' } });
  const out: any = await lmVocabOA(voice(), ME, a.db, deps({ fetcher: heard('sweet case') }));
  assert.equal(out.length, 1);
  assert.match(all(out[0].contents), /我聽到的是「sweet case」，答案是 suitcase。三天後再考你一次/);
  assert.doesNotMatch(all(out), /不標準/);
  // 發音在網頁聽，不傳語音；從網頁回來，「下一題」還在快速回覆裡。
  assert.match(all(out[0].contents.footer), /聽發音.*vocab\.html\?set=7&w=suitcase/);
  assert.deepEqual(out[0].quickReply.items.map((x: any) => x.action.data), ['lm_vq=go:7', 'lm_vq=v:7:4']);
  assert.doesNotMatch(pclOutbound(ME, out)!.text, /sweet/);
  const v: any = await lmVocabOA(tap('v:7:4'), ME, a.db, deps());
  assert.match(v[0].text, /不計分，三天後再複習一次。\n\n第 5 題/);
});

test('聽不清楚、系統出錯都不算用掉；兩段一起傳只收第一段', async () => {
  const a = world({ lm_vocab_claim: q, lm_vocab_answer: { ok: true, result: 'unclear', more: 2 } });
  assert.match(all(await lmVocabOA(voice(), ME, a.db, deps({ fetcher: heard('Thank you.') }))), /不算用掉機會/);
  assert.equal(a.calls.find((x) => x[0] === 'lm_vocab_answer')![1].p_result, 'unclear');
  for (const o of [{ fetcher: heard(null) }, { audio: async () => null }]) {
    const b = world({ lm_vocab_claim: q, lm_vocab_answer: { ok: true, result: 'error' } });
    assert.match(all(await lmVocabOA(voice(), ME, b.db, deps(o))), /不算用掉機會/);
    assert.equal(b.calls.find((x) => x[0] === 'lm_vocab_answer')![1].p_result, 'error');
    assert.ok(!b.names().includes('insert pico_ai_usage'), '沒聽寫成就不記費用');
  }
  assert.match(all(await lmVocabOA(voice(), ME, world({ lm_vocab_claim: { busy: true } }).db, deps())), /還在聽/);
});

test('整條接起來：答題中的錄音不會變成待辦，也不扣語音整理的次數', async () => {
  const a = world({ lm_vocab_claim: q, lm_vocab_answer: { ok: true, result: 'right', left: 1, right: 4, n: 4 }, lm_vocab_ask: { ok: true, set: 7, slot: 5, n: 5, word: 'umbrella', level: 'low' } });
  const sent: any[] = [];
  const e = { ...voice(), replyToken: 'r', source: { type: 'user', userId: ME } };
  const ok = await secretaryGateway(e, { authenticated: true, db: a.db, aiKey: 'k', whisperKey: 'w', audio: deps().audio, fetcher: heard('suitcase') as any, now: () => NOW, reply: async (_t, m) => void sent.push(...m) });
  assert.equal(ok, true);
  assert.match(sent[0].text, /答對了，suitcase/);
  assert.ok(!a.names().includes('pico_take'), '不扣次數');
  assert.ok(!a.names().some((n) => /pico_messages|pico_events/.test(n)), '不記事');
});

test('五題答完自動打卡：自己的直接記，群組的走 lm-challenge；連兩天全對問要不要調高', async () => {
  const habits = [
    { id: 'own', mode: 'english', setup: { lm_vocab: true }, day: 2, paused: false },
    { id: 'grp', mode: 'english', setup: {}, day: 3, paused: false },
    { id: 'walk', mode: 'habit', setup: {}, day: 3, paused: false },
  ];
  const a = world({
    lm_vocab_claim: { ...q, slot: 5, word: 'umbrella' }, lm_vocab_answer: { ok: true, result: 'right', left: 0, right: 5, n: 5 }, lm_habit_load: habits, lm_ch_checkin: { ok: true, total: 9 },
    lm_vocab_state: [state({ recent: [{ right: 5, n: 5 }, { right: 5, n: 5 }] })],
  });
  const sent: any[] = [];
  const out: any = await lmVocabOA(voice(), ME, a.db, deps({ fetcher: heard('umbrella'), checkin: async (...x: any[]) => (sent.push(x), { ok: true }) }));
  assert.match(out.at(-1).text, /五題都答完了，對 5 題，今天已打卡。累積 9／66 天。/);
  assert.equal(a.calls.find((x) => x[0] === 'lm_ch_checkin')![1].p_ch, 'own');
  assert.deepEqual(sent, [['grp', ME, 5]], '群組只看得到五題都答完');
  assert.deepEqual(datas(out[0]), ['lm_vq=lv:mid', 'lm_vq=keep']);
  assert.ok(out.length <= 5);
  assert.equal(a.calls.at(-1)![0], 'lm_vocab_level', '問過就記下來，不會每天問');
  assert.equal(a.calls.at(-1)![1].p_level, null);
  // 最後一題答錯也算有做，最多五則。
  const b = world({ lm_vocab_claim: { ...q, slot: 5, word: 'umbrella', level: 'mid' }, lm_vocab_answer: { ok: true, result: 'wrong', left: 0, right: 1, n: 5 }, lm_habit_load: Error('x'), lm_vocab_state: [state({ level: 'mid', recent: [{ right: 1, n: 5 }, { right: 2, n: 5 }] })] });
  const bad: any = await lmVocabOA(voice(), ME, b.db, deps({ fetcher: heard('umbrella') }));
  assert.match(all(bad[0].contents), /umbrella 對了，但句子只聽到一部分/);
  assert.ok(!bad[0].quickReply);
  assert.match(bad.at(-1).text, /五題都答完了，對 1 題。$/, '打卡沒記到就不說已打卡');
  assert.ok(bad.length <= 5 && datas(bad.at(-1)).includes('lm_vq=v:7:5'));
});

test('停止、難度、刪除：只看指令；刪除要再確認', async () => {
  const a = world({ lm_vocab_stop: { ok: true, pos: 35 }, lm_vocab_level: { ok: true, level: 'mid' }, lm_vocab_wipe: { ok: true, answers: 3 }, lm_vocab_state: [state()] });
  assert.match(all(await lmVocabOA(say('停止英文'), ME, a.db, deps())), /今晚起不再送英文.*第 36 個字接下去/);
  assert.match(all(await lmVocabOA(say('停止英文'), ME, world({ lm_vocab_stop: { ok: true, pos: 35, open: true } }).db, deps())), /從還沒答完的那五個字接下去/);
  assert.match(all(await lmVocabOA(say('英文難度 中'), ME, a.db, deps())), /難度改成「中」/);
  assert.equal(datas(await lmVocabOA(say('英文難度'), ME, a.db, deps())).length, 3);
  const n = a.calls.length;
  assert.deepEqual(datas(await lmVocabOA(say('刪除英文紀錄'), ME, a.db, deps())), ['lm_vq=del', 'lm_vq=nodel']);
  assert.equal(a.calls.length, n, '還沒確認不刪');
  await lmVocabOA(tap('del'), ME, a.db, deps());
  assert.equal(a.calls.at(-1)![0], 'lm_vocab_wipe');
  assert.match(all(await lmVocabOA(say('停止英文'), ME, world({ lm_vocab_stop: { error: 'off' } }).db, deps())), /還沒開始/);
  assert.match(all(await lmVocabOA(say('停止英文'), ME, world({ lm_vocab_stop: Error('down') }).db, deps())), /稍後再試/);
  for (const x of ['say:hack:w', 'go:abc', 's:max', 'zzz', 'v:1']) assert.match(all(await lmVocabOA(tap(x), ME, a.db, deps())), /過期/, x);
});

test('早上只給還沒答完的人作答卡；晚上給一張卡，最後一天多一張復盤並接下一輪', async () => {
  const other = 'U' + 'b'.repeat(32);
  const a = world({ lm_vocab_state: [state(), state({ user: other, set: { ...state().set, done: true } })] });
  const m = await lmVocabMornings(a.db, [ME, other], NOW);
  assert.deepEqual([...m.keys()], [ME]);
  assert.match(all(m.get(ME)), /每題只有一次機會/);
  assert.deepEqual(datas(m.get(ME)), ['lm_vq=go:7']);

  const last = state({ today: '2027-01-11', set: { ...state().set, given: '2027-01-10', done: true, answered: 5 } });
  const b = world({
    lm_vocab_state: [last, state({ user: other, on: false })], lm_vocab_stats: { n: 35, right: 27, missed: [{ w: 'suitcase', c: 3 }] },
    lm_vocab_give: (x: any) => ({ ok: true, id: 8, words: x.p_words, review: null }), lm_vocab_round: { ok: true },
  });
  const n = await lmVocabNights(b.db, [ME, other], NOW);
  assert.deepEqual([...n.keys()], [ME]);
  assert.match(all(n.get(ME)!.cards[0]), /這 7 天答了 35 題，對 27 題。最常錯的是 suitcase。/);
  assert.deepEqual(datas(n.get(ME)!.cards[0]), ['lm_vq=keep', 'lm_vq=lv:mid']);
  assert.match(all(n.get(ME)!.cards[1].contents), /開始學.*vocab\.html\?set=8/);
  assert.deepEqual(b.names().slice(-3), ['lm_vocab_stats', 'lm_vocab_give', 'lm_vocab_round']);
  // 一個人出錯，其他人照送。
  const c = world({ lm_vocab_state: [state(), state({ user: other })], lm_vocab_give: (x: any) => (x.p_user === ME ? { error: 'boom' } : { ok: true, words: x.p_words, review: null, again: true }), lm_vocab_round: { ok: true } });
  const k = await lmVocabNights(c.db, [ME, other], NOW);
  assert.deepEqual([...k.keys()], [other]);
  assert.match(k.get(other)!.text, /還沒答完，今晚再看一次就好/);
});

const own = (o: any = {}): any => ({
  id: '00000000-0000-4000-8000-000000000001', member: ME, role: 'owner', goal: '每天五個職場英文', category: 'skills', mode: 'english', setup: { lm_vocab: true }, process: '', metric: '答完題數', unit: '題',
  base: 5, target: 5, direction: 'up', status: 'active', round: 1, start: '2027-01-05', end: '2027-01-11', day: 3, joined: 1, paused: false, muted: false, remind: 'both', asked: false,
  players: 1, total: 2, rounds: [], days: [], rv: [], ...o,
});
test('挑戰指令：英文不能用打卡、暫停、結束，都指到自己的指令；群組一起做早上只提一句', async () => {
  const hb: any = { now: NOW, memberUrl: '', checkin: async () => assert.fail('不該打卡'), regate: async () => [], mine: async () => [] };
  const a = world({ lm_habit_load: [own()] });
  for (const t of ['暫停挑戰', '挑戰提醒', '繼續挑戰']) assert.match(all(await lmHabitSay(t, ME, a.db, hb, async () => [])), /停止英文/, t);
  for (const op of ['v', 'n', 'p', 'm']) assert.match(all(await lmHabitTap(`hb:${op}:${own().id}:3:5`, ME, a.db, hb)), /停止英文/, op);
  assert.match(all(await lmHabitSay('今天的挑戰', ME, a.db, hb, async () => [])), /五題都答完就自動打卡/);
  assert.doesNotMatch(all(await lmHabitSay('復盤', ME, world({ lm_habit_load: [own({ day: 7 })] }).db, hb, async () => [])), /續下一輪|續輪/);
  const row = { id: own().id, goal: 'x', lm_mode: 'english', lm_setup: { lm_vocab: true } };
  assert.match(all(lmEndPick([row])), /停止英文/);
  assert.match(all(lmEndPick([row, { id: 'b', goal: '走路', lm_mode: 'habit', lm_setup: {} }])), /走路/);
  assert.equal((await lmHabitMornings(a.db, [ME], NOW)).size, 0, '自己的早上有作答卡');
  const g = world({ lm_habit_load: [own({ setup: {} })] });
  assert.match((await lmHabitMornings(g.db, [ME], NOW)).get(ME)!, /說「開始英文」/);
  assert.equal((await lmHabitNights(g.db, [ME], NOW)).size, 0);
});

test('發起挑戰選專長：私訊按「職場英文單字」就是開始英文；群組直接選日期，不用 AI', async () => {
  const draft = (data: any) => ({ step: 'goal', data, expires_at: '2099-01-01T00:00:00Z', updated_at: 'r' });
  const withDraft = (d: any, rpc: any = {}) => {
    const x = world(rpc);
    const from = x.db.from;
    x.db.from = (t: string) => Object.assign(from(t), t === 'lm_ch_drafts' ? { maybeSingle: async () => ({ data: d }) } : {});
    return x;
  };
  const cat = withDraft({ ...draft({}), step: 'cat' });
  const o: any = { now: NOW, limit: () => null, memberUrl: 'https://m' };
  assert.ok(datas(await lmChallengeOA({ type: 'postback', postback: { data: 'lm_ch=cat:skills' } }, ME, cat.db, o)).includes('lm_ch=eng'));
  assert.ok(!datas(await lmChallengeOA({ type: 'postback', postback: { data: 'lm_ch=cat:assets' } }, ME, cat.db, o)).includes('lm_ch=eng'));
  const p = withDraft(draft({ category: 'skills', mode: 'skills' }), { lm_vocab_state: [state({ on: false, set: null, pos: 0, consent: false })] });
  assert.ok(datas(await lmChallengeOA({ type: 'postback', postback: { data: 'lm_ch=eng' } }, ME, p.db, o)).includes('lm_vq=s:low'));
  const gid = 'C' + '1'.repeat(32);
  const g = withDraft(draft({ category: 'skills', mode: 'skills', group: gid, who: '小明' }));
  const out = await lmGroupOA({ type: 'postback', postback: { data: 'lm_ch=eng' }, source: { type: 'group', groupId: gid } }, ME, g.db, { ...o, gid, who: async () => '小明' });
  assert.match(all(out), /每個人要自己在私訊跟皮可說「開始英文」/);
  const saved = g.calls.find((x) => x[0] === 'upsert lm_ch_drafts')![1];
  assert.deepEqual([saved.step, saved.data.mode, saved.data.ai.daily_target], ['date', 'english', 5]);
  assert.ok(!saved.data.setup.lm_vocab, '群組的不是自己的那一條');
});

test('使用說明有寫英文的指令', () => {
  for (const x of ['開始英文', '停止英文', '英文難度', '刪除英文紀錄']) assert.ok(PICO_GUIDE.includes(x), x);
  assert.doesNotMatch(PICO_GUIDE, /多益/);
});

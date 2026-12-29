// 皮可職場英文（程式代號 lm_vocab_）的規則：純函式，不連資料庫、不呼叫 AI，可在 Node 測試。
// 選字、出題、比對聽寫、難度建議和 LINE 卡片都在這裡；流程和按鈕在 lm-vocab.ts。
//   * 每晚五個字，最多一個是三天前答錯的；50 個字學完就從頭複習。
//   * 難度只改題目：低＝中文＋少一兩個字母的單字，念單字；中＝例句裡的單字少一半字母，念整句；高＝只留第一個字母，念整句。
//   * 判讀只看聽寫出來的字：單字要對；念整句還要聽到七成的其他字。不替發音打分數，也不說發音不標準。
import { CENTER_LIFF } from '../../../src/center-menu.ts';
import { LMV_WORDS, type LmvWord } from './lm-vocab-words.ts';

export const LMV_POST = 'lm_vq=';
/** 單字網頁（vocab.html）：給哪一組、從哪個字開始看；都沒給就是最新的那一組。 */
export const lmvPage = (set?: number | null, word?: string) => {
  const q = [set ? `set=${set}` : '', word ? `w=${encodeURIComponent(word)}` : ''].filter(Boolean).join('&');
  return `${CENTER_LIFF}/vocab.html${q ? '?' + q : ''}`;
};
/** 挑戰的做法名稱（lm_challenges.lm_mode）；自己學的那一條另外有 lm_setup.lm_vocab。 */
export const LMV_MODE = 'english';
export const LMV_PER = 5;
export const LMV_START = '開始英文';
export const LMV_STOP = '停止英文';
export const LMV_WIPE = '刪除英文紀錄';
/** 開始、停止的自然說法：整句就是這個意思才算；多了日期、時間、「課」「嗎」或別的事，都照平常的訊息處理。 */
const LMV_WHO = '(?:皮可[,，、:：]?)?(?:請|麻煩)?(?:幫我)?';
const LMV_ENG = '(?:我的|每天的?|每日)?(?:職場)?(?:常用)?英[文語]';
const LMV_NOUN = '(?:的)?(?:單字練習|練習|單字|學習|挑戰)?';
const LMV_SAY_START = [
  new RegExp(`^${LMV_WHO}(?:我(?:想要|想|要))?(?:重新開始|開始|繼續|恢復|啟動|開啟)${LMV_ENG}${LMV_NOUN}吧?$`),
  // 「我想開始學英文」多半是在聊目標，所以有「我」的不算。
  new RegExp(`^${LMV_WHO}(?:重新開始|開始|繼續)(?:練習?|學習?|背)${LMV_ENG}(?:單字)?吧?$`),
  /^英[文語](?:單字)?(?:練習)?開始吧?$/,
];
const LMV_SAY_STOP = [
  new RegExp(`^${LMV_WHO}(?:我(?:想要|想|要))?(?:先)?(?:停止|暫停|停掉|關閉|關掉|結束|取消)${LMV_ENG}${LMV_NOUN}吧?$`),
  new RegExp(`^${LMV_WHO}(?:先)?(?:停止|暫停)(?:練習?|學習?|背|送|傳)${LMV_ENG}(?:單字)?吧?$`),
  new RegExp(`^${LMV_WHO}(?:不要|別)再?(?:送|傳|推播?)${LMV_ENG}(?:單字)?了?$`),
  /^英[文語](?:單字)?(?:練習)?(?:先)?(?:停止|暫停)吧?$/,
];
/** 這句話是不是要開始或停止英文；exact 是照著指令打的。 */
export function lmvSay(text: string): { act: 'start' | 'stop'; exact: boolean } | null {
  const t = text.replace(/\s+/g, '').replace(/[。.!！~～]+$/, '');
  if (t === LMV_START || t === LMV_STOP) return { act: t === LMV_START ? 'start' : 'stop', exact: true };
  if (LMV_SAY_START.some((r) => r.test(t))) return { act: 'start', exact: false };
  return LMV_SAY_STOP.some((r) => r.test(t)) ? { act: 'stop', exact: false } : null;
}
// ---------- 沒說「開始」「停止」的短句 ----------
// 不列一句一句的說法，改看整句是不是只由「練英文」會用到的詞組成：剩下別的字（課、考試、書、三點、明天、小孩、提醒…）就不是，
// 照平常的行程和記事處理；字都對、只是意思不確定的，先給確認卡問，不默默存成記事。
/** 直接說名稱：「英文練習」「學英文」。 */
const LMV_NAME = [
  new RegExp(`^${LMV_WHO}(?:今晚的?)?(?:職場)?(?:常用)?英[文語](?:的)?(?:單字練習|練習|單字卡?|學習)?吧?$`),
  new RegExp(`^${LMV_WHO}(?:打開|看|來|做)(?:今晚的?)?(?:職場)?(?:常用)?英[文語](?:的)?(?:單字練習|練習|單字卡?|學習)吧?$`),
  new RegExp(`^${LMV_WHO}(?:練習?|學習?|背|念|唸|複習)(?:一下)?(?:職場)?(?:常用)?英[文語](?:單字)?吧?$`),
];
const LMV_BAG = new RegExp(
  '^(?:' + [
    '英[文語]', 'english', '多益', 'toeic', '單字卡?', '字卡', '卡片', '練習?', '學習?', '挑戰', '小考', '測驗', '題目', '發音', '例句', '網頁', '職場', '常用',
    '皮可', '我們?', '請', '麻煩', '幫', '給', '想要?', '要', '來', '去', '重新', '開始', '繼續', '恢復', '啟動', '開啟', '打開', '進入', '進行', '看', '做', '背', '念', '唸', '讀', '聽', '複習',
    '停止', '停掉', '暫停', '停', '關閉', '關掉', '結束', '取消', '不', '別', '送', '傳', '推播', '每天', '每日', '每晚', '今天', '今晚', '晚上', '現在', '馬上', '再', '先', '一下', '的', '了', '吧', '啦', '喔', '囉', '[,，、:：]',
  ].join('|') + ')+$', 'i');
const LMV_HALT = /停|關閉|關掉|結束|取消|不|別/;
export type LmvTopic = { act: 'name' | 'ask'; /** 有停止或否定的字：只問正在學的人，卡片多一個停止。 */ halt: boolean; /** 沒說「英文」，只說單字、多益：只問正在學的人。 */ weak: boolean };
/** 整句都在講練英文的短句；lmvSay 認得的不會走到這裡。 */
export function lmvTopic(text: string): LmvTopic | null {
  const t = text.replace(/\s+/g, '').replace(/[。.!！~～]+$/, '');
  if (!t || t.length > 16) return null;
  if (LMV_NAME.some((r) => r.test(t))) return { act: 'name', halt: false, weak: false };
  if (!LMV_BAG.test(t)) return null;
  const weak = !/英[文語]|english/i.test(t);
  return weak && !/多益|toeic|單字/i.test(t) ? null : { act: 'ask', halt: LMV_HALT.test(t), weak };
}
/** 「幫我記下來」：把原句帶在按鈕裡，按了照原句存成記事。 */
export const LMV_NOTE = 'note:';
export const lmvNoteBtn = (text: string): LmvBtn => ({ label: '幫我記下來', data: LMV_NOTE + text.trim().slice(0, 40) });
export const lmvAskCard = (text: string, halt: boolean) =>
  lmvCard('📘 要打開英文練習嗎？', '你是要打開每晚五個字的英文練習，還是要我把這句話記下來？', [
    { label: '打開英文練習', data: 'open', main: true }, ...(halt ? [{ label: '停止英文', data: 'stop' }] : []), lmvNoteBtn(text),
  ]);
/** 同意卡的版本；內容改了要加 1。 */
export const LMV_CONSENT = 1;
export type LmvLevel = 'low' | 'mid' | 'high';
export const LMV_LEVELS: LmvLevel[] = ['low', 'mid', 'high'];
export const LMV_LEVEL_NAME: Record<LmvLevel, string> = { low: '低', mid: '中', high: '高' };

export type LmvSet = { id: number; words: string[]; review: string | null; quiz: boolean; given: string; done: boolean; answered: number };
export type LmvState = {
  user: string; member: boolean; on: boolean; level: LmvLevel; consent: boolean; pos: number; today: string;
  set: LmvSet | null; due: string[]; recent: { right: number; n: number }[];
  ch: { id: string; status: string; start: string; end: string; round: number; total: number } | null;
};
export type LmvAsk = { set: number; slot: number; n: number; word: string; level: LmvLevel };

const INK = '#2B2A4A', SOFT = '#7A7994', BLUE = '#5B6CFF', DEEP = '#4453E0', SKY = '#E4E8FF', PAPER = '#FFFFFF', ART = '#E3E6FC';

export const lmvWord = (w: string): LmvWord | undefined => LMV_WORDS.find((x) => x.w === w);
/** 自己學的那一條挑戰（不是群組一起做的）。 */
export const lmvOwn = (h: { mode?: string | null; setup?: any }) => h.mode === LMV_MODE && !!h.setup?.lm_vocab;

// ---------- 選字 ----------
/** 今晚的新一組：該複習的最早那個字放最後一格，其他照順序往下；學完從頭來。 */
export function lmvPick(s: Pick<LmvState, 'pos' | 'due'>, all: LmvWord[] = LMV_WORDS) {
  const review = s.due.find((w) => all.some((x) => x.w === w)) ?? null;
  const words: string[] = [];
  let used = 0;
  // 從頭複習時，新字可能剛好就是複習的那個字：跳過，但一樣往前走。
  for (let i = 0; words.length < LMV_PER - (review ? 1 : 0) && i < all.length; i++) {
    const w = all[(s.pos + i) % all.length].w;
    used++;
    if (w !== review) words.push(w);
  }
  if (review) words.push(review);
  return { words, review, used };
}
/** 接下去會從第幾個字開始。 */
export const lmvNextNo = (pos: number, all: LmvWord[] = LMV_WORDS) => (pos % all.length) + 1;

/** 今晚要不要送、送哪一種；今天已經給過（剛開始的那天）就不送。 */
export function lmvTonight(s: LmvState): 'no' | 'again' | 'new' {
  if (!s.on || !s.member) return 'no';
  if (s.set && s.set.given >= s.today) return 'no';
  return s.set?.quiz && !s.set.done ? 'again' : 'new';
}
/** 早上可以考：昨晚以前給的、同意錄音、還沒答完。 */
export const lmvQuizOpen = (s: LmvState) => s.on && s.consent && !!s.set?.quiz && !s.set.done && s.set.given < s.today;

// ---------- 出題 ----------
/** 五捨六入到偶數（和產字庫時的程式一樣）。 */
const lmvRound = (x: number) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));
/** 把字母挖空：低少一兩個、中少一半（頭尾留著）、高只留第一個。 */
export function lmvMask(word: string, level: LmvLevel) {
  const ix = [...word].map((c, i) => (/\p{L}/u.test(c) ? i : -1)).filter((i) => i >= 0);
  const hide = new Set<number>();
  if (level === 'high') ix.slice(1).forEach((i) => hide.add(i));
  else {
    const inner = ix.slice(1, -1);
    const want = Math.min(inner.length, level === 'low' ? Math.min(2, Math.max(1, lmvRound(ix.length * 0.25))) : Math.max(2, lmvRound(ix.length * 0.5)));
    const step = inner.length / want;
    for (let i = 0; i < want; i++) hide.add(inner[Math.floor(step * i + step / 2)]);
  }
  return [...word].map((c, i) => (hide.has(i) ? '_' : c)).join('');
}
/** 連在一起的底線會變成一條線，數不出幾個字母，所以中間加空格。 */
const lmvSpaced = (m: string) => [...m].join(' ');
const lmvInText = (m: string) => m.replace(/_{2,}/g, (u) => [...u].join(' '));
const lmvFind = (word: string) => new RegExp(`(?<![A-Za-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z])`, 'i');
export const lmvCloze = (w: LmvWord, level: LmvLevel) => w.en.replace(lmvFind(w.w), lmvInText(lmvMask(w.w, level)));

// ---------- 比對聽寫 ----------
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
/** 聽寫常把數字寫成阿拉伯數字（300、10th），換成英文字再比。 */
function lmvNumber(n: number): string[] {
  if (n < 20) return [ONES[n]];
  if (n < 100) return [TENS[Math.floor(n / 10)], ...(n % 10 ? [ONES[n % 10]] : [])];
  if (n < 1000) return [ONES[Math.floor(n / 100)], 'hundred', ...(n % 100 ? lmvNumber(n % 100) : [])];
  return [String(n)];
}
export function lmvTokens(text: string): string[] {
  const out: string[] = [];
  const clean = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’‘`]/g, '');
  for (const t of clean.match(/\d+(?:st|nd|rd|th)?|[a-z]+/g) ?? []) {
    const d = /^(\d+)(st|nd|rd|th)?$/.exec(t);
    if (!d) out.push(t);
    else {
      const ws = lmvNumber(Number(d[1]));
      if (d[2]) {
        const last = ws.pop()!;
        ws.push(ORDINAL[last] ?? (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th'));
      }
      out.push(...ws);
    }
  }
  return out;
}
/** 沒聲音或只有雜音時，聽寫常會自己生出這幾句：當成沒聽清楚。 */
const LMV_NOISE = /^(?:thank you(?: very much| so much)?(?: for watching)?|thanks(?: for watching)?|you|bye(?: bye)?|(?:please )?subscribe|hm+|u[hm]+|ah+|oh|mm+)$/;

export type LmvVerdict = { result: 'right' | 'wrong' | 'unclear'; why: '' | 'word' | 'sentence'; heard: string };
export function lmvJudge(text: string, w: LmvWord, level: LmvLevel): LmvVerdict {
  const heard = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const said = lmvTokens(heard);
  if (!said.length || LMV_NOISE.test(said.join(' '))) return { result: 'unclear', why: '', heard };
  const ok = new Set([w.w, ...(w.homo ?? [])].map((x) => lmvTokens(x).join('')));
  // 複合字常被寫成兩個字（photo copy、suit case），相鄰兩三個字合起來一樣也算。
  let at = -1, len = 0;
  for (let i = 0; i < said.length && at < 0; i++)
    for (let n = 1; n <= 3 && i + n <= said.length; n++) if (ok.has(said.slice(i, i + n).join(''))) { (at = i), (len = n); break; }
  if (at < 0) return { result: 'wrong', why: 'word', heard };
  if (level === 'low') return { result: 'right', why: '', heard };
  const rest = [...said.slice(0, at), ...said.slice(at + len)];
  const need = lmvTokens(w.en.replace(lmvFind(w.w), ' '));
  const got = need.filter((t) => {
    const i = rest.indexOf(t);
    if (i >= 0) rest.splice(i, 1);
    return i >= 0;
  }).length;
  return got >= need.length * 0.7 ? { result: 'right', why: '', heard } : { result: 'wrong', why: 'sentence', heard };
}

/** 連兩天全對建議調高；連兩天最多對兩題建議調低。 */
export function lmvSuggest(s: Pick<LmvState, 'recent' | 'level'>): 'up' | 'down' | null {
  const [a, b] = s.recent;
  if (!a || !b) return null;
  if (s.level !== 'high' && [a, b].every((x) => x.n >= LMV_PER && x.right === x.n)) return 'up';
  if (s.level !== 'low' && [a, b].every((x) => x.right <= 2)) return 'down';
  return null;
}
export const lmvStep = (level: LmvLevel, by: 1 | -1): LmvLevel => LMV_LEVELS[Math.max(0, Math.min(2, LMV_LEVELS.indexOf(level) + by))];

// ---------- LINE ----------
export type LmvBtn = { label: string; data: string; say?: string; voice?: boolean };
const lmvAction = (b: LmvBtn) => ({
  type: 'postback', label: b.label.slice(0, 20), data: LMV_POST + b.data,
  // openVoice：手機版 LINE 12.6.0 以上會直接打開語音輸入，舊版和電腦版就只是送出按鈕。
  ...(b.voice ? { inputOption: 'openVoice' } : { displayText: (b.say ?? b.label).slice(0, 300) }),
});
export const lmvQuick = (btns: LmvBtn[]) => (btns.length ? { quickReply: { items: btns.map((b) => ({ type: 'action', action: lmvAction(b) })) } } : {});
export const lmvText = (text: string, btns: LmvBtn[] = []) => ({ type: 'text', text, ...lmvQuick(btns) });
export function lmvCard(title: string, body: string, btns: (LmvBtn & { main?: boolean })[] = [], uri?: { label: string; uri: string }) {
  const footer: any[] = btns.map((b) => ({ type: 'button', style: b.main ? 'primary' : 'secondary', ...(b.main ? { color: BLUE } : {}), height: 'sm', action: lmvAction(b) }));
  if (uri) footer.push({ type: 'button', style: 'primary', color: BLUE, height: 'sm', action: { type: 'uri', label: uri.label, uri: uri.uri } });
  return {
    type: 'flex', altText: `${title}：${body}`.replace(/\s+/g, ' ').slice(0, 400),
    contents: {
      type: 'bubble', size: 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: SKY, paddingAll: '12px', contents: [{ type: 'text', text: title, weight: 'bold', color: INK, wrap: true }] },
      body: { type: 'box', layout: 'vertical', backgroundColor: PAPER, contents: [{ type: 'text', text: body.slice(0, 1500), wrap: true, size: 'sm', color: INK }] },
      ...(footer.length ? { footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footer } } : {}),
    },
  };
}

/** 例句切成三段，中間那段是要上色的單字。 */
export function lmvSplit(w: LmvWord): [string, string, string] {
  const m = lmvFind(w.w).exec(w.en)!;
  return [w.en.slice(0, m.index), m[0], w.en.slice(m.index + m[0].length)];
}
/** 今晚的一張卡：第一個字的圖、五個字和中文、「開始學」打開單字網頁。發音都在網頁播，聊天室不再傳語音。 */
export function lmvCards(words: string[], review: string | null, image: string, set?: number | null) {
  const list = words.map(lmvWord).filter((x): x is LmvWord => !!x);
  return {
    type: 'flex', altText: `今晚的英文單字：${list.map((x) => x.w).join('、')}`.slice(0, 400),
    contents: {
      type: 'bubble', size: 'kilo',
      ...(image ? { hero: { type: 'image', url: image, size: 'full', aspectRatio: '5:4', aspectMode: 'fit', backgroundColor: ART } } : {}),
      body: {
        type: 'box', layout: 'vertical', spacing: 'sm', backgroundColor: PAPER,
        contents: [
          { type: 'text', text: '今晚的五個字', size: 'lg', weight: 'bold', color: INK },
          ...list.map((w) => ({
            type: 'box', layout: 'baseline', spacing: 'md',
            contents: [
              { type: 'text', text: w.w, size: 'md', weight: 'bold', color: DEEP, flex: 5, adjustMode: 'shrink-to-fit' },
              { type: 'text', text: `${w.zh}${w.w === review ? '（複習）' : ''}`, size: 'sm', color: SOFT, flex: 5, wrap: true },
            ],
          })),
        ],
      },
      footer: { type: 'box', layout: 'vertical', contents: [{ type: 'button', style: 'primary', color: DEEP, height: 'sm', action: { type: 'uri', label: '開始學', uri: lmvPage(set) } }] },
    },
  };
}
/** 以前的卡片按「單字」「例句」：給網頁的入口，不再傳語音。 */
export const lmvMoved = (word: string) => lmvCard('🔊 發音搬到網頁了', `打開就能聽 ${word}，聊天室不會再跳出語音。`, [], { label: '打開單字網頁', uri: lmvPage(null, word) });

/** 早安底下的作答卡。 */
export const lmvQuizCard = (s: LmvState) => {
  const left = s.set!.words.length - s.set!.answered;
  return lmvCard('📘 早安，英文時間', `${s.set!.answered ? `還有 ${left} 題沒答，接著答就好。` : `昨晚的 ${left} 個字，每題只有一次機會。`}\n要錄音念出來，請用手機，找個安靜的地方。`, [{ label: '開始作答', data: `go:${s.set!.id}`, voice: true, main: true }]);
};
const LMV_MIC: LmvBtn = { label: '🎙️ 錄音', data: 'mic', voice: true };
const LMV_REST: LmvBtn = { label: '等一下再答', data: 'rest' };
/** 一題；lead 是上一題的結果，放在同一則前面。 */
export function lmvQuestion(q: LmvAsk, lead = '') {
  const w = lmvWord(q.word)!;
  const ask = q.level === 'low'
    ? `${w.zh}（${w.pos}）\n${lmvSpaced(lmvMask(w.w, 'low'))}\n\n按住麥克風，念出這個單字。`
    : `${lmvCloze(w, q.level)}\n${w.tr}\n\n按住麥克風，念出整句。`;
  return lmvText([lead, `第 ${q.slot} 題（共 ${q.n} 題）\n${ask}`].filter(Boolean).join('\n\n'), [LMV_MIC, LMV_REST]);
}
export const lmvRetry = (more: number) =>
  lmvText(`這段我沒聽清楚，不算用掉機會。靠近麥克風再錄一次就好${more === 1 ? '，再聽不清楚就先跳過這題' : ''}。`, [LMV_MIC, LMV_REST]);

export const lmvLevelCard = (level: LmvLevel | null, op: 's' | 'lv') =>
  lmvCard('📘 題目要多難？', '低：看中文和少一兩個字母的單字，念單字\n中：看例句，單字少一半字母，念整句\n高：看例句，單字只剩第一個字母，念整句\n\n之後說「英文難度 中」就能換。', LMV_LEVELS.map((l) => ({ label: LMV_LEVEL_NAME[l], data: `${op}:${l}`, say: `難度${LMV_LEVEL_NAME[l]}`, main: l === (level ?? 'low') })));
export const lmvConsentCard = (level: LmvLevel) =>
  lmvCard('🔒 錄音怎麼用', [
    '收什麼：你早上念英文的錄音。',
    '做什麼：送到 OpenAI 轉成文字，比對有沒有念對。不替發音打分數。',
    '留多久：錄音判完就丟掉，只留聽寫的文字、對錯和日期。說「停止英文」滿 30 天自動刪除，也可以說「刪除英文紀錄」馬上刪。',
    '誰看得到：只有你。一起挑戰的群組只看得到你今天有沒有完成；皮可大腦和連接的其他 AI 都讀不到。',
    'LINE 聊天室裡的錄音我刪不掉，要你自己刪。',
    '不同意也可以，就只看單字卡，早上不考。',
  ].join('\n\n'), [{ label: '同意，開始', data: `c:y:${level}`, main: true }, { label: '先不錄音', data: `c:n:${level}` }]);

/** 五題都答完那一句。 */
export function lmvDoneText(right: number, n: number, total: number | null) {
  const day = total === null ? '' : `，今天已打卡。累積 ${total}${total >= 66 ? ' 天，已經滿 66 天' : '／66 天'}`;
  return `${n === LMV_PER ? '五' : `${n} `}題都答完了，對 ${right} 題${day}。`;
}
export const lmvSuggestCard = (how: 'up' | 'down', level: LmvLevel) => {
  const to = lmvStep(level, how === 'up' ? 1 : -1);
  return lmvCard('📘 難度要調嗎？', how === 'up' ? `連兩天都全對，要不要調到「${LMV_LEVEL_NAME[to]}」？` : `這兩天的題目比較難，要不要調到「${LMV_LEVEL_NAME[to]}」？`, [{ label: how === 'up' ? '調高' : '調低', data: `lv:${to}`, main: true }, { label: '不用', data: 'keep' }]);
};
/** 每 7 天的晚上：只報告、問難度，不問要不要續。 */
export function lmvWeekCard(stats: { n: number; right: number; missed: { w: string; c: number }[] }, level: LmvLevel) {
  const miss = stats.missed.length ? `最常錯的是 ${stats.missed.map((x) => x.w).join('、')}。` : stats.n ? '沒有答錯的字。' : '';
  const body = stats.n ? `這 7 天答了 ${stats.n} 題，對 ${stats.right} 題。${miss}\n難度要調嗎？現在是「${LMV_LEVEL_NAME[level]}」。` : '這 7 天比較忙吧，單字都還留著，明天早上再接著答就好。';
  return lmvCard('📋 英文 7 天復盤', body, stats.n
    ? [{ label: '不用', data: 'keep', main: true }, ...(level !== 'high' ? [{ label: '調高', data: `lv:${lmvStep(level, 1)}` }] : []), ...(level !== 'low' ? [{ label: '調低', data: `lv:${lmvStep(level, -1)}` }] : [])]
    : []);
}
export const LMV_TONIGHT = '📘 今晚的五個字在下面，明天早上考你。想停就說「停止英文」。';
export const LMV_TONIGHT_READ = '📘 今晚的五個字在下面，按「開始學」看圖、聽發音。想停就說「停止英文」。';
export const LMV_AGAIN = '📘 昨天的字還沒答完，今晚再看一次就好，明天早上再接著答。';
/** 第一次開始時的小字：字表出處（授權要標示）和 AI 聲音。 */
export const LMV_CREDIT = '單字選自 TSL 1.2、NGSL 1.2（Browne、Culligan、Phillips，CC BY-SA 4.0，有挑選）。發音是 AI 合成的聲音。';

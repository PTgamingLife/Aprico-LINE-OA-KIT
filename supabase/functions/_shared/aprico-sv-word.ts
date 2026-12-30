// 錄短影音 (sv_) 的指令：「錄短影音」「短影音」「開始錄音」直接回一張打開頁面的卡片，不存成記事、不用 AI、不算則數。
// 做法和職場英文一樣（lm-vocab-model.ts）：看整句是不是只由這件事會用到的詞組成；有時間、人、地點或別的字
// （「明天三點拍短影音」「提醒我錄短影音」）就不是指令，照平常的行程和記事處理。字都對、只是意思不確定的先問。
import { CENTER_LIFF } from '../../../src/center-menu.ts';
import { lmvNoteBtn, lmvQuick } from './lm-vocab-model.ts';

const SV_WHO = '(?:皮可[,，、:：]?)?(?:請|麻煩)?(?:幫我|我想要?|我要|想要?|要)?(?:現在|馬上)?';
const SV_PAGE = '(?:的?(?:頁面?|功能))?吧?$';
/** 直接說名稱：「短影音」「錄短影音」「開始錄音」「看稿錄音」。 */
const SV_NAME = [
  new RegExp(`^${SV_WHO}(?:開始|打開|開啟|進入|來)?(?:錄製?)?(?:一支|一下|個)?短影[音片]${SV_PAGE}`),
  new RegExp(`^${SV_WHO}(?:開始|打開|開啟|進入)(?:看稿)?錄音${SV_PAGE}`),
  new RegExp(`^${SV_WHO}看稿錄音${SV_PAGE}`),
];
const SV_BAG = new RegExp(
  '^(?:' + [
    '短影[音片]', '影音', '錄音', '錄影', '錄製?', '拍攝?', '製作', '做', '剪輯?', '看稿', '口播', '提詞機?', '頁面?', '功能',
    '皮可', '我', '請', '麻煩', '幫', '想要?', '要', '來', '去', '重新', '開始', '繼續', '打開', '開啟', '進入', '看', '今天', '現在', '馬上', '再', '先', '一下', '一支', '個', '的', '了', '吧', '啦', '喔', '囉', '[,，、:：]',
  ].join('|') + ')+$');
const SV_TOPIC = /短影|影音|錄音|錄影|口播|提詞/;

/** open：直接打開；ask：先問要打開還是記下來；null：不是在說這件事。 */
export function svWord(text: string): 'open' | 'ask' | null {
  const t = String(text ?? '').replace(/\s+/g, '').replace(/[。.!！~～]+$/, '');
  if (!t || t.length > 16) return null;
  if (SV_NAME.some((r) => r.test(t))) return 'open';
  return SV_BAG.test(t) && SV_TOPIC.test(t) ? 'ask' : null;
}

/** 看稿錄音頁，和會員中心的「🎬 短影音」（上傳語音檔、確認字幕、看做好的）。 */
export const SV_REC_URL = `${CENTER_LIFF}/sv-rec.html`;
export const SV_PAGE_URL = `${CENTER_LIFF}/member.html?tab=sv`;

/** 打開短影音的卡片：看稿錄音、我的短影音，都留一個「幫我記下來」。 */
export function svOpenCard(text: string, how: 'open' | 'ask') {
  const title = how === 'ask' ? '🎬 要打開短影音嗎？' : '🎬 短影音';
  const body = how === 'ask' ? '要打開看稿錄音，還是要我把這句話記下來？' : '貼上稿子、看著字唸，錄完自動跳下一篇。勾選要做的，皮可做成 15–60 秒的直式短影音傳到 LINE。這是會員功能。';
  const button = (label: string, uri: string, main: boolean) => ({ type: 'button', style: main ? 'primary' : 'secondary', ...(main ? { color: '#5B6CFF' } : {}), height: 'sm', action: { type: 'uri', label, uri } });
  return {
    type: 'flex',
    altText: `${title}：${body}`.replace(/\s+/g, ' ').slice(0, 400),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: '#E4E8FF', paddingAll: '12px', contents: [{ type: 'text', text: title, weight: 'bold', color: '#2B2A4A', wrap: true }] },
      body: { type: 'box', layout: 'vertical', contents: [{ type: 'text', text: body, wrap: true, size: 'sm', color: '#2B2A4A' }] },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [button('開始看稿錄音', SV_REC_URL, true), button('我的短影音', SV_PAGE_URL, false)] },
    },
    ...lmvQuick([lmvNoteBtn(text)]),
  };
}

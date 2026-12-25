// 皮可開場與使用教學（程式代號 tg_，純函式，可在 Node 測試）：開場兩則、第 0 天提示、到期前一晚通知。
// 定位「提醒優先」：加好友後只請對方交代一件怕忘的事，時間到真的傳 LINE；其他功能放教學頁（tg.html）。
import { CENTER_LIFF, MEMBER_PAGE } from '../../../src/center-menu.ts';
import { TG_ADVANCED, TG_CARDS } from '../../../src/tg-cards.js';

export const TG_GUIDE_URL = CENTER_LIFF + '/tg.html';
export const TG_PRICE = 180;
const NAVY = '#1E3A5F', GREEN = '#06C755', INK = '#1F2937';
const DAY_MS = 86400000;
const local = (ms: number) => new Date(ms + 8 * 3600000).toISOString();

const quick = (words: string[]) => ({ items: words.map((w) => ({ type: 'action', action: { type: 'message', label: w.slice(0, 20), text: w } })) });
/** 深藍標題、LINE 綠按鈕的小卡（和廣告、推廣頁同一套顏色）。 */
export function tgCard(title: string, body: string, button?: { label: string; uri: string }, chips?: string[]) {
  return {
    type: 'flex',
    altText: `${title}：${body}`.slice(0, 400),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: NAVY, paddingAll: '12px', contents: [{ type: 'text', text: title, weight: 'bold', color: '#FFFFFF', wrap: true }] },
      body: { type: 'box', layout: 'vertical', backgroundColor: '#FFFFFF', contents: [{ type: 'text', text: body.slice(0, 1500), wrap: true, size: 'sm', color: INK }] },
      ...(button ? { footer: { type: 'box', layout: 'vertical', contents: [{ type: 'button', style: 'primary', height: 'sm', color: GREEN, action: { type: 'uri', label: button.label, uri: button.uri } }] } } : {}),
    },
    ...(chips ? { quickReply: quick(chips) } : {}),
  };
}

/** 三個範例句：第二句的時間一定還沒到（下午三點過了就換晚上，再晚就換明天）。 */
export function tgExamples(now: number) {
  const hm = local(now).slice(11, 16);
  const when = hm < '14:30' ? '今天下午3點' : hm < '19:30' ? '今天晚上8點' : '明天下午3點';
  return ['明天早上9點提醒我回電王經理', `${when}提醒我繳停車費`, '每天晚上10點提醒我記帳'];
}

/** 加好友後馬上送的兩則。start = tg_trial_start 的結果（第二張卡只說真的狀況）。 */
export function tgGreeting(start: { started?: boolean; trial_until?: string | null; member?: boolean } | null, now: number) {
  const button = { label: '看皮可會什麼（1 分鐘）', uri: TG_GUIDE_URL };
  const on = start?.trial_until && Date.parse(start.trial_until) > now;
  const second = start?.started
    ? ['🎁 3 天免費試用已經開始', '這 3 天提醒會真的送到，不用綁卡。\n想先看看我能幫你做什麼？']
    : start?.member
      ? ['👑 你是皮可會員', '提醒會準時送到。\n想看看我還能幫你做什麼？']
      : on
        ? ['🎁 免費試用進行中', '試用期間提醒會真的送到。\n想看看我還能幫你做什麼？']
        : start?.trial_until
          ? ['👋 歡迎回來', '你的免費試用已經用過了，成為會員後提醒會準時送到。\n想看看我還能幫你做什麼？']
          : ['👋 很高興認識你', '想先看看我能幫你做什麼？'];
  return [
    { type: 'text', text: '嗨，我是皮可 🐣 你的 LINE 秘書。\n怕忘的事丟給我，時間到我會傳 LINE 叫你。\n\n現在就試一件：點下面的句子，或用自己的話說。\n\n（為了找出錯誤、改善皮可，你和皮可的私訊對話會另外記一份紀錄，3 天後自動刪除。）' },
    tgCard(second[0], second[1], button, tgExamples(now)),
  ];
}

export const TG_HINT_TIME = '20:00';
/** 加好友當天到 20:00 一則都沒傳：送一次提示。19:00 後才加的人不送（剛看過開場）。 */
export const tgHint = (now: number) => ({ type: 'text', text: '還沒交代事情給我嗎？丟一句「明天幾點提醒我…」就好，時間到我會傳 LINE 叫你。', quickReply: quick(tgExamples(now)) });
export function tgHintDue(u: { tg_started_at?: string | null; tg_first_at?: string | null; tg_hint_at?: string | null }, now: number) {
  const started = Date.parse(u.tg_started_at ?? '');
  if (!Number.isFinite(started) || u.tg_first_at || u.tg_hint_at) return false;
  return local(started).slice(0, 10) === local(now).slice(0, 10) && local(started).slice(11, 13) < '19';
}

/** 到期前一晚：到期日是明天，而且這個到期時間還沒通知過（推薦延長後會有新的到期時間）。 */
export function tgEndDue(u: { trial_until?: string | null; tg_end_for?: string | null }, now: number) {
  const until = Date.parse(u.trial_until ?? '');
  if (!(until > now) || Date.parse(u.tg_end_for ?? '') === until) return false;
  return local(until).slice(0, 10) === local(now + DAY_MS).slice(0, 10);
}
export function tgEndCard(a: { until: string; started?: string | null; reminded: number; kept: number }) {
  const until = Date.parse(a.until);
  const days = (until - Date.parse(a.started ?? '')) / DAY_MS;
  const span = !(days > 3.1) ? '這 3 天' : '試用期間';
  const did = [a.reminded ? `提醒了 ${a.reminded} 件事` : '', a.kept ? `記下 ${a.kept} 件` : ''].filter(Boolean).join('、');
  return tgCard(`🎁 試用到明天 ${local(until).slice(11, 16)} 結束`, [did ? `${span}我幫你${did}。` : '', `想繼續讓我準時叫你，成為會員每月 NT$${TG_PRICE}。`].filter(Boolean).join('\n\n'), {
    label: '打開會員中心',
    uri: `${MEMBER_PAGE}?tab=member`,
  });
}

/** 教學頁能記的動作和卡片代號，其他一律不收。 */
export const TG_EVENTS = ['open', 'card_view', 'try_tap', 'plan_tap'];
export const TG_CARD_IDS: string[] = [...TG_CARDS.map((c: any) => c.id), ...TG_ADVANCED.map((c: any) => c.id), 'join', 'refer'];
export const tgEventOk = (event: unknown, card: unknown) => TG_EVENTS.includes(String(event)) && (event === 'open' ? !card : TG_CARD_IDS.includes(String(card)));

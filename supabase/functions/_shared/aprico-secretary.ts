// The Aprico OA is itself a secretary. A new friend's 3-day trial starts the moment they add the OA
// (tg_trial_start); after it a small weekly free allowance; a referral gift adds 3 trial days, and
// members (NT$180 a month) and the trial spend a monthly AI-cost allowance, at most 1/10 of it a day.
// Messages are kept and organised at the friend's 整理時間 (aprico-sec-tick.ts),
// and questions are answered at once. 「行事曆」 lists entries (free). What a user types is
// data, never an instruction.
import { EVD_AGAIN_WORD, evdAgain, evdCheck, evdFill, evdNote, evdRemember } from './aprico-evd.ts';
import { COURSE_WORD, courseDay } from './aprico-course-day.ts';
import { CENTER_LIFF } from '../../../src/center-menu.ts';
import { claudeText } from './metered-text.ts';
import { cleanTurn, resultText, rowsOf, TOUR_INSTRUCTIONS, TOUR_SCHEMA } from './aprico-tour.ts';
export { cleanEvents, eventLine } from './aprico-tour.ts';
import { eventLine } from './aprico-tour.ts';
import { digestText, isQuestion, keptText, recordsOf, secSettings, TIRED } from './aprico-sec-model.ts';
import { organizeUser } from './aprico-sec-tick.ts';
import { brainAfter, brainAsk, knownFor } from './aprico-sec-brain.ts';
import { type Brain, embedPending, logUsage, recall } from './pico-brain.ts';
import { COMMAND_WORDS, type Route, routeTurn } from './aprico-sec-route.ts';
import { DRAW_PREFIX, DRAW_SHOW_WORD, DRAW_STOP_WORD, draftOf, drawRefusal, drawStart, drawTap, drawText, type DrawSay, showPlan, stopPlan } from './aprico-sec-draw.ts';
import type { Recall } from './pico-brain-model.ts';
import { groupsNow } from './aprico-sec-group-digest.ts';
import { pictureTurn } from './aprico-sec-picture.ts';
import { keepMemories, picoCharge, picoCounts, picoOpen, picoState, picoTurn } from './aprico-sec-pico.ts';
import { applyShare, askShare, SHARE_PREFIX } from './aprico-sec-share.ts';
import { applyEdit, EDIT_PREFIX, editCard, editRows } from './aprico-sec-edit.ts';
import { picoAct, withAskBack } from './aprico-sec-pico-act.ts';
import { ACCOUNT_INSTRUCTIONS, accountFacts, FACTS_INSTRUCTIONS, GUIDE_INSTRUCTIONS, hasPrice, isAccountAsk, isHowTo, isPriceAsk, noPrice, PICO_FACTS, PICO_GUIDE, PRICE_FIRST_INSTRUCTIONS, PRICE_FIRST_REPLY } from './pico-guide.ts';
import { secIching } from './aprico-iching.ts';
import { svFromLine } from './aprico-sv.ts';
import { svOpenCard, svWord } from './aprico-sv-word.ts';
import { isShortVoice, transcribe, voiceToRecords, voiceUsd } from './aprico-sec-voice.ts';
import { applyStash, STASH_PREFIX, stashCard, stashCardOf, stashKinds, stashRows } from './aprico-sec-stash.ts';
import { lastPick, pickAsk, pickIds, savePick } from './aprico-sec-pick.ts';
import { applyNoteEdit, NOTE_EDIT_PREFIX, noteEditAsk, noteEditCard } from './aprico-sec-note-edit.ts';
import { lmAutoCard, lmCall, lmChallengeOA, lmSaidCard } from './lm-challenge-oa.ts';
import { lmvNoteOf, lmVocabOA, lmVocabTopic } from './lm-vocab.ts';
import { lmvNoteBtn, lmvQuick, lmvTopic } from './lm-vocab-model.ts';
import { promoAsk } from './aprico-promo-model.ts';
import { promoRedeem, type PromoTurn } from './aprico-promo.ts';
import { apricoBuildCenterOpen } from './aprico-closed.ts';
import { rm1Apply, type Rm1Set, rm1Set } from './aprico-rm1.ts';
import { RM1_DAY_KINDS, RM1_PREFIX, rm1Like } from './aprico-rm1-model.ts';
import { tgFirst } from './aprico-tg.ts';
import { TG_GUIDE_URL, tgCard, tgGreeting } from './aprico-tg-model.ts';

export type Deps = {
  authenticated: boolean;
  db: any;
  /** The friend's own handle (pico_app): sharing and group 整理 act only as them. Without it `db`. */
  picoFor?: (userId: string) => Promise<any>;
  aiKey: string;
  /** The operator's own LINE user id: may try everything as a new friend with 「測試導覽」. */
  operator?: string;
  /** A picture a friend sent (LINE message content), as base64; null when it cannot be fetched. */
  content?: (messageId: string) => Promise<{ type: string; data: string } | null>;
  /** 語音轉短影音: a voice message's bytes from LINE, and the Whisper key. */
  audio?: (messageId: string) => Promise<{ bytes: Uint8Array; type: string } | null>;
  whisperKey?: string;
  reply: (token: string, messages: any[]) => Promise<unknown>;
  push?: (to: string, messages: any[]) => Promise<unknown>;
  /** 對話紀錄（pico-chatlog.ts）：語音聽寫出來的字。後台開關關著時什麼都不記。 */
  heard?: (userId: string, text: string) => unknown;
  fetcher?: typeof fetch;
  now?: () => number;
  /** 皮可大腦（OpenAI 向量）；沒傳就不查、不存大腦。 */
  brain?: Brain;
  /** 自由回答：沒「？」的私訊先用便宜模型分類（aprico-sec-route.ts）。沒開就照舊存起來等整理。 */
  route?: boolean;
  /** 畫圖（aprico-sec-draw.ts）用的 OpenAI key；沒有就不能畫。 */
  drawKey?: string;
};

/** 「畫圖」這幾個字直接開始畫圖對話（不用 AI 分類）。 */
export const DRAW_WORDS = ['畫圖', '幫我畫圖', '我要畫圖', '畫一張圖'];
/** 畫圖對話的卡片：按鈕是 drw= postback，按下去顯示成本人說的話。 */
export function drawCard(say: DrawSay) {
  const c: any = card(say.title, say.body);
  if (say.buttons?.length)
    c.quickReply = { items: say.buttons.map((b) => ({ type: 'action', action: { type: 'postback', label: b.label.slice(0, 20), data: DRAW_PREFIX + b.act, displayText: b.label } })) };
  return c;
}
/** 看起來是要畫圖（這種句子就算有「嗎」或在皮可聊天模式中也先分類）。 */
export const DRAW_HINT = /(?<![計規企策])畫(?!面)|(生成|產生|做|製作).{0,8}(圖|插畫|卡片|頭貼|桌布)|每日畫圖|每天.{0,12}圖/;

export const MEMBER_URL = CENTER_LIFF + '/member.html';
/** 「測試導覽」：營運者接下來這麼多則被當成試用中的新朋友。 */
const TEST_TOTAL = 15;
export const SUGGESTIONS = ['明天早上9點提醒我回電', '週五下午三點開會'];
const SKY = '#E4E8FF',
  SUN = '#FFD98A',
  INK = '#2B2A4A',
  PAPER = '#FFFFFF';

const quick = (words: string[]) => ({
  items: words.map((w) => ({ type: 'action', action: { type: 'message', label: w.slice(0, 20), text: w } })),
});
export function card(title: string, body: string, opts: { button?: { label: string; uri: string }; chips?: string[]; sun?: boolean } = {}) {
  return {
    type: 'flex',
    altText: `${title}：${body}`.slice(0, 400),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: opts.sun ? SUN : SKY,
        paddingAll: '12px',
        contents: [{ type: 'text', text: title, weight: 'bold', color: INK, wrap: true }],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: PAPER,
        contents: [{ type: 'text', text: body.slice(0, 1500), wrap: true, size: 'sm', color: INK }],
      },
      ...(opts.button
        ? {
            footer: {
              type: 'box',
              layout: 'vertical',
              contents: [
                {
                  type: 'button',
                  style: 'primary',
                  color: '#5866D6',
                  action: { type: 'uri', label: opts.button.label, uri: opts.button.uri },
                },
              ],
            },
          }
        : {}),
    },
    ...(opts.chips ? { quickReply: quick(opts.chips) } : {}),
  };
}

/** What a friend who has not started the trial gets on a course day. */
const COURSE_HINT = () =>
  card('📚 今天是課程日', `請跟著老師一起操作。輸入「${COURSE_WORD}」就可以開始。`, { chips: [COURSE_WORD], sun: true });

export const PICO_WORD = '皮可';
/** 本人的方案（會員中心同樣的來源：pico_user、line_oa_kit_quota_status、pico_take），測試模式不查。 */
async function accountOf(db: any, userId: string, peek: any, now: number, testing: boolean) {
  if (testing) return '';
  const [{ data: user }, { data: quota }] = await Promise.all([
    db.rpc('pico_user', { p_user: userId }),
    db.rpc('line_oa_kit_quota_status', { p_subject: userId }),
  ]);
  const num = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? Number(v) : null);
  return accountFacts({
    kind: peek?.kind,
    left: num(peek?.left) ?? undefined,
    dayPct: num(peek?.day_pct),
    monthPct: quota?.paid ? (num(quota?.percentLeft) ?? num(peek?.month_pct)) : null,
    trialUntil: user?.trial_until ?? null,
    paid: quota?.paid === true,
    paidUntil: quota?.paid === true ? (quota.paidUntil ?? null) : null,
    now,
  });
}
/** 看起來是要改、刪已經有的行程（「取消12/25 15:00 開會」「把明天的看牙醫改到後天」）；挑戰、訂閱、會員另有地方處理。 */
export const editLike = (text: string) =>
  !/挑戰|訂閱|會員|提醒/.test(text) &&
  (/^(請|幫我|麻煩)?\s*(取消|刪除|刪掉|移除).{2,}/.test(text) || /^(請|幫我|麻煩)?\s*(把|將).{1,40}(改到|改成|移到|延到|提前到|換到)/.test(text));
/** The commands, each a quick-reply button: words are sent as messages, pages are opened. */
export function picoCard(operator: boolean) {
  const say = (label: string, text = label) => ({ type: 'action', action: { type: 'message', label, text } });
  const open = (label: string, query: string) => ({ type: 'action', action: { type: 'uri', label, uri: `${MEMBER_URL}?${query}` } });
  const lines = [
    '・今天的挑戰：看今天要做什麼、打卡；打「發起挑戰」開始一個',
    '・行事曆：看接下來 7 天的行程',
    '・待辦：看還沒完成的待辦和備忘',
    '・整理：馬上整理你傳過的訊息',
    '・直接問：例如「我這週忙不忙」「我的會員到幾號」',
    '・畫圖（會員）：說「畫圖」，可以畫一次或每天早上一張；「每日畫圖」看設定',
    '・傳截圖：行事曆、課表的圖片直接傳，我幫你讀進去',
    '・會員碼：輸入朋友的 APR-XXXX（推薦登記）',
    '',
    '接下來 5 分鐘直接跟我說（或開頭加「皮可」一次說完）：',
    '・改行程：「把所有醒獅團改到 18:00～20:00」',
    '・刪行程：「取消週三的會議」',
    '・傳給朋友、聊天，或「幫我看行事曆」',
  ];
  const items = [
    say('🏁 今天的挑戰', '今天的挑戰'),
    say('📅 行事曆', '行事曆'),
    say('🗂️ 整理', '整理'),
    say('❓ 這週有什麼事', '我這週有什麼事？'),
    say('✅ 待辦', '待辦'),
    { type: 'action', action: { type: 'uri', label: '📖 使用教學', uri: TG_GUIDE_URL } },
    // 管理者多四個按鈕，LINE 最多 13 個：這個和「會員中心」開同一頁，管理者的省下來。
    ...(operator ? [] : [open('🧩 我的秘書', 'tab=member')]),
    open('👑 會員中心', 'tab=member'),
    open('🎁 推薦好友', 'tab=refer'),
    open('💬 問題回報', 'tab=report'),
  ];
  if (operator) {
    lines.push('', '管理者：測試導覽（看新朋友的開場）、結束測試、通知更新、加值碼');
    items.push(say('🧪 測試導覽', '測試導覽'), say('結束測試'), say('📣 通知更新', '通知更新'), say('🎟️ 加值碼', '加值碼'));
  }
  return { ...card('🐣 皮可在這裡', `點下面的按鈕，或直接輸入：\n${lines.join('\n')}`), quickReply: { items: items.slice(0, 13) } };
}

/** 4 characters, optional APR- prefix; I, O, 0, 1 are never used. */
export const refCode = (text: string) =>
  text.trim().toUpperCase().match(/^APR[-\s]?([A-HJ-NP-Z2-9]{4})$/)?.[1] ?? '';

const WEEK = '日一二三四五六';

export const CAL_WORD = '行事曆';
export const FOCUS_WORD = '專注';
export const GAME_WORD = '小遊戲';
export const GAMES_URL = 'https://ptgaminglife.github.io/Aprico-LINE-OA-KIT/games.html';
export const TODO_WORD = '待辦';
/** 限時頁（pg）: these exact words open 會員中心 → 📄 限時頁. No AI, nothing counted. */
export const PG_WORDS = ['開一頁', '做一頁', '限時頁'];
export const PG_URL = `${MEMBER_URL}?tab=member&view=pg`;
export const pgCard = () =>
  card('📄 限時頁', '把這幾天想看的行程、待辦、記帳或統計放在同一頁，1 到 5 天後自動到期。點下面的按鈕開一頁。', {
    button: { label: '打開限時頁', uri: PG_URL },
  });
const MAX_LINES = 12;
const more = (lines: string[]) =>
  lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `…還有 ${lines.length - MAX_LINES} 筆`] : lines;
/** 「行事曆」: the next 7 days, and a button to the 行事曆 page. */
export function calendarCard(events: { kind?: string; day: string; time: string; title: string }[]) {
  return card('📅 接下來 7 天', events.length ? more(events.map((e) => eventLine(e.kind === 'rm1_once' ? { ...e, title: `⏰ ${e.title}` } : e))).join('\n') : '接下來 7 天沒有行程。', {
    button: { label: '打開行事曆', uri: `${MEMBER_URL}?tab=records&view=calendar` },
    chips: SUGGESTIONS,
  });
}
/** 「待辦」: the to-dos and memos not in 庫存, and a button to the 待辦備忘 page. */
export function todoCard(items: { kind: string; title: string }[]) {
  const lines = items.map((t) => `${t.kind === 'memo' ? '📝' : '・'}${t.title}`);
  return card('✅ 待辦備忘', lines.length ? more(lines).join('\n') : '目前沒有待辦和備忘。', {
    button: { label: '打開待辦備忘', uri: `${MEMBER_URL}?tab=records&view=notes` },
  });
}

export function limitCard(take: { kind: string; reason?: string }) {
  if (take.kind === 'busy') return card('秘書現在有點忙', '今天使用的人太多了，請明天再試。');
  if (take.kind === 'free')
    return card(
      '這週的免費額度用完了',
      '下週一會再補滿。\n\n成為會員（每月 NT$180）每天都能用秘書，秘書還會準時推播提醒。之後也能把秘書搬進你自己的官方帳號。\n\n推薦 1 位朋友，可以再多試用 3 天。',
      { button: { label: '打開會員中心', uri: MEMBER_URL }, sun: true },
    );
  const until = take.reason === 'month' ? '這個月的額度用完了，下個月 1 號再陪你' : '今天的額度用完了，明天再陪你';
  return { type: 'text', text: `🐣 ${TIRED[Math.floor(Math.random() * TIRED.length)]} 💤\n（${until}；早晚整理和提醒照常）` };
}

/** 設好提醒的確認卡（aprico-rm1.ts）：實際會送的時間、內容，附「取消這個提醒」。 */
async function rm1Card(db: any, userId: string, text: string, set: Rm1Set, said = '') {
  // 同一句也講了行程（「明天三點看牙醫，兩點提醒我」）：這句照舊留給整理時間記行程。
  if (set.event) await db.from('pico_messages').insert([{ line_user_id: userId, text }]);
  const event = set.event ? '這句話裡的行程，我會在整理時間記進「行事曆」；想馬上整理就說「整理」。' : '';
  const c: any = tgCard(set.title, [said, set.body, event].filter(Boolean).join('\n\n'), set.join ? { label: '打開會員中心', uri: MEMBER_URL } : { label: '看皮可還會什麼', uri: TG_GUIDE_URL }, [CAL_WORD]);
  if (set.cancel) c.quickReply.items.push({ type: 'action', action: { type: 'postback', label: '取消這個提醒', data: set.cancel, displayText: '取消這個提醒' } });
  return c;
}

/** 「幫我記下來」：照原句存著等整理時間，不經過任何判斷，也不用 AI。和平常的記事一樣算一則。 */
async function keepOnly(deps: Deps, userId: string, text: string) {
  const peek = (await deps.db.rpc('pico_take', { p_user: userId, p_commit: false })).data;
  if (!peek?.allowed) return limitCard(peek ?? { kind: 'busy' });
  const { data: me } = await deps.db.from('pico_users').select('settings').eq('line_user_id', userId).limit(1).maybeSingle();
  const { error } = await deps.db.from('pico_messages').insert([{ line_user_id: userId, text }]);
  if (error) return card('秘書暫時沒聽清楚', '請再按一次。這一則不會扣次數。');
  const kept = (await deps.db.rpc('pico_take', { p_user: userId, p_commit: true })).data;
  return card('📝 收到', keptText(secSettings(me?.settings), kept ?? {}), { chips: ['行事曆'] });
}

export async function secretaryGateway(event: any, deps: Deps): Promise<boolean> {
  if (!deps.authenticated || !deps.db || event?.source?.type !== 'user') return false;
  const userId: string = event.source.userId ?? '';
  if (!/^U[0-9a-f]{32}$/.test(userId) || !event.replyToken) return false;
  // 聊天自動打卡：提到挑戰數字時，這則回覆後面多一張確認卡（lmAutoCard，和主要回覆同時進行）。
  let auto: Promise<any | null> | null = null;
  const reply = async (...m: any[]) => {
    // 最多等 8 秒，判斷太慢就照常回覆、不跳卡。
    const extra = auto ? await Promise.race([auto, new Promise((ok) => setTimeout(() => ok(null), 8000))]) : null;
    auto = null;
    return deps.reply(event.replyToken, [...m.flat(), ...(extra ? [extra] : [])].slice(0, 5));
  };
  if (event.type === 'follow') {
    // 加好友就開始 3 天試用（每人一次；封鎖再加回來、會員都不動）。
    const at = deps.now?.() ?? Date.now();
    const { data: start } = await deps.db.rpc('tg_trial_start', { p_user: userId });
    // On a course day new friends follow the class instead.
    await reply(courseDay(at) ? COURSE_HINT() : tgGreeting(start, at));
    return true;
  }
  // 第一次傳訊息的時間：加好友當天 20:00 的提示只給一則都沒傳的人（aprico-tg.ts）。
  if (event.type === 'message' || event.type === 'postback') await tgFirst(deps.db, userId, deps.now?.() ?? Date.now());
  // 確認修改 / 取消 on 皮可's card (aprico-sec-edit.ts): only the friend's own 行程 change.
  if (event.type === 'postback' && String(event.postback?.data ?? '').startsWith(EDIT_PREFIX)) {
    await reply({ type: 'text', text: await applyEdit(deps.db, userId, String(event.postback.data), deps.now?.() ?? Date.now()) });
    return true;
  }
  // 單次提醒的按鈕（aprico-rm1.ts）：做完了／30 分鐘後再提醒／取消這個提醒，只動本人的提醒。
  if (event.type === 'postback' && String(event.postback?.data ?? '').startsWith(RM1_PREFIX)) {
    await reply({ type: 'text', text: await rm1Apply(deps.db, userId, String(event.postback.data), deps.now?.() ?? Date.now()) });
    return true;
  }
  // 「確認傳送」/「取消」 on the 傳給朋友 card (aprico-sec-share.ts): sends only the friend's own rows to a linked friend.
  if (event.type === 'postback' && String(event.postback?.data ?? '').startsWith(SHARE_PREFIX)) {
    const own = deps.picoFor ? await deps.picoFor(userId) : deps.db;
    await reply({ type: 'text', text: await applyShare(own, userId, String(event.postback.data), deps.now?.() ?? Date.now()) });
    return true;
  }
  // 「全部收進庫存」/「不要」 on the 收進庫存 card (aprico-sec-stash.ts): only the friend's own 待辦／備忘.
  if (event.type === 'postback' && String(event.postback?.data ?? '').startsWith(STASH_PREFIX)) {
    await reply({ type: 'text', text: await applyStash(deps.db, userId, String(event.postback.data), deps.now?.() ?? Date.now()) });
    return true;
  }
  // 「確認修改」/「取消」 on the 改備忘 card (aprico-sec-note-edit.ts): only the friend's own 備忘／待辦.
  if (event.type === 'postback' && String(event.postback?.data ?? '').startsWith(NOTE_EDIT_PREFIX)) {
    await reply({ type: 'text', text: await applyNoteEdit(deps.db, userId, String(event.postback.data), deps.now?.() ?? Date.now()) });
    return true;
  }
  // 畫圖對話的按鈕（aprico-sec-draw.ts）：畫一次／每天早上一張／確認／取消。
  const drawCtx = (peek: any, at: number) => ({ db: deps.db, aiKey: deps.aiKey, drawKey: deps.drawKey ?? '', userId, now: at, fetcher: deps.fetcher ?? fetch, peek, push: deps.push });
  if (event.type === 'postback' && String(event.postback?.data ?? '').startsWith(DRAW_PREFIX)) {
    const at = deps.now?.() ?? Date.now();
    const peek = (await deps.db.rpc('pico_take', { p_user: userId, p_commit: false })).data;
    const tap = await drawTap(drawCtx(peek, at), String(event.postback.data).slice(DRAW_PREFIX.length), () => deps.db.rpc('pico_take', { p_user: userId, p_commit: true }));
    await reply(drawCard(tap.say));
    if (tap.after) await tap.after();
    return true;
  }
  // 加值碼（aprico-promo.ts）：直接打碼就加值。放在所有會用 AI 或存記事的功能前面；免費、不算則數。
  const promo = event.type === 'message' && event.message?.type === 'text' ? promoAsk(event.message.text) : null;
  let promoMiss: PromoTurn['miss'];
  if (promo) {
    const turn = await promoRedeem(deps.db, userId, promo, deps.now?.() ?? Date.now());
    if (turn.say) {
      if (turn.say.ok) await deps.db.rpc('pico_user', { p_user: userId });
      return (await reply(card(turn.say.title, turn.say.body, { sun: turn.say.ok, button: { label: '打開會員中心', uri: MEMBER_URL } })), true);
    }
    promoMiss = turn.miss;
  }
  // 「卜卦」 (only by typing it) and its 搖一爻 button: 付費會員, one hexagram a day, not counted, no AI.
  const iching = await secIching(event, userId, deps.db, deps.now?.() ?? Date.now(), (t, b) => card(t, b, { button: { label: '打開會員中心', uri: MEMBER_URL } }));
  if (iching) return (await reply(iching), true);
  // 職場英文（lm-vocab.ts）：「開始英文」「停止英文」「英文難度」、lm_vq= 按鈕，和正在答題時的錄音（要在語音整理之前收走）。
  const noted = lmvNoteOf(event);
  if (noted) return (await reply(await keepOnly(deps, userId, noted)), true);
  const vocabDeps = {
    now: deps.now?.() ?? Date.now(), memberUrl: MEMBER_URL, key: deps.whisperKey, audio: deps.audio, fetcher: deps.fetcher,
    checkin: async (ch: string, uid: string, value: number) => (await lmCall('lm-challenge', { action: 'checkin', challenge_id: ch, member_id: uid, value }, deps.fetcher ?? fetch, 20000)).data,
  };
  const vocab = await lmVocabOA(event, userId, deps.db, vocabDeps);
  if (vocab) {
    if (vocab.length) await reply(vocab);
    return true;
  }
  // 7 天挑戰（日常管理 lm_）: 「發起挑戰」「打卡 3」「我的挑戰」and lm_ch= buttons (lm-challenge-oa.ts).
  const lm = await lmChallengeOA(event, userId, deps.db, { now: deps.now?.() ?? Date.now(), fetcher: deps.fetcher, aiKey: deps.aiKey, limit: limitCard, memberUrl: MEMBER_URL });
  if (lm) {
    // 空的：後面又說了一句修改，由那一句回新的草稿。
    if (lm.length) await reply(lm);
    return true;
  }
  // 「英文練習」「我想練英文」：整句都在講練英文就打開或先問，不默默存成記事（不用 AI）。皮可剛反問、或在畫圖對話裡時不攔。
  const topic = event.type === 'message' && event.message?.type === 'text' ? String(event.message.text ?? '') : '';
  // 「錄短影音」「短影音」「開始錄音」（aprico-sv-word.ts）：一樣直接回打開的卡片，意思不確定先問。
  const shorts = svWord(topic);
  if (promoMiss || shorts || lmvTopic(topic)) {
    const at = vocabDeps.now;
    const { data: me } = await deps.db.from('pico_users').select('pico_until,pico_ask,pico_ask_until').eq('line_user_id', userId).limit(1).maybeSingle();
    const live = (t: any) => Date.parse(t ?? '') > at;
    const busy = (!!me?.pico_ask && live(me.pico_ask_until)) || !!(await draftOf(deps.db, userId, at).catch(() => null));
    // 像加值碼但找不到：先說一聲，不默默存成記事；真的是要記的事就按「幫我記下來」。
    if (promoMiss && !busy) return (await reply({ ...card(promoMiss.title, promoMiss.body), ...lmvQuick([lmvNoteBtn(topic)]) }), true);
    if (shorts && !promoMiss && !busy && (shorts === 'open' || !live(me?.pico_until)))
      return (await reply(svOpenCard(topic, shorts, !!deps.operator && userId === deps.operator)), true);
    const open = busy ? null : await lmVocabTopic(topic, userId, deps.db, vocabDeps, live(me?.pico_until));
    if (open) return (await reply(open), true);
  }
  // 「幫我記到挑戰裡」「這張能放到挑戰嗎」：直接給確認卡，不走聊天、提問或整理（不算則數）。
  let said: any = null;
  if (event.type === 'message' && event.message?.type === 'text') {
    said = await lmSaidCard(deps.db, userId, String(event.message.text ?? ''), { aiKey: deps.aiKey, now: deps.now?.() ?? Date.now(), fetcher: deps.fetcher }).catch(() => null);
    if (said) return (await reply(said), true);
  }
  if (event.type === 'message' && event.message?.type === 'text' && deps.aiKey && said !== false)
    auto = lmAutoCard(deps.db, userId, String(event.message.text ?? ''), { aiKey: deps.aiKey, now: deps.now?.() ?? Date.now(), fetcher: deps.fetcher }).catch(() => null);
  // 未滿 1 分鐘的語音：皮可聽寫成文字，馬上整理成行程或待辦（aprico-sec-voice.ts）。沒額度就不聽寫。
  if (isShortVoice(event)) {
    if (!deps.whisperKey || !deps.audio) return (await reply(card('🎙️ 暫時聽不了語音', '請改用文字傳給我。')), true);
    const peek = (await deps.db.rpc('pico_take', { p_user: userId, p_commit: false })).data;
    if (!peek?.allowed) return (await reply(limitCard(peek ?? { kind: 'busy' })), true);
    const got = await deps.audio(String(event.message.id ?? '')).catch(() => null);
    const heard = got ? await transcribe(got, deps.whisperKey, deps.fetcher ?? fetch) : null;
    if (!heard) return (await reply(card('🎙️ 語音暫時聽不了', '請再傳一次，或改用文字。這一則不會扣次數。')), true);
    await deps.db
      .from('pico_ai_usage')
      .insert([{ line_user_id: userId, purpose: 'voice', model: 'whisper-1', input_tokens: 0, output_tokens: 0, usd: voiceUsd(heard.seconds || Number(event.message.duration) / 1000) }])
      .then(() => {}, () => {});
    if (heard.text) deps.heard?.(userId, heard.text);
    if (!heard.text) return (await reply(card('🎙️ 沒聽出內容', '這段語音聽不出字，請在安靜的地方再錄一次，或改用文字。')), true);
    // 用語音說「錄短影音」：一樣回打開的卡片，不記成待辦。
    if (svWord(heard.text) === 'open')
      return (await reply({ type: 'text', text: `🎙️ 我聽到：「${heard.text}」` }, svOpenCard(heard.text, 'open', !!deps.operator && userId === deps.operator)), true);
    // 用語音說「改備忘 A改成B」：一樣給確認卡，不另外記一則。
    const spokenEdit = noteEditAsk(heard.text);
    if (spokenEdit) return (await reply({ type: 'text', text: `🎙️ 我聽到：「${heard.text}」` }, await noteEditCard(deps.db, userId, spokenEdit, deps.now?.() ?? Date.now())), true);
    // 用語音說「明天早上九點提醒我…」：一樣馬上設提醒。
    if (rm1Like(heard.text)) {
      const commit = async () => (await deps.db.rpc('pico_take', { p_user: userId, p_commit: true })).data;
      const set = await rm1Set({ db: deps.db, aiKey: deps.aiKey, userId, now: deps.now?.() ?? Date.now(), fetcher: deps.fetcher ?? fetch, peek, testing: false, commit }, heard.text);
      const said = `🎙️ 我聽到：「${heard.text}」`;
      if (set) return (await reply('ask' in set ? { type: 'text', text: `${said}\n\n${set.ask}` } : await rm1Card(deps.db, userId, heard.text, set, said)), true);
    }
    const done = await voiceToRecords(deps.db, deps.aiKey, userId, heard.text, deps.now?.() ?? Date.now(), deps.fetcher ?? fetch, deps.brain);
    if (!done) return (await reply(card('秘書暫時沒聽清楚', '請再傳一次。這一則不會扣次數。')), true);
    await deps.db.rpc('pico_take', { p_user: userId, p_commit: true });
    await reply(card(done.title, done.body, { chips: ['行事曆'] }));
    return true;
  }
  // A voice message of a minute or more becomes a short video (aprico-sv.ts).
  if (event.type === 'message' && event.message?.type === 'audio')
    return svFromLine(event, userId, deps.db, {
      aiKey: deps.aiKey,
      whisperKey: deps.whisperKey ?? '',
      push: deps.push,
      memberUrl: MEMBER_URL,
      fetcher: deps.fetcher,
      now: deps.now,
      reply,
      audio: deps.audio,
    });
  if (event.type !== 'message' || !['text', 'image'].includes(event.message?.type)) return false;
  const image = event.message.type === 'image';
  let text: string = image ? '' : String(event.message.text ?? '').trim().slice(0, 500);
  if (!image && !text) return false;
  const now = deps.now?.() ?? Date.now();
  const today = new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);

  // 「皮可」: what can be said here, as buttons (free, works for everyone), and 皮可聊天模式 opens
  // for 5 minutes (aprico-sec-pico.ts). 「皮可 把醒獅團改到 18:00」: the rest is 皮可's first message.
  if (text.startsWith(PICO_WORD)) {
    await deps.db.rpc('pico_user', { p_user: userId });
    await picoOpen(deps.db, userId, now);
    const said = text.slice(PICO_WORD.length).replace(/^[\s,，:：、!！~～]+/, '');
    if (!said) {
      await reply(picoCard(!!deps.operator && userId === deps.operator));
      return true;
    }
    text = said;
  }
  // 「專注」: 專注訓練（知識挖礦）已下架，說一聲就好，不扣額度。
  if (text === FOCUS_WORD) return (await reply(card('🎯 專注訓練', '專注訓練目前暫停開放。')), true);
  // 「小遊戲」: 小遊戲專區 is not on the menu; the word opens it.
  if (text === GAME_WORD) return (await reply(card('🎮 小遊戲專區', '休息一下，點下面的按鈕開始玩。', { button: { label: '打開小遊戲', uri: GAMES_URL } })), true);
  // 「開一頁」「限時頁」: the 限時頁 page of 會員中心 (aprico-pg.ts), free for everyone to open.
  if (PG_WORDS.includes(text)) return (await reply(pgCard()), true);
  // 「每日畫圖」「取消每日畫圖」：看或停每天定時畫圖（免費、不用 AI）。
  if (text === DRAW_SHOW_WORD) return (await reply(card('🎨 每日畫圖', await showPlan(deps.db, userId))), true);
  if (text === DRAW_STOP_WORD) return (await reply(card('🎨 每日畫圖', await stopPlan(deps.db, userId))), true);
  // 「行事曆」 / 「待辦」: like the same words in the friend's own OA — the next 7 days or the
  // open to-dos and memos, with a button to the page.
  if (text === CAL_WORD) {
    const week = new Date(now + 8 * 3600 * 1000 + 7 * 86400000).toISOString().slice(0, 10);
    const { data } = await deps.db
      .from('pico_events')
      .select('kind,day,time,end_time,title,location')
      .eq('line_user_id', userId)
      .in('kind', RM1_DAY_KINDS)
      .eq('archived', false)
      .gte('day', today)
      .lte('day', week)
      .order('day', { ascending: true })
      .order('time', { ascending: true })
      .limit(30);
    await reply(calendarCard(data ?? []));
    return true;
  }
  // 「還是要新增」: 剛剛因為已經有了而沒存的行程，照原樣另外存一筆（免費、不用 AI）。
  if (text === EVD_AGAIN_WORD) {
    await reply({ type: 'text', text: await evdAgain(deps.db, userId, now) });
    return true;
  }
  if (text === TODO_WORD) {
    const { data } = await deps.db
      .from('pico_events')
      .select('kind,title')
      .eq('line_user_id', userId)
      .in('kind', ['todo', 'memo'])
      .eq('archived', false)
      .order('id', { ascending: false })
      .limit(30);
    await reply(todoCard(data ?? []));
    return true;
  }
  // 清單挑幾筆：剛送過收進庫存或改刪行程的卡，回「只收 1、3」「保留 2、5」就換一張只有那幾筆的確認卡（免費、不用 AI）。
  const picking = image ? null : pickAsk(text);
  if (picking) {
    const last = await lastPick(deps.db, userId, now).catch(() => null);
    if (last) {
      const ids = pickIds(last.i, picking);
      if (last.k === 'stash') {
        const rows = await stashRows(deps.db, userId, ids);
        if (rows.length > 1) await savePick(deps.db, userId, { k: 'stash', i: rows.map((r) => r.id) }, now).catch(() => {});
        return (await reply(stashCardOf(rows, 0, now)), true);
      }
      const rows = await editRows(deps.db, userId, ids);
      if (!rows.length) return (await reply({ type: 'text', text: '好，這次一筆都不改，全部照舊。' }), true);
      if (rows.length > 1) await savePick(deps.db, userId, { k: 'edit', i: rows.map((r) => r.id), a: last.a }, now).catch(() => {});
      return (await reply(editCard(last.a, rows, 0, now)), true);
    }
  }
  // 皮可剛反問「要改哪些行程」：這句短回答（「所有的」）接上前一句再處理。
  if (!image && text !== '整理') text = await withAskBack(deps.db, userId, text, now).catch(() => text);
  // 「把待辦收進庫存」「任務待辦都可以庫存起來了」「取消所有待辦」: a card listing them; nothing moves until it is tapped (free, no AI).
  const stash = image ? null : stashKinds(text);
  if (stash) return (await reply(await stashCard(deps.db, userId, stash, now)), true);
  // 「改備忘 扣48改成高198」: a card with old → new; nothing changes until it is tapped (free, no AI).
  const noteEdit = image ? null : noteEditAsk(text);
  if (noteEdit) return (await reply(await noteEditCard(deps.db, userId, noteEdit, now)), true);
  // The operator can try everything as a new friend: 「測試導覽」 shows the greeting and makes the next
  // 15 messages behave like a new friend's on trial, without touching the
  // subscription or the allowance, and without being sent to their own OA. 「結束測試」 stops it.
  const operator = !!deps.operator && userId === deps.operator;
  if (operator && (text === '測試導覽' || text === '結束測試')) {
    await deps.db.rpc('pico_user', { p_user: userId });
    const start = text === '測試導覽';
    await deps.db.from('pico_users').update({ tour_test: start ? TEST_TOTAL : 0 }).eq('line_user_id', userId);
    await reply(
      start
        ? [{ type: 'text', text: `🧪 測試模式：接下來 ${TEST_TOTAL} 則你會被當成試用中的新朋友，下面是新朋友看到的開場。說「結束測試」可以提前結束。` }, ...tgGreeting({ started: true }, now)]
        : [{ type: 'text', text: '測試模式已結束，帳號恢復原本的狀態。' }],
    );
    return true;
  }
  let testing = 0;
  if (operator) {
    const { data: me } = await deps.db.from('pico_users').select('tour_test').eq('line_user_id', userId).limit(1).maybeSingle();
    testing = Math.max(0, Math.min(TEST_TOTAL, Number(me?.tour_test) || 0));
  }
  // The allowance: real, or simulated in test mode (a friend on trial).
  const simulated = (n: number) => ({ allowed: n > 0, kind: 'trial', left: n });
  let commit = async () => {
    if (!testing) return (await deps.db.rpc('pico_take', { p_user: userId, p_commit: true })).data;
    await deps.db.from('pico_users').update({ tour_test: testing - 1 }).eq('line_user_id', userId);
    return simulated(testing - 1);
  };
  const code = image ? '' : refCode(text);
  if (code) {
    const { data } = await deps.db.rpc('pico_refer', { p_user: userId, p_code: code });
    if (data?.ok) {
      await reply(card('🎁 推薦已登記', '謝謝！你的朋友會收到通知。你也可以把自己的會員碼分享出去。', { chips: SUGGESTIONS }));
      // Tell the friend who referred them (one push); the gift orb waits in the member center.
      if (typeof data.referrer === 'string')
        await deps
          .push?.(data.referrer, [
            card(
              '🎁 有朋友用你的會員碼登記推薦',
              data.refs === 1
                ? '你得到一顆禮物光球，到會員中心打開它，試用再加 3 天。'
                : `你已經推薦 ${data.refs} 位朋友。${data.refs >= 5 ? '會員費 8 折。' : data.refs >= 3 ? '會員費 9 折。' : ''}`,
              { button: { label: '打開會員中心', uri: MEMBER_URL }, sun: true },
            ),
          ])
          .catch(() => {});
    } else
      await reply(
        card(
          '推薦沒有登記',
          data?.error === 'already'
            ? '你已經登記過推薦了，每個人只能登記一次。'
            : data?.error === 'self'
              ? '不能輸入自己的會員碼。'
              : '找不到這組會員碼，請再確認一次。',
        ),
      );
    return true;
  }

  // Someone whose own OA is connected: their secretary lives there now.
  const { data: own } = testing || !apricoBuildCenterOpen() // 建置中心關閉：沒有自建 OA
    ? { data: null }
    : await deps.db
    .from('line_oa_kit_runtime_keys')
    .select('project_id')
    .eq('line_subject', userId)
    .is('revoked_at', null)
    .limit(1)
    .maybeSingle();
  // ...unless they switched on 「在 Aprico 使用秘書」 in 我的秘書.
  const { data: mine } = own
    ? await deps.db.from('pico_users').select('settings').eq('line_user_id', userId).limit(1).maybeSingle()
    : { data: null };
  if (own && !secSettings(mine?.settings).here) {
    await reply(
      card(
        '你的秘書在你自己的官方帳號',
        '請到你自己的官方帳號傳訊息，行程和設定都在那裡。想在這裡繼續用秘書，到「我的秘書」打開「在 Aprico 使用秘書」。',
        { button: { label: '打開會員中心', uri: MEMBER_URL } },
      ),
    );
    return true;
  }
  // 「整理」: organise the kept messages now instead of at 整理時間 (not counted).
  if (text === '整理') {
    const { data: list } = await deps.db
      .from('pico_messages')
      .select('id,line_user_id,text,created_at')
      .eq('kind', 'chat')
      .eq('line_user_id', userId)
      .is('digested_at', null)
      .order('created_at', { ascending: true })
      .limit(60);
    // 群組 too: what they bring waits in 訊息通知.
    const fromGroups = await groupsNow(deps.picoFor ? await deps.picoFor(userId) : deps.db, deps.aiKey, userId, now, deps.fetcher ?? fetch).catch(() => 0);
    const more = fromGroups ? `\n\n👥 群組有 ${fromGroups} 筆等你在「訊息通知」同意。` : '';
    const rows = list?.length ? await organizeUser(deps.db, deps.aiKey, userId, list, now, deps.fetcher ?? fetch, deps.brain) : [];
    await reply(
      !rows
        ? card('秘書暫時整理不了', '請稍後再說一次「整理」，訊息都還留著。' + more)
        : !list?.length
          ? card('🗂️ 沒有要整理的訊息', '傳給我的事情都已經整理好了，可以從選單打開「行事曆」或「待辦備忘」查看。' + more)
          : card('🗂️ 整理好了', (rows.length ? digestText(rows) : '這些訊息裡沒有要記下的行程或待辦。') + more, { chips: ['行事曆'] }),
    );
    return true;
  }
  // Check the allowance first, call the AI, and only count the message once it was answered.
  const peek = testing ? simulated(testing) : (await deps.db.rpc('pico_take', { p_user: userId, p_commit: false })).data;
  // Course day: a friend who has no trial follows the class (nothing is counted, no AI is called).
  if (!testing && peek?.kind === 'free' && courseDay(now)) {
    await reply(COURSE_HINT());
    return true;
  }
  // A message is kept for 整理時間; a reminder is set and a question is answered at once.
  // 皮可聊天模式: each message counts 0.2, so 4 in 5 need no allowance.
  const pico = await picoState(deps.db, userId, now);
  if (!(pico.open && !picoCounts(pico.units)) && !peek?.allowed) {
    await reply(limitCard(peek ?? { kind: 'busy' }));
    return true;
  }
  if (pico.open) commit = picoCharge(deps.db, userId, pico.units, now, commit);
  if (image) return pictureTurn(deps, userId, event.message.id, today, reply, commit);
  // 畫圖對話進行中（30 分鐘內）：這則是方式、要畫什麼，或對提示詞的修改。
  if (deps.route && !testing) {
    const draft = await draftOf(deps.db, userId, now).catch(() => null);
    const said = draft ? await drawText(drawCtx(peek, now), draft, text) : null;
    if (said) {
      await commit();
      return (await reply(drawCard(said)), true);
    }
  }
  // 「明天早上9點提醒我回電」「每天晚上10點提醒我記帳」：馬上設好提醒，不等整理時間（aprico-rm1.ts）。
  if (rm1Like(text)) {
    const set = await rm1Set({ db: deps.db, aiKey: deps.aiKey, userId, now, fetcher: deps.fetcher ?? fetch, peek, testing: !!testing, commit }, text);
    if (set && 'ask' in set) return (await reply({ type: 'text', text: set.ask }), true);
    if (set && !('ask' in set)) return (await reply(await rm1Card(deps.db, userId, text, set)), true);
  }
  // 「取消週五的開會」「把明天的看牙醫改到後天」：不用先說「皮可」，也列出那幾筆行程給你確認（按確認才改）。
  // 不是改刪行程（AI 判斷）就照平常處理。
  if (!pico.open && editLike(text)) {
    const turn = await picoTurn(deps, userId, text, `${today}（週${WEEK[new Date(today + 'T00:00:00Z').getUTCDay()]}）`, now);
    if (turn?.type === 'edit') {
      await commit();
      await picoAct(turn, { text, db: deps.db, userId, today, now, reply, open: (name, query, body) => card(`🐣 ${name}`, body, { button: { label: `打開${name}`, uri: `${MEMBER_URL}?${query}` } }) });
      return true;
    }
  }
  // 問皮可自己的用法（「群組要說什麼」）也馬上回答，不等整理時間。
  const howTo = isHowTo(text);
  let kind: 'record' | 'question' = isQuestion(text) || howTo || isAccountAsk(text) ? 'question' : 'record';
  const dayLabel = `${today}（週${WEEK[new Date(today + 'T00:00:00Z').getUTCDay()]}）`;
  // 自由回答（aprico-sec-route.ts）：句尾沒「？」、不是固定指令的私訊，先用便宜模型判斷要做什麼，
  // 再交給原本的功能；提問只帶這題需要的資料。畫圖的句子就算有「嗎」或在皮可聊天模式也先判斷。
  // 判斷失敗就照舊存起來等整理。
  let route: Route | null = null;
  let chatNow = false;
  const drawy = DRAW_HINT.test(text);
  if (deps.route && DRAW_WORDS.includes(text)) route = { kind: 'draw', command: 'none', needs: [], wish: '', time: '' };
  else if (deps.route && deps.aiKey && ((!pico.open && kind === 'record') || drawy)) {
    const routed = await routeTurn(deps.aiKey, text, dayLabel, deps.fetcher ?? fetch);
    await logUsage(deps.db, userId, 'route', routed.r).catch(() => {});
    route = routed.route;
    // 聊天模式中只接手畫圖，其他照皮可聊天處理；已經判斷是提問的也只接手畫圖。
    if (route && (pico.open || kind === 'question') && !route.kind.startsWith('draw')) route = null;
  }
  if (route) {
    const open = (name: string, query: string, body: string) => card(`🐣 ${name}`, body, { button: { label: `打開${name}`, uri: `${MEMBER_URL}?${query}` } });
    // 直接回卡片，不當成又說了一次「錄短影音」：在畫圖對話裡那句不會被攔下，會一直重來。
    if (route.kind === 'command' && route.command === 'shorts') return (await reply(svOpenCard(text, 'open', operator)), true);
    if (route.kind === 'command') {
      const word = COMMAND_WORDS[route.command] ?? (await picoAct({ type: 'command', command: route.command }, { db: deps.db, userId, today, now, reply, open }));
      return word ? secretaryGateway({ ...event, message: { ...event.message, text: word } }, deps) : true;
    }
    if (route.kind === 'edit') {
      const turn = await picoTurn(deps, userId, text, dayLabel, now);
      if (turn?.type === 'edit') {
        await commit();
        await picoAct(turn, { text, db: deps.db, userId, today, now, reply, open });
        return true;
      }
      route = null; // 不是改刪行程：照舊存起來
    } else if (route.kind === 'draw' || route.kind === 'draw_daily') {
      // 先問畫一次還是每天早上一張，再問要畫什麼，整理成提示詞確認後才畫（aprico-sec-draw.ts）。
      if (testing) return (await reply(card('🎨 畫圖', drawRefusal('member'))), true);
      return (await reply(drawCard(await drawStart(drawCtx(peek, now), route.kind === 'draw_daily', route.wish, route.time))), true);
    } else if (route.kind === 'draw_stop') {
      return (await reply(card('🎨 每日畫圖', await stopPlan(deps.db, userId))), true);
    } else if (route.kind === 'question') kind = 'question';
    else if (route.kind === 'chat') chatNow = true;
  }
  // 皮可大腦：有 AI 回覆的訊息（皮可聊天、提問）回覆前先查。
  let rec: Recall | null = null;
  if (pico.open || chatNow) {
    if (deps.brain) rec = await recall(deps.db, deps.brain, userId, text);
    const bctx: { on: boolean; rec: Recall | null; r?: any; out?: any } = { on: !!deps.brain, rec };
    const turn = await picoTurn(deps, userId, text, `${today}（週${WEEK[new Date(today + 'T00:00:00Z').getUTCDay()]}）`, now, bctx);
    if (turn?.type !== 'chat') await brainAfter(deps.db, deps.brain, userId, 'chat', bctx.r, null, null, [], now);
    if (!turn) {
      await reply(card('皮可暫時沒聽清楚', '請再傳一次。這一則不會扣次數。'));
      return true;
    }
    if (turn.type === 'share') {
      // Nothing is sent yet: the member confirms who and what on a card (applyShare below).
      const card = await askShare(deps.picoFor ? await deps.picoFor(userId) : deps.db, userId, turn.share, now);
      await commit();
      await reply(card);
      return true;
    }
    if (turn.type === 'edit' || turn.type === 'command') {
      await commit();
      const word = await picoAct(turn, { text, db: deps.db, userId, today, now, reply, open: (name, query, body) => card(`🐣 ${name}`, body, { button: { label: `打開${name}`, uri: `${MEMBER_URL}?${query}` } }) });
      return word ? secretaryGateway({ ...event, message: { ...event.message, text: word } }, deps) : true;
    }
    if (turn.type === 'chat') {
      await keepMemories(deps.db, userId, turn.memories, turn.known, now).catch(() => {});
      await commit();
      await reply({ type: 'text', text: turn.reply });
      await brainAfter(deps.db, deps.brain, userId, 'chat', bctx.r, bctx.out, rec, [{ kind: 'memory', titles: turn.memories.map((m) => m.fact) }], now);
      return true;
    }
    kind = turn.type;
  }
  if (kind === 'record') {
    const { data: me } = await deps.db.from('pico_users').select('settings').eq('line_user_id', userId).limit(1).maybeSingle();
    const { error } = await deps.db.from('pico_messages').insert([{ line_user_id: userId, text }]);
    if (error) {
      await reply(card('秘書暫時沒聽清楚', '請再傳一次。這一則不會扣次數。'));
      return true;
    }
    const kept = await commit();
    // 分不出要記還是要回答：記下來，另外給「直接回答」（按了就當成提問）。
    const askChip = route?.kind === 'unclear' ? [{ label: '直接回答', text: `請問：${text}`.slice(0, 290) }] : [];
    const kc: any = card('📝 收到', keptText(secSettings(me?.settings), kept ?? {}), { chips: ['行事曆'] });
    if (askChip.length) kc.quickReply = { items: [...askChip.map((c) => ({ type: 'action', action: { type: 'message', label: c.label, text: c.text } })), ...kc.quickReply.items] };
    await reply(kc);
    if (deps.brain) await embedPending(deps.db, deps.brain, userId, 3).catch(() => {});
    return true;
  }
  // What this user saved before: the AI answers questions from it and from nothing else.
  // 分類過的提問只帶需要的資料（route.needs）；沒分類的（有「？」的）照舊全帶。
  const needs = (n: string) => !route || route.needs.includes(n as any);
  const records = needs('records') ? await recordsOf(deps.db, userId, today) : [];
  const guideOn = howTo || !!route?.needs.includes('guide');
  const asking = kind === 'question';
  // 費用分兩次回答：這個人第一次問費用時不講價格（pico-guide.ts）。
  const { data: priced } = isPriceAsk(text)
    ? await deps.db.from('pico_users').select('price_asked_at').eq('line_user_id', userId).limit(1).maybeSingle()
    : { data: { price_asked_at: 'n/a' } };
  const firstPrice = !priced?.price_asked_at;
  // 問自己的方案、到期日、剩多少：只查本人的（同會員中心的來源），寫成固定的中文給 AI。
  const account = isAccountAsk(text) || route?.needs.includes('account') ? await accountOf(deps.db, userId, peek, now, !!testing).catch(() => '') : '';
  if (deps.brain && asking && !rec && needs('brain')) rec = await recall(deps.db, deps.brain, userId, text);
  const ask = brainAsk(
    {
      // 皮可的基本資料（價格、試用、提醒）一律帶，答案才不會前後不一；完整使用說明只在問用法時帶（pico-guide.ts）。
      instructions: TOUR_INSTRUCTIONS + FACTS_INSTRUCTIONS + (account ? ACCOUNT_INSTRUCTIONS : '') + (guideOn ? GUIDE_INSTRUCTIONS : '') + (firstPrice ? PRICE_FIRST_INSTRUCTIONS : ''),
      input: {
        today: `${today}（週${WEEK[new Date(today + 'T00:00:00Z').getUTCDay()]}）`,
        message: text,
        records,
        facts: firstPrice ? noPrice(PICO_FACTS) : PICO_FACTS,
        ...(account ? { account } : {}),
        ...(guideOn ? { guide: firstPrice ? noPrice(PICO_GUIDE) : PICO_GUIDE } : {}),
      },
      schema: TOUR_SCHEMA,
    },
    !!deps.brain,
    asking ? rec : null,
    asking && rec ? [] : await knownFor(deps.db, deps.brain, userId),
  );
  const r: any = await claudeText(deps.aiKey, ask, deps.brain ? 1000 : 600, deps.fetcher ?? fetch).catch(() => null);
  let out: any = null;
  try {
    out = r?.text ? JSON.parse(r.text) : null;
  } catch {
    out = null;
  }
  if (!out) {
    await reply(card('秘書暫時沒聽清楚', '請再傳一次。這一則不會扣免費次數。'));
    return true;
  }
  await commit();
  const turn = cleanTurn(out);
  if (firstPrice) {
    if (hasPrice(turn.reply)) turn.reply = PRICE_FIRST_REPLY; // 保險：第一次絕不出現金額
    await deps.db.from('pico_users').update({ price_asked_at: new Date(now).toISOString() }).eq('line_user_id', userId);
  }
  // 已經有的行程不再存一次（aprico-evd.ts），舊的缺地點就補上。
  const { keep: rows, dup } = await evdCheck(deps.db, userId, rowsOf(turn, userId, today));
  if (rows.length) await deps.db.from('pico_events').insert(rows);
  await evdFill(deps.db, userId, dup);
  await evdRemember(deps.db, userId, dup, now);
  const result = resultText(turn);
  if (dup.length) {
    const kept = rows.filter((r: any) => r.kind === 'event');
    if (turn.kind === 'event' && !kept.length) result.title = '🔁 這個行程已經有了';
    if (turn.kind === 'event') result.body = kept.map(eventLine).join('\n');
    result.body = [result.body, evdNote(dup)].filter(Boolean).join('\n\n');
  }
  await reply(card(result.title, result.body, { chips: turn.kind === 'event' ? ['行事曆'] : SUGGESTIONS, sun: turn.kind !== 'note' }));
  await brainAfter(deps.db, deps.brain, userId, asking ? 'question' : 'record', r, out, asking ? rec : null, [{ kind: 'event', titles: rows.map((x: any) => x.title) }], now);
  return true;
}

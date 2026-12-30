// 皮可對話紀錄（程式代號 pcl_，純函式＋小包裝，可在 Node 測試）。
// 目的：每天檢查皮可答錯、答不知道、前後矛盾、用戶抱怨、封鎖。
// 規則（Poting 12/22–12/25 確認）：
// - 後台（管理員發送中心）一個總開關，預設關；開著才記，關掉就停記，已記的照樣 3 天後自動刪。
// - 只記 1 對 1 私訊（用戶 U 開頭）；群組、多人聊天不記（群組其他人沒同意過）。
// - 存在 pico.pico_chat_log（系統表，用戶讀不到），3 天後由 pg_cron 刪除。
// - 身體數值、復盤答案、飲食狀況的話不記內容，只記有這件事（本人同意卡寫明只有本人看得到）。
// 這裡記下的文字只給每日檢查讀，不會再拿去當 AI 的指令。

import { promoAsk } from './aprico-promo-model.ts';

export const PCL_TEXT_MAX = 1000;
const USER = /^U[0-9a-f]{32}$/;

/** 皮可回了「做不到」類的話：每日檢查優先看。 */
const PCL_FAIL = /暫時(聽不了|整理不了|無法|不能|沒辦法)|沒聽清楚|沒聽出|請稍後再|請再傳一次|出了點問題|發生錯誤/;
/** 皮可答不出來。 */
const PCL_UNSURE = /不知道|不清楚|無法回答|沒辦法回答|我不確定|查不到|找不到相關/;
/** 用戶不滿或說皮可錯了。 */
const PCL_COMPLAIN = /不對|錯了|搞錯|亂講|亂回|沒用|爛|怎麼又|又來|聽不懂|答非所問|為什麼不|不是這樣|根本/;

export type PclRow = { line_user_id: string; dir: 'in' | 'out' | 'event'; kind: string; text: string; flag: string | null };

const cut = (s: unknown) => String(s ?? '').replace(/\s+$/g, '').slice(0, PCL_TEXT_MAX);

/** 挑戰的健康數值和復盤答案：進來的整句不記。 */
const PCL_PRIVATE = /^(?:體重|體脂|體脂肪|體脂率|內臟脂肪)\s*[:：]?\s*\d|^(?:身高)?\s*\d{2,3}(?:\.\d+)?\s*(?:公分|cm)?[\s,，、/]+(?:體重)?\s*\d{2,3}(?:\.\d+)?\s*(?:公斤|kg)?$|^(?:人脈復盤|各圈人數|能量|明天計畫|花得值得|可以不花|這週學會)\s*[:：+＋\-－−\d]|催吐|摳喉|暴食|天(?:都|完全)?(?:沒|不)(?:有)?吃|怕(?:變|會|吃|復)?胖/i;
/** 出去的：身體數值的數字遮掉。 */
const pclHide = (s: string) => s.replace(/(我聽到的是「)[^」]*」/g, '$1＊」').replace(/((?:體重|體脂|內臟脂肪)[^\d\n。]{0,8}|上一輪(?:平均)?\s*)\d+(?:\.\d+)?/g, '$1＊').replace(/(這一輪平均\s*)\d+(?:\.\d+)?/g, '$1＊');

export function pclFlag(dir: PclRow['dir'], text: string, kind = ''): string | null {
  if (dir === 'event') return kind === 'unfollow' ? 'unfollow' : null;
  if (dir === 'out') return PCL_FAIL.test(text) ? 'fail' : PCL_UNSURE.test(text) ? 'unsure' : null;
  return PCL_COMPLAIN.test(text) ? 'complain' : null;
}

/** 用戶傳來的一個 LINE 事件 → 一筆紀錄；群組、多人、看不懂的事件回 null。 */
export function pclInbound(e: any): PclRow | null {
  const id = e?.source?.userId;
  if (e?.source?.type !== 'user' || !USER.test(id ?? '')) return null;
  let kind = '', text = '', dir: PclRow['dir'] = 'in';
  if (e.type === 'follow' || e.type === 'unfollow') (dir = 'event'), (kind = e.type), (text = e.type === 'follow' ? '[加好友]' : '[封鎖]');
  else if (e.type === 'postback') (kind = 'postback'), (text = `[按鈕] ${String(e.postback?.data ?? '').split(/[=&:]/)[0].slice(0, 40)}`);
  else if (e.type === 'message') {
    const m = e.message ?? {};
    kind = String(m.type ?? 'message');
    text = m.type === 'text' ? (PCL_PRIVATE.test(String(m.text ?? '').trim()) ? '[挑戰的個人紀錄]' : promoAsk(m.text)?.code ? '[像加值碼的文字]' : cut(m.text)) : m.type === 'audio' ? `[語音 ${Math.round(Number(m.duration ?? 0) / 1000)} 秒]` : `[${kind}]`;
  } else return null;
  return { line_user_id: id, dir, kind, text, flag: pclFlag(dir, text, kind) };
}

/** 一則 LINE 訊息物件的可讀文字（文字、卡片的 altText、圖片…）。 */
export function pclMessageText(m: any): string {
  if (!m || typeof m !== 'object') return '';
  if (m.type === 'text') return cut(m.text);
  if (m.type === 'flex' || m.type === 'template') return cut(`[卡片] ${m.altText ?? ''}`);
  return `[${String(m.type ?? '訊息')}]`;
}

/** 皮可送出的一批訊息 → 一筆紀錄（多則合併，用空行分開）；不是私訊就回 null。 */
export function pclOutbound(to: string, messages: any[]): PclRow | null {
  if (!USER.test(to ?? '') || !Array.isArray(messages) || !messages.length) return null;
  const text = cut(pclHide(messages.map(pclMessageText).filter(Boolean).join('\n\n')));
  const kind = messages.map((m) => String(m?.type ?? '')).join(',').slice(0, 40);
  return { line_user_id: to, dir: 'out', kind, text, flag: pclFlag('out', text) };
}

/** 語音聽寫出來的字（用戶說的話）。 */
export function pclHeard(userId: string, text: string): PclRow | null {
  if (!USER.test(userId ?? '')) return null;
  const t = PCL_PRIVATE.test(text.trim()) ? '🎙️ [挑戰的個人紀錄]' : cut(`🎙️ ${text}`);
  return { line_user_id: userId, dir: 'in', kind: 'voice_text', text: t, flag: pclFlag('in', t) };
}

/** 開關：一次 webhook 讀一次；讀不到就當關著（寧可不記）。 */
export async function pclEnabled(db: any): Promise<boolean> {
  if (!db) return false;
  try {
    const { data, error } = await db.from('pico_chatlog_control').select('enabled').eq('id', true).maybeSingle();
    return !error && data?.enabled === true;
  } catch {
    return false;
  }
}

/** 寫一筆；失敗不影響回覆用戶。 */
export function pclWriter(db: any, enabled: boolean | Promise<boolean>) {
  return async (row: PclRow | null) => {
    if (!db || !row || !(await enabled)) return;
    try {
      await db.from('pico_chat_log').insert([row]);
    } catch {
      /* 紀錄失敗不擋回覆 */
    }
  };
}

/** 後台（管理員發送中心）讀、改開關：只限已綁定的擁有者（呼叫端先驗）。 */
export async function pclAdminAction(b: any, db: any, authorized: boolean, subject: string) {
  if (!authorized) return { status: 403, body: { error: '此功能僅供已綁定的主要擁有者使用' } };
  if (b.action === 'chatlog_status') {
    const { data, error } = await db.from('pico_chatlog_control').select('enabled,updated_at').eq('id', true).maybeSingle();
    if (error) return { status: 503, body: { error: '無法讀取開關' } };
    const since = new Date(Date.now() - 3 * 86400000).toISOString();
    const { count } = await db.from('pico_chat_log').select('id', { count: 'exact', head: true }).gte('at', since);
    return { status: 200, body: { enabled: data?.enabled === true, updatedAt: data?.updated_at ?? null, kept: count ?? 0 } };
  }
  if (b.action === 'chatlog_set') {
    if (typeof b.enabled !== 'boolean') return { status: 400, body: { error: '開關值不正確' } };
    const { error } = await db
      .from('pico_chatlog_control')
      .upsert([{ id: true, enabled: b.enabled, updated_at: new Date().toISOString(), updated_by: subject }]);
    if (error) return { status: 503, body: { error: '無法更新開關' } };
    return { status: 200, body: { enabled: b.enabled } };
  }
  return { status: 400, body: { error: 'unknown action' } };
}

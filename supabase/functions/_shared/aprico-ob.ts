// 推播佇列（ob_）：排隊與送出。規則見 aprico-ob-model.ts。佇列在 public.ob_queue（只有 service_role 能讀寫）。
// 送出只在 sec-tick（每 :00 :30），每人只在自己的早上或晚上時間送，所以每天最多兩次。
import { OB_KEEP_DAYS, obPack, obProposalId, type ObRow } from './aprico-ob-model.ts';

export type ObPush = (to: string, messages: any[]) => Promise<unknown>;
/** 沒有進佇列的那一筆。 */
const OB_NOW = -1;
const UID = /^U[0-9a-f]{32}$/;

/** 和 LINE push 一樣的寫法，但只是排進佇列：(to, messages) → 等早上或晚上時間再送。 */
export const obQueue = (db: any, ob_kind: string): ObPush => async (to, messages) => {
  if (!UID.test(to) || !messages?.length) return false;
  const { error } = await db.from('ob_queue').insert([{ to_user: to, kind: ob_kind.slice(0, 30), messages: messages.slice(0, 5) }]);
  if (error) throw Error('ob_queue_insert_failed');
  return true;
};

/** 還沒送出的人（排在佇列裡的）。 */
export async function obWaiting(db: any) {
  const { data } = await db.from('ob_queue').select('to_user').is('sent_at', null).limit(5000);
  return [...new Set<string>((data ?? []).map((r: any) => r.to_user))];
}

/**
 * 這個人現在的這一則：早安／明天行程（lead）＋佇列裡的訊息，合成一次推播。提議已經回覆或過期的卡片不送。
 * cards：只有這一次要給的卡片（挑戰的晚上復盤），排在佇列前面，不進佇列。回傳推了幾次（0 或 1）。
 */
export async function obFlush(db: any, push: ObPush, to: string, lead: string, now = Date.now(), cards: any[] = []) {
  const { data } = await db.from('ob_queue').select('id,messages,created_at').eq('to_user', to).is('sent_at', null).order('id', { ascending: true }).limit(50);
  let rows: ObRow[] = (data ?? []).filter((r: any) => typeof r.id === 'number');
  const at = new Date(now).toISOString();
  // 提議卡：使用者已經回覆或已過期就不再送。
  const props = rows.map((r) => obProposalId(r.messages)).filter((x): x is number => x !== null);
  if (props.length) {
    const { data: open } = await db.from('pico_proposals').select('id').in('id', props).eq('status', 'pending');
    const live = new Set((open ?? []).map((p: any) => p.id));
    const stale = rows.filter((r) => { const p = obProposalId(r.messages); return p !== null && !live.has(p); }).map((r) => r.id);
    if (stale.length) {
      await db.from('ob_queue').update({ sent_at: at, dropped: true }).in('id', stale);
      rows = rows.filter((r) => !stale.includes(r.id));
    }
  }
  const { messages, used: all } = obPack(lead, cards.length ? [{ id: OB_NOW, messages: cards }, ...rows] : rows);
  const used = all.filter((id) => id !== OB_NOW);
  if (!messages.length) return 0;
  await push(to, messages).catch(() => {});
  if (used.length) await db.from('ob_queue').update({ sent_at: at }).in('id', used);
  return 1;
}

/** 每天一次：送出超過 30 天的刪掉；8 天還沒送出的作廢。 */
export async function obCleanup(db: any, now = Date.now()) {
  await db.from('ob_queue').delete().lte('created_at', new Date(now - 30 * 86400000).toISOString());
  await db.from('ob_queue').update({ sent_at: new Date(now).toISOString(), dropped: true }).is('sent_at', null).lte('created_at', new Date(now - OB_KEEP_DAYS * 86400000).toISOString());
}

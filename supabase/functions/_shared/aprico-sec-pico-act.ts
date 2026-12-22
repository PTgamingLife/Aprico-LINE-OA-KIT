// What 皮可 does with 改・刪行程 and with a command said in plain words (aprico-sec-pico.ts).
import { editCard, type EditAsk, editShownIds, editTargets } from './aprico-sec-edit.ts';
import { savePick } from './aprico-sec-pick.ts';

/** Pages 皮可 opens when asked in plain words: [name, member.html query]. */
export const PICO_PAGES: Record<string, [string, string]> = {
  member: ['會員中心', 'tab=member'],
  inbox: ['訊息通知', 'tab=inbox'],
  memory: ['皮可記得的事', 'tab=secretary&view=memory'],
};
/** Commands answered as if the word itself was sent. */
const WORDS: Record<string, string> = { calendar: '行事曆', todo: '待辦', organize: '整理' };

type Ctx = {
  db: any;
  userId: string;
  today: string;
  now: number;
  reply: (...m: any[]) => Promise<unknown>;
  /** A card with a button to a page of the member center. */
  open: (name: string, query: string, body: string) => any;
  /** What the friend said (to remember it when 皮可 has to ask back, and to see 「所有行程」). */
  text?: string;
};

/** 皮可反問「要改哪些行程」後，下一句短回答（「所有的」）接上前一句，10 分鐘內有效。 */
export const ASK_KEEP_MINUTES = 10;
export const ASK_BACK = '要改哪些行程、改成什麼呢？例如「把所有醒獅團改到 18:00～20:00」「取消週三的會議」。';
/** 「取消所有行程」「刪除全部的行程」：今天起的行程全部列出來確認。 */
export const allEventsCancel = (text: string) =>
  /(所有|全部|全都)/.test(text) && /行程|會議|活動|約/.test(text) && /(取消|刪除|刪掉|清掉|清空|清除|移除)/.test(text);
/** 記下反問前的那句話。 */
export async function askBack(db: any, userId: string, text: string, now: number) {
  await db
    .from('pico_users')
    .update({ pico_ask: text.slice(0, 200), pico_ask_until: new Date(now + ASK_KEEP_MINUTES * 60000).toISOString() })
    .eq('line_user_id', userId);
}
/** 剛反問過：把前一句和這句短回答接起來（只用一次）；不是就照原樣。 */
export async function withAskBack(db: any, userId: string, text: string, now: number) {
  if (text.length > 12) return text;
  const { data } = await db.from('pico_users').select('pico_ask,pico_ask_until').eq('line_user_id', userId).limit(1).maybeSingle();
  const before = String(data?.pico_ask ?? '').slice(0, 200);
  if (!before || !(Date.parse(data.pico_ask_until ?? '') > now)) return text;
  await db.from('pico_users').update({ pico_ask: null, pico_ask_until: null }).eq('line_user_id', userId);
  return `${before}（${text}）`;
}

/** Replies here, or returns the command word to handle as if it was sent. */
export async function picoAct(turn: { type: 'edit'; edit: EditAsk | null } | { type: 'command'; command: string }, c: Ctx): Promise<string> {
  if (turn.type === 'command') {
    if (WORDS[turn.command]) return WORDS[turn.command];
    const [name, query] = PICO_PAGES[turn.command] ?? PICO_PAGES.member;
    await c.reply(c.open(name, query, `點下面的按鈕打開「${name}」。`));
    return '';
  }
  if (!turn.edit && c.text && allEventsCancel(c.text)) {
    // 「取消所有行程」：今天起一年內的行程列出來，按「確認刪除」才刪。
    const to = new Date(Date.parse(c.today + 'T00:00:00Z') + 365 * 86400000).toISOString().slice(0, 10);
    const ask: EditAsk = { op: 'delete', match: '', from: c.today, to, day: '', time: '', end: '', title: '' };
    const { rows, more } = await editTargets(c.db, c.userId, ask, c.today);
    if (rows.length > 1) await savePick(c.db, c.userId, { k: 'edit', i: editShownIds(ask, rows, c.now), a: ask }, c.now).catch(() => {});
    await c.reply(editCard(ask, rows, more, c.now));
    return '';
  }
  if (!turn.edit) {
    if (c.text) await askBack(c.db, c.userId, c.text, c.now).catch(() => {});
    await c.reply({ type: 'text', text: ASK_BACK });
    return '';
  }
  const { rows, more } = await editTargets(c.db, c.userId, turn.edit, c.today);
  if (rows.length > 1) await savePick(c.db, c.userId, { k: 'edit', i: editShownIds(turn.edit, rows, c.now), a: turn.edit }, c.now).catch(() => {});
  await c.reply(editCard(turn.edit, rows, more, c.now));
  return '';
}

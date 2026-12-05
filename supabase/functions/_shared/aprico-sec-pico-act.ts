// What 皮可 does with 改・刪行程 and with a command said in plain words (aprico-sec-pico.ts).
import { editCard, type EditAsk, editTargets } from './aprico-sec-edit.ts';

/** Pages 皮可 opens when asked in plain words: [name, member.html query]. */
export const PICO_PAGES: Record<string, [string, string]> = {
  member: ['會員中心', 'tab=member'],
  inbox: ['訊息通知', 'tab=inbox'],
  memory: ['皮可記得的事', 'tab=secretary&view=memory'],
  focus: ['專注訓練', 'tab=focus'],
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
};

/** Replies here, or returns the command word to handle as if it was sent. */
export async function picoAct(turn: { type: 'edit'; edit: EditAsk | null } | { type: 'command'; command: string }, c: Ctx): Promise<string> {
  if (turn.type === 'command') {
    if (WORDS[turn.command]) return WORDS[turn.command];
    const [name, query] = PICO_PAGES[turn.command] ?? PICO_PAGES.member;
    await c.reply(c.open(name, query, `點下面的按鈕打開「${name}」。`));
    return '';
  }
  if (!turn.edit) {
    await c.reply({ type: 'text', text: '要改哪些行程、改成什麼呢？例如「把所有醒獅團改到 18:00～20:00」「取消週三的會議」。' });
    return '';
  }
  const { rows, more } = await editTargets(c.db, c.userId, turn.edit, c.today);
  await c.reply(editCard(turn.edit, rows, more, c.now));
  return '';
}

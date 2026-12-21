// 秘書讀圖（從 aprico-secretary.ts 移出）：教學結束後，朋友傳的圖一張算一則。行事曆／課表截圖：讀到的行程與待辦
// 直接存進行事曆和待辦備忘；一般照片：皮可聊這張照片。之後 10 分鐘內的追問走皮可聊天，帶著照片的文字描述
// （pico_photo，不存圖片）。有皮可大腦時順便抽實體。
import { evdCheck, evdFill, evdNote, evdRemember } from './aprico-evd.ts';
import { brainAfter, knownFor } from './aprico-sec-brain.ts';
import { readPicture } from './aprico-sec-image.ts';
import { digestText } from './aprico-sec-model.ts';
import { card, type Deps } from './aprico-secretary.ts';

/** 傳圖後多久內的追問會帶著這張照片的描述（也開著皮可聊天）。 */
export const PICO_PHOTO_MINUTES = 10;

/** A picture: read at once after the tour (one message); during the tour, text first. */
export async function pictureTurn(
  deps: Deps,
  userId: string,
  messageId: string,
  inTour: boolean,
  today: string,
  reply: (...m: any[]) => Promise<unknown>,
  commit: () => Promise<any>,
) {
  if (inTour) {
    await reply(card('📷 圖片等一下再傳', '教學中先用文字試試。五步教學完成後，傳行事曆或課表的截圖，我會幫你讀進行事曆。這張不扣次數。'));
    return true;
  }
  if (!deps.content || !deps.push || !/^\d{1,30}$/.test(String(messageId ?? ''))) {
    await reply(card('秘書看不到這張圖', '請再傳一次，或改用文字。這張不扣次數。'));
    return true;
  }
  // Reading a whole month can take a while: answer now, send the result when it is ready.
  await reply({ type: 'text', text: '📷 收到圖片，皮可看一下…（行事曆、課表大約 30 秒～1 分鐘）' });
  const picture = await deps.content(messageId).catch(() => null);
  const read = picture ? await readPicture(deps.aiKey, picture, userId, today, deps.fetcher ?? fetch, !!deps.brain, await knownFor(deps.db, deps.brain, userId)) : null;
  if (!read) {
    await deps.push(userId, [card('這張圖沒讀出來', '請確認是 JPG 或 PNG、字夠清楚，再傳一次。這張不扣次數。')]).catch(() => {});
    return true;
  }
  // 已經有的行程不再存一次（aprico-evd.ts）。
  const evd = await evdCheck(deps.db, userId, read.rows);
  read.rows = evd.keep;
  if (read.rows.length) {
    const { error } = await deps.db.from('pico_events').insert(read.rows);
    if (error) {
      await deps.push(userId, [card('秘書暫時存不了', '請稍後再傳一次。這張不扣次數。')]).catch(() => {});
      return true;
    }
  }
  await evdFill(deps.db, userId, evd.dup);
  await evdRemember(deps.db, userId, evd.dup, deps.now?.() ?? Date.now());
  const again = evd.dup.length ? `\n\n${evdNote(evd.dup)}` : '';
  const take = await commit();
  const left = take?.kind === 'free' && Number.isInteger(take.left) ? `\n\n這週的免費額度還剩 ${take.left}%。` : '';
  const now = deps.now?.() ?? Date.now();
  // 追問：10 分鐘內帶著照片描述，並開著皮可聊天（這張圖已算一則，接下來照皮可聊天計次）。
  if (read.about) {
    const until = new Date(now + PICO_PHOTO_MINUTES * 60000).toISOString();
    await deps.db.from('pico_users').update({ pico_photo: read.about, pico_photo_until: until, pico_until: until, pico_units: 1 }).eq('line_user_id', userId);
  }
  const msg = read.rows.length
    ? card(
        `📷 ${read.summary || '讀好了'}`,
        `${read.reply ? `${read.reply}\n\n` : ''}已存進行事曆和待辦備忘：\n${digestText(read.rows.slice(0, 30))}${read.rows.length > 30 ? `\n…共 ${read.rows.length} 筆` : ''}${again}${left}`,
        { chips: ['行事曆'], sun: true },
      )
    : again
      ? card(`📷 ${read.summary || '看過了'}`, `${read.reply ? `${read.reply}\n\n` : ''}${again.trim()}${left}`, { chips: ['行事曆'], sun: true })
      : read.reply
        ? { type: 'text', text: `🐣 ${read.reply}${read.about ? `\n\n（${PICO_PHOTO_MINUTES} 分鐘內可以接著問這張照片）` : ''}${left}` }
        : card('📷 看過了', `這張圖裡沒有讀到行程或待辦。${left}`, { chips: ['行事曆'], sun: true });
  await deps.push(userId, [msg]).catch(() => {});
  await brainAfter(deps.db, deps.brain, userId, 'image', read.r, read.out, null, [{ kind: 'event', titles: read.rows.map((x: any) => x.title) }], deps.now?.() ?? Date.now());
  return true;
}

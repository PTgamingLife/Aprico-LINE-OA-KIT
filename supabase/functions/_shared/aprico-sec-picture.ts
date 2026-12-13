// 秘書讀圖（從 aprico-secretary.ts 移出）：教學結束後，朋友傳的行事曆／課表截圖一張算一則，
// 讀到的行程與待辦直接存進行事曆和待辦備忘；有皮可大腦時順便抽實體。
import { brainAfter, knownFor } from './aprico-sec-brain.ts';
import { readPicture } from './aprico-sec-image.ts';
import { digestText } from './aprico-sec-model.ts';
import { card, type Deps } from './aprico-secretary.ts';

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
  await reply({ type: 'text', text: '📷 收到圖片，正在讀，大約 30 秒～1 分鐘…' });
  const picture = await deps.content(messageId).catch(() => null);
  const read = picture ? await readPicture(deps.aiKey, picture, userId, today, deps.fetcher ?? fetch, !!deps.brain, await knownFor(deps.db, deps.brain, userId)) : null;
  if (!read) {
    await deps.push(userId, [card('這張圖沒讀出來', '請確認是 JPG 或 PNG、字夠清楚，再傳一次。這張不扣次數。')]).catch(() => {});
    return true;
  }
  if (read.rows.length) {
    const { error } = await deps.db.from('pico_events').insert(read.rows);
    if (error) {
      await deps.push(userId, [card('秘書暫時存不了', '請稍後再傳一次。這張不扣次數。')]).catch(() => {});
      return true;
    }
  }
  const take = await commit();
  const left = take?.kind === 'free' && Number.isInteger(take.left) ? `\n\n免費還剩 ${take.left} 則。` : '';
  await deps
    .push(userId, [
      card(
        `📷 ${read.summary || '讀好了'}`,
        (read.rows.length ? `已存進行事曆和待辦備忘：\n${digestText(read.rows.slice(0, 30))}${read.rows.length > 30 ? `\n…共 ${read.rows.length} 筆` : ''}` : '這張圖裡沒有讀到行程或待辦。') + left,
        { chips: ['行事曆'], sun: true },
      ),
    ])
    .catch(() => {});
  await brainAfter(deps.db, deps.brain, userId, 'image', read.r, read.out, null, [{ kind: 'event', titles: read.rows.map((x: any) => x.title) }], deps.now?.() ?? Date.now());
  return true;
}

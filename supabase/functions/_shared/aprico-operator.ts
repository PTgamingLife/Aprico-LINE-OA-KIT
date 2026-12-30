// Commands only the operator (the Aprico account's own administrator) can use on the official
// account. Anyone else typing the same words is passed on as an ordinary message.
//   通知更新            tell every member with a secretary that a new version is out
//   加值碼 / 加值碼 XXXX  make a 加值碼 that works for 15 minutes, for at most 50 accounts
import { updateNoticeGateway } from './aprico-update-notice.ts';

export const PROMO_WORD = '加值碼';
export const PROMO = { minutes: 15, max: 50, months: 1 };
// No 0/O, 1/I/L: the code is read aloud and typed on a phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function randomCode(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(6))) {
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** The code the operator asked for: their own word, or a random one. Null when it cannot be used. */
export function wantedCode(text: string, make = randomCode) {
  const rest = text.trim().slice(PROMO_WORD.length).trim();
  if (!rest) return make();
  return /^[\p{L}\p{N}_-]{4,40}$/u.test(rest) ? rest : null;
}

type Deps = Parameters<typeof updateNoticeGateway>[1] & { now?: () => number };

export async function operatorGateway(event: any, deps: Deps) {
  if (await updateNoticeGateway(event, deps)) return true;
  if (!deps.authenticated || event?.type !== 'message' || event.message?.type !== 'text') return false;
  if (event.source?.type !== 'user' || !event.replyToken) return false;
  const text = String(event.message.text ?? '').trim();
  if (text !== PROMO_WORD && !text.startsWith(PROMO_WORD + ' ')) return false;
  if (!deps.operator || event.source.userId !== deps.operator || !deps.db) return false;
  const say = (t: string) => deps.reply(event.replyToken, [{ type: 'text', text: t }]);
  const code = wantedCode(text);
  if (!code) {
    await say('加值碼要 4 到 40 個字，只能用文字、數字、- 和 _。\n直接輸入「加值碼」會幫你產生一組。');
    return true;
  }
  const { data, error } = await deps.db.rpc('line_oa_kit_promo_create', {
    p_code: code,
    p_months: PROMO.months,
    p_max: PROMO.max,
    p_minutes: PROMO.minutes,
    p_note: 'operator command',
  });
  // 這組已經是有效、期限更長的碼：不改它，當成要兌換（後面的 secretaryGateway 處理）。
  if (/promo code is live/.test(error?.message ?? '')) return false;
  if (error || !data) {
    await say('加值碼沒有建立成功，請再試一次。');
    return true;
  }
  const until = new Date(new Date(data).getTime() + 8 * 3600 * 1000).toISOString().slice(11, 16);
  await say(
    `加值碼：${code}\n\n有效到今天 ${until}（${PROMO.minutes} 分鐘）\n最多 ${PROMO.max} 人使用，每人一次\n內容：免費 ${PROMO.months} 個月會員\n\n請對方直接在這裡私訊「加值碼 XXXX」（換成這組碼），或到會員中心的「加值碼」欄位輸入。大小寫都可以。`,
  );
  return true;
}

// 加值碼的純函式：這句是不是在輸入加值碼、兌換失敗要說什麼（會員中心和對話共用）。
export const REDEEM_ERRORS: Record<string, string> = {
  unknown: '找不到這組加值碼，請再確認一次。',
  expired: '這組加值碼已經過期了。',
  already: '你已經用過這組加值碼了。',
  full: '這組加值碼的名額已經用完了。',
  too_many: '今天試太多次了，請明天再試。',
  navigator_member: '這組加值碼限秘書版使用；領航者版請使用領航者加值碼。',
};

/** 單獨一個字也看得出像加值碼：6 到 40 個英數（要有英文也有數字），不是「1000ml」也不是會員碼。和 line_oa_kit_promo_set 同一套。 */
export const promoBare = (t: string) =>
  /^[A-Za-z0-9_-]{6,40}$/.test(t) && /[A-Za-z]/.test(t) && /\d/.test(t) && !/^\d+[a-z]{1,4}$/i.test(t) && !/^apr-?[a-z0-9]{4}$/i.test(t);

const WORD = '(?:加值碼|兌換碼|加值)';
const LEAD = new RegExp(`^(?:我(?:想|要)?(?:用|輸入|兌換)?(?:的)?|(?:請)?幫我(?:用|輸入|兌換)?|輸入|使用|兌換)?\\s*${WORD}(?:是|為)?([\\s:：,，=「『"'(（]*)(.*)$`, 'su');
/** 「加值碼 怎麼用」這種是在問，不是碼。 */
const ASKING = /怎|哪|什麼|甚麼|嗎|呢|如何|可以|能不能|多久|多少|過期|沒有|不能|不行|無法|[?？]/;

export type PromoAsk = { code: string; explicit: boolean; called: boolean };
/** 這句是不是在輸入加值碼。explicit：明講「加值碼」；called：前面叫了皮可；code 空的：只說了「加值碼」。 */
export function promoAsk(raw: string): PromoAsk | null {
  let t = String(raw ?? '').normalize('NFKC').trim();
  if (!t || t.length > 80) return null;
  const called = /^皮可/.test(t);
  if (called) t = t.replace(/^皮可[\s,，:：、!！~～]*/, '');
  if (promoBare(t)) return { code: t, explicit: false, called };
  const m = t.match(LEAD);
  if (!m) return null;
  const rest = m[2].replace(/[\s」』"')）。.!！]+$/u, '');
  if (!rest) return /^(?:皮可)?\s*(?:我要|輸入|使用|兌換)?\s*(?:加值碼|兌換碼)$/.test(t) ? { code: '', explicit: true, called } : null;
  // 英數的碼打成「PICO 2027」也認得；中文的碼（營運者自訂）前面要隔開，才不會把「加值碼在哪裡輸入」當成碼。
  const ascii = rest.replace(/\s+/g, '');
  if (promoBare(ascii)) return { code: ascii, explicit: true, called };
  if (!/加值碼|兌換碼/.test(t) || ASKING.test(rest) || !/^[\p{L}\p{N}_-]{4,40}$/u.test(rest)) return null;
  return m[1] || /^[A-Za-z0-9_-]+$/.test(rest) ? { code: rest, explicit: true, called } : null;
}

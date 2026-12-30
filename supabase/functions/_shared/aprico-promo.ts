// 對話裡的加值碼：在皮可私訊直接打碼（或「加值碼 XXXX」）就加值。
// 規則、名額、期限、每天最多猜 10 次、同時送出只算一次，都在 line_oa_kit_promo_redeem（和會員中心同一支）。
// 碼不進 AI、不存成記事、不寫進對話紀錄；回覆也不重複那組碼。
import { type PromoAsk, REDEEM_ERRORS } from './aprico-promo-model.ts';

const day = (d: unknown) => String(d ?? '').slice(0, 10).replace(/-/g, '/');
export type PromoSay = { title: string; body: string; ok?: boolean };
export type PromoTurn = { say?: PromoSay; miss?: PromoSay };
const FAILED = '加值碼暫時無法使用，請稍後再試。';

/**
 * 兌換。say：直接回這張卡。miss：單獨一個像碼的字但找不到，可能是打錯、也可能只是要記的事，
 * 由呼叫的地方在沒有別的對話進行中時才回（附「幫我記下來」）。
 */
export async function promoRedeem(db: any, userId: string, ask: PromoAsk, now: number): Promise<PromoTurn> {
  if (!ask.code) return { say: { title: '🎟️ 加值碼', body: '把加值碼直接傳給我就可以，例如「加值碼 XXXXXX」。大小寫都可以。' } };
  const { data, error } = await db.rpc('line_oa_kit_promo_redeem', { p_subject: userId, p_code: ask.code });
  if (error) console.error('promo redeem', String(error.message ?? '').slice(0, 200));
  if (!error && data?.ok) {
    const plan = data.plan === 'navigator' ? '領航者版' : '會員';
    return { say: { ok: true, title: '🎉 加值成功', body: `${plan}加值 ${data.months} 個月，可以用到 ${day(data.paidUntil)}。` } };
  }
  const why = error ? '' : String(data?.error ?? '');
  if (why === 'already') {
    const { data: q } = await db.rpc('line_oa_kit_quota_status', { p_subject: userId });
    return { say: { title: '🎟️ 這組已經用過了', body: `${REDEEM_ERRORS.already}每組每人一次，這次沒有再加。${q?.paid ? `\n\n你的會員到 ${day(q.paidUntil)}。` : ''}` } };
  }
  const say = { title: '🎟️ 沒有加值成功', body: REDEEM_ERRORS[why] ?? FAILED };
  if (ask.explicit || (why && why !== 'unknown' && why !== 'too_many')) return { say };
  // 沒有任何有效的碼時，像碼的字就是一般訊息（型號、訂單編號），照平常處理。
  if (why) {
    const { data: live } = await db.from('line_oa_kit_promo_codes').select('code_hash').gt('valid_until', new Date(now).toISOString()).limit(1).maybeSingle();
    if (!live) return {};
  }
  const body = why === 'unknown' ? '這看起來像加值碼，但找不到這一組，請再確認一次（大小寫都可以）。' : say.body;
  return { miss: { title: say.title, body: `${body}\n\n如果是要我記下來的事，按下面的「幫我記下來」。` } };
}

/** 群組裡貼了真的碼：不存、不送 AI，也不出聲（不讓人在群組試碼）。 */
export async function promoReal(db: any, code: string): Promise<boolean> {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code.toLowerCase()));
  const hash = Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('');
  const { data } = await db.from('line_oa_kit_promo_codes').select('code_hash').eq('code_hash', hash).limit(1).maybeSingle();
  return !!data;
}
export const PROMO_GROUP = '🎟️ 加值碼請私訊我輸入，不要貼在群組，別人會看到。';

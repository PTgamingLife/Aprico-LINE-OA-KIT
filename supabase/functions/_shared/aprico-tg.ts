// 皮可開場與使用教學（tg_）：試用件數、排程的兩則通知、教學頁 API。規則與文字見 aprico-tg-model.ts。
import { obQueue } from './aprico-ob.ts';
import { TG_CARDS } from '../../../src/tg-cards.js';
import { TG_HINT_TIME, TG_PRICE, tgEndCard, tgEndDue, tgEventOk, tgHint, tgHintDue } from './aprico-tg-model.ts';

type Respond = (data: unknown, status?: number) => Response;
const DAILY_MAX = 300; // 一人一天最多記這麼多筆動作
const TRIAL_MS = 3 * 86400000;

/** 記一筆動作（盡力而為，記不進去不影響功能）。 */
export const tgLog = (db: any, userId: string, event: string, card = '', times = 1) =>
  Promise.resolve()
    .then(() => db.from('tg_events').insert(Array.from({ length: Math.min(times, 20) }, () => ({ line_user_id: userId, event, card }))))
    .then(() => {}, () => {});

/** 加好友後第一次傳訊息或按按鈕的時間（只記一次）。 */
export const tgFirst = (db: any, userId: string, now: number) =>
  Promise.resolve()
    .then(() => db.from('pico_users').update({ tg_first_at: new Date(now).toISOString() }).eq('line_user_id', userId).is('tg_first_at', null))
    .then(() => {}, () => {});

/** 從 `from` 起幫這個人提醒了幾件、記下幾件（Google 匯入的不算）。 */
export async function tgCounts(db: any, userId: string, from: string) {
  const [{ count: reminded }, { count: kept }] = await Promise.all([
    db.from('tg_events').select('id', { count: 'exact', head: true }).eq('line_user_id', userId).eq('event', 'remind_sent').gte('at', from),
    db.from('pico_events').select('id', { count: 'exact', head: true }).eq('line_user_id', userId).neq('source_kind', 'google').gte('created_at', from),
  ]);
  return { reminded: Number(reminded) || 0, kept: Number(kept) || 0 };
}
const trialFrom = (u: any) => u?.tg_started_at ?? new Date((Date.parse(u?.trial_until ?? '') || Date.now()) - TRIAL_MS).toISOString();

/**
 * 排程（sec-tick）：`trial` 是試用中、開著推播、不是會員的人。
 *   * 20:00 加好友當天一則都沒傳的人，送一次提示。
 *   * 到期前一晚（每人自己的晚上時間 nightOf）排進佇列，跟明天行程合成一次推播。回傳排了通知的人。
 */
export async function tgTick(db: any, push: (to: string, m: any[]) => Promise<unknown>, trial: any[], nightOf: (id: string) => string, slot: { time: string }, now: number) {
  const queued: string[] = [];
  let pushed = 0;
  for (const u of trial) {
    const id = u.line_user_id;
    if (slot.time === TG_HINT_TIME && tgHintDue(u, now)) {
      const { error } = await db.from('pico_users').update({ tg_hint_at: new Date(now).toISOString() }).eq('line_user_id', id);
      if (!error) await Promise.resolve(push(id, [tgHint(now)])).then(() => pushed++, () => {});
    }
    if (nightOf(id) === slot.time && tgEndDue(u, now)) {
      const n = await tgCounts(db, id, trialFrom(u)).catch(() => ({ reminded: 0, kept: 0 }));
      const { error } = await db.from('pico_users').update({ tg_end_for: u.trial_until }).eq('line_user_id', id);
      if (!error) await obQueue(db, 'tg_end')(id, [tgEndCard({ until: u.trial_until, started: u.tg_started_at, ...n })]).then(() => queued.push(id), () => {});
    }
  }
  return { queued, pushed };
}

export const TG_ACTIONS = ['tg_guide', 'tg_event'];
/** 教學頁：本人的方案、試用件數、看過哪幾張卡；記一筆動作。不用 AI、不扣額度。 */
export async function tgAction(b: any, db: any, subject: string, respond: Respond, now = Date.now()) {
  if (b.action === 'tg_event') {
    if (!tgEventOk(b.event, b.card ?? '')) return respond({ error: '資料格式不正確' }, 400);
    const { count } = await db.from('tg_events').select('id', { count: 'exact', head: true }).eq('line_user_id', subject).gte('at', new Date(now - 86400000).toISOString());
    if ((count ?? 0) < DAILY_MAX) await tgLog(db, subject, b.event, b.card ?? '');
    return respond({ ok: true });
  }
  const [{ data: user, error }, { data: take }, { data: seen }] = await Promise.all([
    db.rpc('pico_user', { p_user: subject }),
    db.rpc('pico_take', { p_user: subject, p_commit: false }),
    db.from('tg_events').select('card').eq('line_user_id', subject).eq('event', 'card_view').in('card', TG_CARDS.map((c: any) => c.id)).limit(500),
  ]);
  if (error || !user) return respond({ error: '暫時無法讀取，請稍後再試' }, 503);
  const until = user.trial_until && Date.parse(user.trial_until) > now ? user.trial_until : null;
  const kind = take?.kind === 'member' ? 'member' : until ? 'trial' : user.trial_until ? 'free' : 'new'; // new：還沒開始試用，傳第一則就開始
  const n = kind === 'trial' ? await tgCounts(db, subject, trialFrom(user)).catch(() => ({ reminded: 0, kept: 0 })) : { reminded: 0, kept: 0 };
  return respond({ kind, trialUntil: until, ...n, price: TG_PRICE, seen: [...new Set((seen ?? []).map((s: any) => s.card))] });
}

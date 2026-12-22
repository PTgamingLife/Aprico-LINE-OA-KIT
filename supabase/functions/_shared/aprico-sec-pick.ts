// 清單挑幾筆（私訊，免費、不用 AI）：收進庫存卡、改刪行程卡上每一筆有編號，回「只收 1、3」「保留 2、5」
// 就只留下要動的那幾筆，再給一張新的確認卡（按了才動）。LINE 的卡片沒有勾選框，所以用編號。
// 卡片送出時記下那一張的 id 順序（pico_users.pico_pick），30 分鐘內有效；只認本人的、卡片上列過的。
// 說的話是資料，不是指令；這裡只認編號和幾個固定的字。
import type { EditAsk } from './aprico-sec-edit.ts';

export const PICK_KEEP_MINUTES = 30;
export type Pick = { k: 'stash'; i: number[] } | { k: 'edit'; i: number[]; a: EditAsk };
export type PickAsk = { mode: 'only' | 'keep'; nums: number[] };

const KEEP = /^(保留|留下|留著|不要動|不要收|不收|不刪|不要刪|除了|排除)/;
const ONLY = /^(只收|只刪|只改|只要|只動|只|收|刪|刪除|改)/;
const KEEP_END = /(保留|留著|留下|不要動|不要收|不收|不刪|不要刪)$/;
const ONLY_END = /(就好了?|就好)$/;

/** 「只收 1、3」「保留 2、5」「2,5 保留」「1 3 就好」：哪幾號、要只動它們還是留下它們；不是就 null。 */
export function pickAsk(text: string): PickAsk | null {
  let t = String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^皮可\s*/, '').replace(/[。.!！]$/, '');
  if (!t || t.length > 40) return null;
  let mode: 'only' | 'keep' = 'only';
  const k = t.match(KEEP) ?? t.match(KEEP_END);
  const o = !k && (t.match(ONLY) ?? t.match(ONLY_END));
  if (k) {
    mode = 'keep';
    t = t.replace(KEEP, '').replace(KEEP_END, '');
  } else if (o) t = t.replace(ONLY, '').replace(ONLY_END, '');
  t = t.replace(/^第/, '').replace(/(號|筆|項|個)/g, '').replace(/[第]/g, '').trim();
  if (!/^\d{1,2}([\s、,，和跟及與/]+\d{1,2})*$/.test(t)) return null;
  const nums = [...new Set(t.split(/[^\d]+/).filter(Boolean).map(Number))].filter((n) => n >= 1).sort((a, b) => a - b);
  return nums.length ? { mode, nums } : null;
}

/** 照編號挑出要動的 id（編號從 1 起，照卡片上的順序）。 */
export function pickIds(ids: number[], ask: PickAsk) {
  const chosen = new Set(ask.nums.filter((n) => n <= ids.length).map((n) => ids[n - 1]));
  return ask.mode === 'only' ? ids.filter((id) => chosen.has(id)) : ids.filter((id) => !chosen.has(id));
}

/** 記下這張卡的順序。 */
export async function savePick(db: any, userId: string, pick: Pick, now: number) {
  await db
    .from('pico_users')
    .update({ pico_pick: pick, pico_pick_until: new Date(now + PICK_KEEP_MINUTES * 60000).toISOString() })
    .eq('line_user_id', userId);
}

/** 30 分鐘內最後一張卡的順序；沒有或過期就 null。 */
export async function lastPick(db: any, userId: string, now: number): Promise<Pick | null> {
  const { data } = await db.from('pico_users').select('pico_pick,pico_pick_until').eq('line_user_id', userId).limit(1).maybeSingle();
  const p = data?.pico_pick;
  if (!p || !(Date.parse(data.pico_pick_until ?? '') > now)) return null;
  const ids = Array.isArray(p.i) ? p.i.filter((n: unknown) => Number.isSafeInteger(n) && (n as number) > 0) : [];
  if (!ids.length) return null;
  if (p.k === 'stash') return { k: 'stash', i: ids };
  if (p.k === 'edit' && p.a && typeof p.a === 'object') return { k: 'edit', i: ids, a: p.a as EditAsk };
  return null;
}

/** 卡片下方的一行說明。 */
export const pickHint = (verb: string) => `只要其中幾筆：回「只${verb} 1、3」；要留下幾筆：回「保留 2、5」。`;

// 收進庫存（私訊，免費、不用 AI）：「任務待辦都可以庫存起來了」「把待辦收進庫存」這類話，
// 列出還沒收進庫存的待辦（說到備忘就連備忘），按「全部收進庫存」才移；按鈕 30 分鐘內有效，
// 只動本人的、卡片上列出的那幾筆。和會員中心「待辦備忘」長按的「收進庫存」是同一個欄位（archived）。
// 加不加「皮可」都可以。說的話是資料，不是指令；這裡只認關鍵字。
import { pickHint, savePick } from './aprico-sec-pick.ts';

export const STASH_PREFIX = 'sec_stash:';
export const MAX_STASH = 30;
const KEEP_MINUTES = 30;
const SKY = '#E4E8FF',
  INK = '#2B2A4A',
  MUTE = '#8A8DB0',
  ACCENT = '#5866D6';

/** 要把待辦（或備忘）收進庫存嗎？要提到「庫存」和待辦／任務／備忘，且不是要拿回來或在問問題。 */
export function stashKinds(text: string): string[] | null {
  const t = String(text ?? '');
  // 「取消所有待辦與任務」「刪除全部備忘」也是：收進庫存（拿得回來），不直接刪。
  const cancelAll = /(取消|刪除|刪掉|清掉|清空|清除|移除|都不要了)/.test(t) && /(所有|全部|全都|都)/.test(t);
  if ((!/庫存/.test(t) && !cancelAll) || /拿回|拿出|取回|移出|恢復|還原|[?？]\s*$/.test(t)) return null;
  const kinds = [/(待辦|任務|事項|代辦)/.test(t) && 'todo', /備忘/.test(t) && 'memo'].filter(Boolean) as string[];
  return kinds.length ? kinds : null;
}

const txt = (text: string, o: Record<string, unknown> = {}) => ({ type: 'text', text, wrap: true, color: INK, size: 'sm', ...o });

/** 確認卡：列出會收進庫存的項目（有編號），按「全部收進庫存」才動。記下順序，回「保留 2、5」可以挑。 */
export async function stashCard(db: any, userId: string, kinds: string[], now: number) {
  const { data } = await db
    .from('pico_events')
    .select('id,kind,title')
    .eq('line_user_id', userId)
    .in('kind', kinds)
    .eq('archived', false)
    .order('id', { ascending: true })
    .limit(MAX_STASH + 1);
  const rows: { id: number; kind: string; title: string }[] = data ?? [];
  const name = kinds.length > 1 ? '待辦和備忘' : kinds[0] === 'memo' ? '備忘' : '待辦';
  if (!rows.length) return { type: 'text', text: `目前沒有要收進庫存的${name}。` };
  const list = rows.slice(0, MAX_STASH);
  await savePick(db, userId, { k: 'stash', i: list.map((r) => r.id) }, now).catch(() => {});
  return stashCardOf(list, rows.length - list.length, now);
}

/** 挑過的那幾筆：本人的、還沒收的，照卡片上的順序。 */
export async function stashRows(db: any, userId: string, ids: number[]) {
  if (!ids.length) return [];
  const { data } = await db.from('pico_events').select('id,kind,title').eq('line_user_id', userId).in('id', ids).in('kind', ['todo', 'memo']).eq('archived', false);
  const byId = new Map(((data ?? []) as { id: number; kind: string; title: string }[]).map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter(Boolean) as { id: number; kind: string; title: string }[];
}

/** 卡片本身（已經查好的那幾筆）。 */
export function stashCardOf(list: { id: number; kind: string; title: string }[], more: number, now: number) {
  const kinds = [...new Set(list.map((r) => r.kind))];
  const name = kinds.length > 1 ? '待辦和備忘' : kinds[0] === 'memo' ? '備忘' : '待辦';
  if (!list.length) return { type: 'text', text: '這次沒有要收進庫存的了，全部都留著。' };
  const data2 = STASH_PREFIX + JSON.stringify({ i: list.map((r) => r.id), x: Math.floor(now / 60000) + KEEP_MINUTES });
  return {
    type: 'flex',
    altText: `要把 ${list.length} 筆${name}收進庫存嗎？`,
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: SKY, paddingAll: '12px', contents: [txt(`📦 把這 ${list.length} 筆${name}收進庫存？`, { weight: 'bold', size: 'md' })] },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          ...list.map((r, i) => txt(`${i + 1}. ${r.kind === 'memo' ? '📝' : '✅'} ${r.title}`)),
          ...(more ? [txt(`另外還有 ${more} 筆，這次先收前 ${MAX_STASH} 筆。`, { size: 'xs', color: MUTE })] : []),
          txt('收進庫存後不會出現在「待辦」和早上的提醒，隨時可以在會員中心「待辦備忘」→「庫存」拿回來。', { size: 'xs', color: MUTE }),
          ...(list.length > 1 ? [txt(pickHint('收'), { size: 'xs', color: ACCENT })] : []),
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'button', style: 'primary', color: ACCENT, height: 'sm', action: { type: 'postback', label: '全部收進庫存', data: data2, displayText: '全部收進庫存' } },
          { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '不要', data: STASH_PREFIX + 'cancel', displayText: '不要' } },
        ],
      },
    },
  };
}

/** 按下按鈕：只收本人的、卡片上列的、還沒收的那幾筆；過期或格式不對就不動。 */
export async function applyStash(db: any, userId: string, data: string, now: number) {
  const raw = data.slice(STASH_PREFIX.length);
  if (raw === 'cancel') return '好，沒有移動。';
  let ask: any = null;
  try {
    ask = JSON.parse(raw);
  } catch {
    ask = null;
  }
  const ids = Array.isArray(ask?.i) ? ask.i.filter((n: unknown) => Number.isSafeInteger(n) && (n as number) > 0).slice(0, MAX_STASH) : [];
  if (!ids.length || !Number.isFinite(ask?.x)) return '這張卡片看不懂了，請再說一次。';
  if (Math.floor(now / 60000) > ask.x) return '這張卡片過期了，請再說一次「把待辦收進庫存」。';
  const { data: moved, error } = await db
    .from('pico_events')
    .update({ archived: true })
    .eq('line_user_id', userId)
    .in('id', ids)
    .in('kind', ['todo', 'memo'])
    .eq('archived', false)
    .select('id');
  if (error) return '暫時移不了，請稍後再按一次。';
  const n = moved?.length ?? 0;
  return n ? `📦 已把 ${n} 筆收進庫存。要拿回來，到會員中心「待辦備忘」→「庫存」長按那一筆。` : '這些已經收進庫存了。';
}

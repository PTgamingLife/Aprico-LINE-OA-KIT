// 改備忘／改待辦（私訊，免費、不用 AI）：「改備忘 扣48改成高198」「把待辦的 591 改成 樂屋網」。
// 找本人還沒收進庫存、標題裡有「扣48」的那一則（最新的），卡片上給舊→新，按「確認修改」才改；
// 按鈕 30 分鐘內有效，改之前再確認那一則還是本人的、還有那段字。說的話是資料，不是指令。
export const NOTE_EDIT_PREFIX = 'sec_note:';
const KEEP_MINUTES = 30;
const SKY = '#E4E8FF',
  INK = '#2B2A4A',
  MUTE = '#8A8DB0',
  ACCENT = '#5866D6';
const KIND: Record<string, string> = { 備忘: 'memo', 待辦: 'todo', 代辦: 'todo' };
const NAME: Record<string, string> = { memo: '備忘', todo: '待辦' };
const tidy = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

export type NoteEditAsk = { kind: 'memo' | 'todo'; from: string; to: string };

/** 「改備忘 A改成B」這類話：哪一類、把什麼改成什麼；不是就 null。 */
export function noteEditAsk(text: string): NoteEditAsk | null {
  const t = tidy(text).replace(/^皮可\s*/, '');
  const m = t.match(/^(?:請)?(?:幫我)?(?:把)?(?:修改|改)?(備忘|待辦|代辦)(?:的|裡的|裡面的)?\s*[:：]?\s*(.+?)\s*(?:改成|改為|換成)\s*(.+?)[。.!！]?$/u);
  if (!m || !/^(?:請)?(?:幫我)?(?:把|修改|改)/.test(t)) return null;
  const from = m[2].replace(/^[「『"]|[」』"]$/g, '').trim().slice(0, 20);
  const to = m[3].replace(/^[「『"]|[」』"]$/g, '').trim().slice(0, 40);
  return from && to && from !== to ? { kind: KIND[m[1]] as 'memo' | 'todo', from, to } : null;
}

const txt = (text: string, o: Record<string, unknown> = {}) => ({ type: 'text', text, wrap: true, color: INK, size: 'sm', ...o });

/** 找要改的那一則，給確認卡；找不到就說一聲。 */
export async function noteEditCard(db: any, userId: string, ask: NoteEditAsk, now: number) {
  const { data } = await db
    .from('pico_events')
    .select('id,kind,title')
    .eq('line_user_id', userId)
    .eq('kind', ask.kind)
    .eq('archived', false)
    .order('id', { ascending: false })
    .limit(200);
  const hits = (data ?? []).filter((r: any) => String(r.title ?? '').includes(ask.from));
  const name = NAME[ask.kind];
  if (!hits.length) return { type: 'text', text: `找不到內容有「${ask.from}」的${name}。可以從選單打開「待辦備忘」看看原本怎麼寫。` };
  const row = hits[0];
  const next = String(row.title).replace(ask.from, ask.to).slice(0, 80);
  const data2 = NOTE_EDIT_PREFIX + JSON.stringify({ i: row.id, f: ask.from, t: ask.to, x: Math.floor(now / 60000) + KEEP_MINUTES });
  return {
    type: 'flex',
    altText: `要把${name}改成「${next}」嗎？`,
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: SKY, paddingAll: '12px', contents: [txt(`✏️ 修改這則${name}？`, { weight: 'bold', size: 'md' })] },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          txt(String(row.title), { decoration: 'line-through', color: MUTE }),
          txt(`→ ${next}`, { weight: 'bold' }),
          ...(hits.length > 1 ? [txt(`有 ${hits.length} 則都有「${ask.from}」，這次改最新的這則。`, { size: 'xs', color: MUTE })] : []),
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'button', style: 'primary', color: ACCENT, height: 'sm', action: { type: 'postback', label: '確認修改', data: data2, displayText: '確認修改' } },
          { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '取消', data: NOTE_EDIT_PREFIX + 'cancel', displayText: '取消' } },
        ],
      },
    },
  };
}

/** 按下「確認修改」：只改本人的、還沒收進庫存、還有那段字的那一則。 */
export async function applyNoteEdit(db: any, userId: string, data: string, now: number) {
  const raw = data.slice(NOTE_EDIT_PREFIX.length);
  if (raw === 'cancel') return '好，沒有修改。';
  let ask: any = null;
  try {
    ask = JSON.parse(raw);
  } catch {
    ask = null;
  }
  const from = typeof ask?.f === 'string' ? ask.f.slice(0, 20) : '';
  const to = typeof ask?.t === 'string' ? ask.t.slice(0, 40) : '';
  if (!Number.isSafeInteger(ask?.i) || !from || !to || !Number.isFinite(ask?.x)) return '這張卡片看不懂了，請再說一次。';
  if (Math.floor(now / 60000) > ask.x) return '這張卡片過期了，請再說一次要怎麼改。';
  const { data: row } = await db
    .from('pico_events')
    .select('id,kind,title')
    .eq('id', ask.i)
    .eq('line_user_id', userId)
    .in('kind', ['memo', 'todo'])
    .eq('archived', false)
    .limit(1)
    .maybeSingle();
  if (!row || !String(row.title).includes(from)) return '這則已經改過或收進庫存了，沒有再改。';
  const title = String(row.title).replace(from, to).slice(0, 80);
  const { error } = await db.from('pico_events').update({ title }).eq('id', row.id).eq('line_user_id', userId);
  if (error) return '暫時改不了，請稍後再按一次。';
  return `✏️ 改好了：${title}`;
}

// 皮可 改・刪行程 (in the 皮可 window only): 「把所有醒獅團改到 18:00～20:00」「取消週三的會議」.
// 皮可 reads what to change; the friend's own 行程 that match are listed on a confirmation card
// (old → new), and nothing changes until 確認 is tapped (a postback that carries the ask; it is
// checked again against the friend's own rows). What a friend types is data, never an instruction.
import { pickHint } from './aprico-sec-pick.ts';
import { RM1_DAY_KINDS, RM1_KIND, rm1Slot } from './aprico-rm1-model.ts';

export type EditAsk = { op: 'update' | 'delete'; match: string; from: string; to: string; day: string; time: string; end: string; title: string };
type Row = { id: number; kind?: string; day: string; time: string; end_time?: string; title: string };

export const EDIT_PREFIX = 'sec_edit:';
export const MAX_EDIT = 15;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEK = '日一二三四五六';
const KEEP_MINUTES = 30;
const ACCENT = '#5866D6',
  DANGER = '#D9546A',
  INK = '#2B2A4A',
  MUTE = '#8A8DB0',
  SKY = '#E4E8FF',
  ROSE = '#FFE3E8',
  SOFT = '#F3F4FF';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const day = (v: unknown) => (DAY.test(String(v ?? '')) ? String(v) : '');
const hhmm = (v: unknown) => (HHMM.test(String(v ?? '')) ? String(v) : '');

/** 皮可's reading of the ask, validated; null when there is nothing to find it by or nothing to change. */
export function cleanEdit(raw: any): EditAsk | null {
  const ask: EditAsk = {
    op: raw?.op === 'delete' ? 'delete' : 'update',
    match: clip(raw?.match, 20),
    from: day(raw?.from),
    to: day(raw?.to),
    day: day(raw?.day),
    time: hhmm(raw?.time),
    end: hhmm(raw?.end),
    title: clip(raw?.title, 40),
  };
  if (!ask.match && !ask.from) return null;
  if (ask.op === 'update' && !ask.day && !ask.time && !ask.end && !ask.title) return null;
  if (ask.time && ask.end && ask.end <= ask.time) ask.end = '';
  return ask;
}

/** One 行程 after the change (a new start without an end clears the old end). */
export function patchOf(r: Row, ask: EditAsk) {
  const time = ask.time || r.time;
  let end = ask.time ? ask.end : ask.end || r.end_time || '';
  if (!time || (end && end <= time)) end = '';
  return { day: ask.day || r.day, time, end_time: end, title: ask.title || r.title };
}

/** The friend's own 行程 the ask points at: from today on unless dates were said. */
export async function editTargets(db: any, userId: string, ask: EditAsk, today: string) {
  const from = ask.from || today;
  let q = db
    .from('pico_events')
    .select('id,day,time,end_time,title')
    .eq('line_user_id', userId)
    .in('kind', RM1_DAY_KINDS) // 單次提醒和行程一起改、刪
    .neq('source_kind', 'google') // Google 行事曆的行程只能在 Google 改
    .eq('archived', false)
    .gte('day', from);
  if (ask.to || ask.from) q = q.lte('day', ask.to || ask.from);
  const { data } = await q.order('day', { ascending: true }).order('time', { ascending: true }).limit(300);
  const hit = ((data ?? []) as Row[]).filter((r) => !ask.match || r.title.includes(ask.match));
  return { rows: hit.slice(0, MAX_EDIT), more: Math.max(0, hit.length - MAX_EDIT) };
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${WEEK[new Date(d + 'T00:00:00Z').getUTCDay()]}）`;
const span = (t: string, e = '') => (t ? (e ? `${t}–${e}` : t) : '整天');
const text = (t: string, o: Record<string, unknown> = {}) => ({ type: 'text', text: t || ' ', size: 'sm', color: INK, wrap: true, ...o });

/** Postback data: the ask and the ids, valid for 30 minutes. */
export function editData(ask: EditAsk, ids: number[], now: number) {
  const pack = (n: number) =>
    EDIT_PREFIX + JSON.stringify({ o: ask.op === 'delete' ? 'd' : 'u', i: ids.slice(0, n), d: ask.day, t: ask.time, e: ask.end, n: ask.title, x: Math.floor(now / 60000) + KEEP_MINUTES });
  let n = ids.length;
  while (n > 1 && pack(n).length > 300) n--;
  return pack(n);
}

/** The ids the card really shows (the postback data has room for a limited number). */
export const editShownIds = (ask: EditAsk, rows: Row[], now: number): number[] => JSON.parse(editData(ask, rows.map((r) => r.id), now).slice(EDIT_PREFIX.length)).i;

/** 挑過的那幾筆行程：本人的、還在的，照卡片上的順序。 */
export async function editRows(db: any, userId: string, ids: number[]) {
  if (!ids.length) return [];
  const { data } = await db.from('pico_events').select('id,day,time,end_time,title').eq('line_user_id', userId).in('kind', RM1_DAY_KINDS).eq('archived', false).in('id', ids);
  const byId = new Map(((data ?? []) as Row[]).map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter(Boolean) as Row[];
}

/** The confirmation card: what will change, each 行程 old → new, then 取消 / 確認. */
export function editCard(ask: EditAsk, rows: Row[], more: number, now: number) {
  const del = ask.op === 'delete';
  if (!rows.length)
    return {
      type: 'flex',
      altText: '找不到要改的行程',
      contents: {
        type: 'bubble',
        size: 'kilo',
        header: { type: 'box', layout: 'vertical', backgroundColor: SKY, paddingAll: '12px', contents: [text('🔍 找不到這些行程', { weight: 'bold', size: 'md' })] },
        body: {
          type: 'box',
          layout: 'vertical',
          contents: [text(`${ask.match ? `標題有「${ask.match}」` : '那段日期'}的行程，${ask.from ? '在那段日期' : '從今天起'}一筆都沒有。可以換個說法，或打開行事曆看看。`)],
        },
      },
    };
  const changes = [
    ask.day && ['日期', md(ask.day)],
    (ask.time || ask.end) && ['時間', ask.time ? span(ask.time, ask.end) : `結束 ${ask.end}`],
    ask.title && ['名稱', ask.title],
  ].filter(Boolean) as string[][];
  const item = (r: Row, i: number) => {
    const p = patchOf(r, ask);
    const oldT = span(r.time, r.end_time);
    const newT = span(p.time, p.end_time);
    return {
      type: 'box',
      layout: 'horizontal',
      spacing: 'md',
      paddingTop: '8px',
      contents: [
        text(md(r.day), { size: 'xs', color: MUTE, flex: 3, gravity: 'center' }),
        {
          type: 'box',
          layout: 'vertical',
          flex: 7,
          contents: [
            text(`${i + 1}. ${r.title}`, { weight: 'bold', ...(del ? { decoration: 'line-through', color: MUTE } : {}) }),
            del
              ? text(oldT, { size: 'xs', color: MUTE })
              : {
                  type: 'box',
                  layout: 'horizontal',
                  spacing: 'sm',
                  contents: [
                    text(p.day !== r.day ? `${md(r.day)} ${oldT}` : oldT, { size: 'xs', color: MUTE, decoration: 'line-through', flex: 0, wrap: false }),
                    text('→', { size: 'xs', color: MUTE, flex: 0 }),
                    text(p.day !== r.day ? `${md(p.day)} ${newT}` : newT, { size: 'xs', color: ACCENT, weight: 'bold' }),
                  ],
                },
            !del && p.title !== r.title ? text(`→ ${p.title}`, { size: 'xs', color: ACCENT }) : null,
          ].filter(Boolean),
        },
      ],
    };
  };
  const data = editData(ask, rows.map((r) => r.id), now);
  const kept = JSON.parse(data.slice(EDIT_PREFIX.length)).i.length;
  const shown = rows.slice(0, kept);
  const hidden = more + rows.length - kept;
  return {
    type: 'flex',
    altText: `${del ? '確認刪除' : '確認修改'} ${shown.length} 筆行程`,
    contents: {
      type: 'bubble',
      size: 'mega',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: del ? ROSE : SKY,
        paddingAll: '14px',
        contents: [
          text(del ? '🗑️ 確認刪除行程' : '✏️ 確認修改行程', { weight: 'bold', size: 'md' }),
          text(`共 ${shown.length} 筆${ask.match ? `・${ask.match}` : ''}`, { size: 'xs', color: MUTE, margin: 'xs' }),
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          del
            ? text('下面這些行程會被刪除，刪了就找不回來。', { size: 'xs', color: DANGER })
            : {
                type: 'box',
                layout: 'vertical',
                backgroundColor: SOFT,
                cornerRadius: '8px',
                paddingAll: '10px',
                spacing: 'xs',
                contents: changes.map(([k, v]) => ({
                  type: 'box',
                  layout: 'horizontal',
                  contents: [text(k, { size: 'xs', color: MUTE, flex: 2 }), text(v, { color: ACCENT, weight: 'bold', flex: 6 })],
                })),
              },
          { type: 'separator', margin: 'md' },
          ...shown.map(item),
          hidden > 0 ? text(`還有 ${hidden} 筆沒列出，這次先改上面這些。`, { size: 'xs', color: MUTE, margin: 'md' }) : null,
          shown.length > 1 ? text(pickHint(del ? '刪' : '改'), { size: 'xs', color: ACCENT, margin: 'md' }) : null,
        ].filter(Boolean),
      },
      footer: {
        type: 'box',
        layout: 'horizontal',
        spacing: 'md',
        contents: [
          { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '取消', data: EDIT_PREFIX + 'cancel', displayText: '取消' } },
          {
            type: 'button',
            style: 'primary',
            height: 'sm',
            color: del ? DANGER : ACCENT,
            action: { type: 'postback', label: del ? '確認刪除' : '確認修改', data, displayText: del ? '確認刪除' : '確認修改' },
          },
        ],
      },
    },
  };
}

/** 確認 / 取消 tapped: apply the change to the friend's own rows. Returns the reply text. */
export async function applyEdit(db: any, userId: string, data: string, now: number) {
  const raw = data.slice(EDIT_PREFIX.length);
  if (raw === 'cancel') return '好，不改了 👌';
  let p: any = null;
  try {
    p = JSON.parse(raw);
  } catch {
    p = null;
  }
  const ids = Array.isArray(p?.i) ? p.i.filter((n: unknown) => Number.isSafeInteger(n) && (n as number) > 0).slice(0, MAX_EDIT) : [];
  if (!ids.length) return '這張確認卡看不懂，請再跟皮可說一次。';
  if (!(Number(p.x) * 60000 > now)) return '這張確認卡已經過期了，請說「皮可」再講一次要改什麼。';
  const ask: EditAsk = { op: p.o === 'd' ? 'delete' : 'update', match: '', from: '', to: '', day: day(p.d), time: hhmm(p.t), end: hhmm(p.e), title: clip(p.n, 40) };
  const { data: rows } = await db
    .from('pico_events')
    .select('id,kind,day,time,end_time,title')
    .eq('line_user_id', userId)
    .in('kind', RM1_DAY_KINDS)
    .neq('source_kind', 'google')
    .in('id', ids);
  const list = (rows ?? []) as Row[];
  if (!list.length) return '這些行程已經改過或不在了。';
  if (ask.op === 'delete') {
    const { error } = await db.from('pico_events').delete().eq('line_user_id', userId).in('kind', RM1_DAY_KINDS).in('id', list.map((r) => r.id));
    return error ? '暫時刪不了，請稍後再按一次。' : `🗑️ 已刪除 ${list.length} 筆行程。`;
  }
  if (!ask.day && !ask.time && !ask.end && !ask.title) return '這張確認卡看不懂，請再跟皮可說一次。';
  let done = 0;
  for (const r of list) {
    const p = patchOf(r, ask);
    // 單次提醒存實際會送的那一格（半小時）；改過時間就會再送。
    const patch = r.kind === RM1_KIND ? { ...p, end_time: '', ...(rm1Slot(p.day, p.time, now) ?? {}) } : p;
    const { error } = await db.from('pico_events').update(patch).eq('id', r.id).eq('line_user_id', userId);
    if (!error) done++;
  }
  return done ? `✅ 已修改 ${done} 筆行程，打開行事曆就能看到。` : '暫時改不了，請稍後再按一次。';
}

// 待辦備忘: a long press on a note opens a sheet to edit its 內容 and 類型 (待辦 / 備忘 / 提醒 with
// its time) or turn it into a 行程 on a date (it then lives in 行事曆). Only the friend's own notes.
import { EVENT_COLS } from './aprico-sec-event.ts';

type Respond = (data: unknown, status?: number) => Response;
export const NOTE_ACTIONS = ['sec_note_save'];
const NOTE_KINDS = ['todo', 'memo', 'remind'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The edited note, validated; a string is the error to show. */
export function cleanNote(b: any) {
  const kind = String(b?.kind ?? '');
  const title = clip(b?.title, 80);
  const time = String(b?.time ?? '');
  const day = String(b?.day ?? '');
  if (!title) return '請填內容';
  if (kind === 'remind') return HHMM.test(time) ? { kind, title, time, end_time: '' } : '請選每天提醒的時間';
  if (kind === 'event') {
    if (!DAY.test(day) || Number.isNaN(Date.parse(day + 'T00:00:00Z'))) return '請選行程的日期';
    if (time && !HHMM.test(time)) return '時間格式不正確';
    return { kind, title, day, time, end_time: '', archived: false };
  }
  if (kind === 'todo' || kind === 'memo') return { kind, title, time: '', end_time: '' };
  return '類型不正確';
}

export async function noteAction(b: any, db: any, subject: string, respond: Respond) {
  if (!Number.isSafeInteger(b.id) || b.id < 1) return respond({ error: '資料格式不正確' }, 400);
  const patch = cleanNote(b);
  if (typeof patch === 'string') return respond({ error: patch }, 400);
  const { data, error } = await db
    .from('line_oa_kit_sec_events')
    .update(patch)
    .eq('id', b.id)
    .eq('line_user_id', subject)
    .in('kind', NOTE_KINDS)
    .select(`kind,archived,${EVENT_COLS}`);
  if (error) return respond({ error: '暫時無法儲存，請稍後再試' }, 503);
  if (!data?.length) return respond({ error: '找不到這則紀錄' }, 404);
  return respond({ note: data[0] });
}

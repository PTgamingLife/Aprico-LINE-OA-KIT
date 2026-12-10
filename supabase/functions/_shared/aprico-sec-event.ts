// 行事曆: a long press on a 行程 edits its 名稱, 日期, 時間 (開始–結束), 地點 and 備註, or deletes it.
// Only the friend's own 行程; the source (自己 / 群組 / 串接朋友) is set by the app and kept.
type Respond = (data: unknown, status?: number) => Response;

export const EVENT_ACTIONS = ['sec_event_save', 'sec_event_delete'];
export const EVENT_COLS = 'id,day,time,end_time,title,location,note,source_kind,source_name';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The edited 行程, validated; a string is the error to show. */
export function cleanEvent(b: any) {
  const title = clip(b?.title, 80);
  const day = String(b?.day ?? '');
  const time = String(b?.time ?? '');
  const end = String(b?.end_time ?? '');
  if (!title) return '請填行程名稱';
  if (!DAY.test(day) || Number.isNaN(Date.parse(day + 'T00:00:00Z'))) return '日期格式不正確';
  if (time && !HHMM.test(time)) return '開始時間格式不正確';
  if (end && (!HHMM.test(end) || !time || end <= time)) return '結束時間要晚於開始時間';
  return {
    title,
    day,
    time,
    end_time: end,
    location: clip(b?.location, 60),
    note: String(b?.note ?? '').replace(/\r\n/g, '\n').trim().slice(0, 300),
  };
}

export async function eventAction(b: any, db: any, subject: string, respond: Respond) {
  if (!Number.isSafeInteger(b.id) || b.id < 1) return respond({ error: '資料格式不正確' }, 400);
  const mine = () => db.from('line_oa_kit_sec_events');
  if (b.action === 'sec_event_delete') {
    const { error } = await mine().delete().eq('id', b.id).eq('line_user_id', subject).eq('kind', 'event').neq('source_kind', 'google');
    if (error) return respond({ error: '暫時無法刪除，請稍後再試' }, 503);
    return respond({ deleted: b.id });
  }
  const patch = cleanEvent(b);
  if (typeof patch === 'string') return respond({ error: patch }, 400);
  const { data, error } = await mine().update(patch).eq('id', b.id).eq('line_user_id', subject).eq('kind', 'event').neq('source_kind', 'google').select(EVENT_COLS);
  if (error) return respond({ error: '暫時無法儲存，請稍後再試' }, 503);
  if (!data?.length) return respond({ error: '找不到這個行程' }, 404);
  return respond({ event: data[0] });
}

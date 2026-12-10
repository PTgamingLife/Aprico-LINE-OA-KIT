// 行事曆 ← Google 行事曆 (paid members): the private iCal address is kept here (never sent back
// whole), read once an hour by the tick, and turned into read-only 行程 (source_kind 'google').
// Rows are matched by ext_uid so ids stay the same; Google 行程 are never sent back out in the
// 手機行事曆 feed and cannot be edited or deleted in the secretary.
import { isPaidMember } from './aprico-sec-ics.ts';
import { GCAL_AHEAD_DAYS, GCAL_PAST_DAYS, gcalCleanUrl, gcalMask, gcalRows, type GcalRow } from './aprico-sec-gcal-model.ts';

type Respond = (data: unknown, status?: number) => Response;
export const GCAL_ACTIONS = ['sec_gcal_get', 'sec_gcal_set', 'sec_gcal_sync'];
const GCAL_MAX_BYTES = 3_000_000;
const GCAL_EVERY_MS = 55 * 60 * 1000;
const GCAL_PER_TICK = 5;
const dayOf = (now: number) => new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const FIELDS = ['day', 'time', 'end_time', 'title', 'location'] as const;

async function readFeed(url: string, fetcher: typeof fetch) {
  const res = await fetcher(url, { headers: { accept: 'text/calendar' }, redirect: 'follow', signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res) return { error: '連不到 Google 行事曆，稍後會再試。' };
  if (res.status === 404 || res.status === 403) return { error: '這個網址讀不到了，可能已在 Google 重設，請貼上新的私密網址。' };
  if (!res.ok) return { error: 'Google 行事曆暫時沒有回應，稍後會再試。' };
  const text = await res.text().catch(() => '');
  if (!text.includes('BEGIN:VCALENDAR')) return { error: '這個網址不是行事曆檔，請確認貼的是「iCal 格式的私密網址」。' };
  return { text: text.slice(0, GCAL_MAX_BYTES) };
}

/** Read one member's Google 行事曆 into 行程. Returns how many there are now, or an error. */
export async function gcalSync(db: any, subject: string, url: string, now = Date.now(), fetcher: typeof fetch = fetch, read?: { text: string }) {
  const feed = read ?? (await readFeed(url, fetcher));
  const stamp = new Date(now).toISOString();
  if ('error' in feed) {
    await db.from('line_oa_kit_sec_gcal').update({ synced_at: stamp, error: feed.error }).eq('line_user_id', subject);
    return { error: feed.error };
  }
  const today = dayOf(now);
  const rows = gcalRows(feed.text!, today);
  const from = addDays(today, -GCAL_PAST_DAYS);
  const to = addDays(today, GCAL_AHEAD_DAYS);
  const { data: had } = await db
    .from('line_oa_kit_sec_events')
    .select('id,ext_uid,day,time,end_time,title,location')
    .eq('line_user_id', subject)
    .eq('source_kind', 'google')
    .gte('day', from)
    .limit(2000);
  const old = new Map<string, any>(((had ?? []) as any[]).map((r) => [r.ext_uid, r]));
  const add: any[] = [];
  let failed = false;
  for (const r of rows) {
    const o = old.get(r.ext_uid);
    if (!o) {
      add.push({ line_user_id: subject, kind: 'event', archived: false, note: '', source_kind: 'google', source_name: 'Google', ...r });
      continue;
    }
    old.delete(r.ext_uid);
    if (FIELDS.some((k) => (o[k] ?? '') !== r[k as keyof GcalRow])) {
      const patch = Object.fromEntries(FIELDS.map((k) => [k, r[k as keyof GcalRow]]));
      const { error } = await db.from('line_oa_kit_sec_events').update(patch).eq('id', o.id).eq('line_user_id', subject);
      failed ||= Boolean(error);
    }
  }
  if (add.length) failed ||= Boolean((await db.from('line_oa_kit_sec_events').insert(add)).error);
  // Gone from Google (within the window): gone here too.
  const gone = [...old.values()].filter((o) => o.day <= to).map((o) => o.id);
  if (gone.length) failed ||= Boolean((await db.from('line_oa_kit_sec_events').delete().eq('line_user_id', subject).eq('source_kind', 'google').in('id', gone)).error);
  const error = failed ? '有些行程暫時沒存進來，下一次同步會再補上。' : '';
  await db.from('line_oa_kit_sec_gcal').update({ synced_at: stamp, error, count: rows.length }).eq('line_user_id', subject);
  return failed ? { error } : { count: rows.length };
}

/** The tick: the links not read for an hour, a few at a time (members only). */
export async function gcalTick(db: any, now = Date.now(), fetcher: typeof fetch = fetch) {
  const { data } = await db
    .from('line_oa_kit_sec_gcal')
    .select('line_user_id,url,synced_at')
    .lt('synced_at', new Date(now - GCAL_EVERY_MS).toISOString())
    .order('synced_at', { ascending: true })
    .limit(GCAL_PER_TICK);
  let done = 0;
  for (const g of (data ?? []) as any[]) {
    if (!(await isPaidMember(db, g.line_user_id, now))) {
      await db.from('line_oa_kit_sec_gcal').update({ synced_at: new Date(now).toISOString(), error: '會員到期，暫停同步。' }).eq('line_user_id', g.line_user_id);
      continue;
    }
    await gcalSync(db, g.line_user_id, g.url, now, fetcher).catch(() => null);
    done++;
  }
  return done;
}

const view = (g: any) => (g ? { url: gcalMask(g.url), syncedAt: g.synced_at, error: g.error ?? '', count: g.count ?? 0 } : null);

/** sec_gcal_get / sec_gcal_set (url, or '' to stop and remove the Google 行程) / sec_gcal_sync. */
export async function gcalAction(b: any, db: any, subject: string, respond: Respond, now = Date.now(), fetcher: typeof fetch = fetch) {
  if (!(await isPaidMember(db, subject, now))) return respond({ error: '讀入 Google 行事曆是會員功能。' }, 403);
  const table = () => db.from('line_oa_kit_sec_gcal');
  const { data: g } = await table().select('url,synced_at,error,count').eq('line_user_id', subject).limit(1).maybeSingle();
  if (b.action === 'sec_gcal_get') return respond({ gcal: view(g) });
  if (b.action === 'sec_gcal_sync') {
    if (!g) return respond({ error: '還沒有設定 Google 行事曆' }, 404);
    if (g.synced_at && now - Date.parse(g.synced_at) < 60_000) return respond({ gcal: view(g) }); // just read
    const r = await gcalSync(db, subject, g.url, now, fetcher);
    const { data: after } = await table().select('url,synced_at,error,count').eq('line_user_id', subject).limit(1).maybeSingle();
    return respond({ gcal: view(after), ...('error' in r ? { warn: r.error } : {}) });
  }
  // sec_gcal_set
  if (b.url === '') {
    await db.from('line_oa_kit_sec_events').delete().eq('line_user_id', subject).eq('source_kind', 'google').gte('day', addDays(dayOf(now), -GCAL_PAST_DAYS));
    const { error } = await table().delete().eq('line_user_id', subject);
    return error ? respond({ error: '暫時無法取消，請稍後再試' }, 503) : respond({ gcal: null });
  }
  const url = gcalCleanUrl(b.url);
  if (!url) return respond({ error: '請貼上 Google 行事曆「iCal 格式的私密網址」（calendar.google.com 開頭、basic.ics 結尾）。' }, 400);
  const feed = await readFeed(url, fetcher);
  if ('error' in feed) return respond({ error: feed.error }, 400);
  const row = { line_user_id: subject, url, synced_at: new Date(0).toISOString(), error: '', count: 0 };
  const { error } = g ? await table().update({ url, error: '' }).eq('line_user_id', subject) : await table().insert([row]);
  if (error) return respond({ error: '暫時無法儲存，請稍後再試' }, 503);
  const r = await gcalSync(db, subject, url, now, fetcher, feed as { text: string });
  const { data: after } = await table().select('url,synced_at,error,count').eq('line_user_id', subject).limit(1).maybeSingle();
  return respond({ gcal: view(after), ...('error' in r ? { warn: r.error } : {}) });
}

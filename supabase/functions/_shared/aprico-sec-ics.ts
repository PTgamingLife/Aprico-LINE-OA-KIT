// 行事曆 → 同步到手機行事曆 (paid members), the same as the calendar subscription of the
// friend's own OA: a private feed URL that Google Calendar or the iPhone calendar subscribes
// to (one-way), plus one event at a time (加入行事曆). The token in the URL is the only key.
type Event = { id: number; day: string; time: string; end_time?: string; title: string; location?: string; note?: string };
const TOKEN = /^[0-9a-f]{48}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1').slice(0, 200);
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
const compact = (day: string) => day.replace(/-/g, '');
const nextDay = (day: string) => new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);

/** Events are in Asia/Taipei; timed ones last until their end time (else an hour), the rest are all-day. */
export function buildIcs(events: Event[], now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Aprico//Secretary//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Aprico AI 秘書', 'X-WR-TIMEZONE:Asia/Taipei'];
  for (const e of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.day) || !e.title) continue;
    lines.push('BEGIN:VEVENT', `UID:sec-${e.id}@aprico`, `DTSTAMP:${stamp(now)}`);
    if (HHMM.test(e.time)) {
      const start = new Date(`${e.day}T${e.time}:00+08:00`);
      const end = e.end_time && HHMM.test(e.end_time) && e.end_time > e.time ? new Date(`${e.day}T${e.end_time}:00+08:00`) : new Date(start.getTime() + 3600000);
      lines.push(`DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`);
    } else lines.push(`DTSTART;VALUE=DATE:${compact(e.day)}`, `DTEND;VALUE=DATE:${compact(nextDay(e.day))}`);
    lines.push(`SUMMARY:${esc(e.title)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.note) lines.push(`DESCRIPTION:${esc(e.note)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** The links a member taps: the feed, and "add by URL" for Google and Apple calendars. */
export function icsLinks(feed: string) {
  const webcal = feed.replace(/^https:/, 'webcal:');
  return { feed, apple: webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` };
}
const feedUrl = (token: string) => `${Deno.env.get('SUPABASE_URL')}/functions/v1/line-oa-kit-studio?sec_ics=${token}`;
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Paid members only (an active subscription that has not run out). */
export async function isPaidMember(db: any, subject: string, now = Date.now()) {
  const today = new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const { data } = await db
    .from('line_oa_kit_subscriptions')
    .select('line_subject')
    .eq('line_subject', subject)
    .eq('status', 'active')
    .gte('paid_until', today)
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

/** Member action sec_ics_link / sec_ics_reset: the friend's links (a new token on reset). */
export async function icsAction(action: string, db: any, subject: string, respond: (d: unknown, s?: number) => Response) {
  if (!(await isPaidMember(db, subject))) return respond({ error: '同步到手機行事曆是會員功能。' }, 403);
  await db.rpc('line_oa_kit_sec_user', { p_user: subject });
  const { data: u } = await db.from('line_oa_kit_sec_users').select('ics_token').eq('line_user_id', subject).limit(1).maybeSingle();
  let token: string = TOKEN.test(u?.ics_token ?? '') ? u.ics_token : '';
  if (!token || action === 'sec_ics_reset') {
    token = newToken();
    const { error } = await db.from('line_oa_kit_sec_users').update({ ics_token: token }).eq('line_user_id', subject);
    if (error) return respond({ error: '暫時無法產生連結，請稍後再試' }, 503);
  }
  return respond(icsLinks(feedUrl(token)));
}

/**
 * GET ?sec_ics=<token>[&event=<id>]: the calendar (from last month on), or one event. Not a
 * member any more: an empty calendar, so subscribed apps simply show nothing.
 */
export async function icsFeed(url: URL, db: any, now = Date.now()) {
  const token = url.searchParams.get('sec_ics') ?? '';
  const one = url.searchParams.get('event');
  const notFound = new Response('not found', { status: 404 });
  if (!TOKEN.test(token) || (one !== null && !/^\d{1,15}$/.test(one))) return notFound;
  const { data: u } = await db.from('line_oa_kit_sec_users').select('line_user_id').eq('ics_token', token).limit(1).maybeSingle();
  if (!u?.line_user_id) return notFound;
  let events: Event[] = [];
  if (await isPaidMember(db, u.line_user_id, now)) {
    let q = db.from('line_oa_kit_sec_events').select('id,day,time,end_time,title,location,note').eq('line_user_id', u.line_user_id).eq('kind', 'event').neq('source_kind', 'google').eq('archived', false);
    q = one !== null ? q.eq('id', Number(one)) : q.gte('day', new Date(now - 31 * 86400000).toISOString().slice(0, 10)).order('day', { ascending: true });
    const { data } = await q.limit(500);
    events = data ?? [];
  }
  if (one !== null && !events.length) return notFound;
  return new Response(buildIcs(events, new Date(now)), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'private, max-age=900',
      ...(one !== null ? { 'Content-Disposition': `inline; filename="aprico-${one}.ics"` } : {}),
    },
  });
}

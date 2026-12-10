// 行事曆 ← Google 行事曆 (pure, testable): the member pastes their calendar's private iCal address;
// every hour the events from a week ago to 60 days ahead are read in as read-only 行程
// (source_kind 'google'). Repeating events are expanded; times become Asia/Taipei.
// The feed is data, never instructions.

export const GCAL_PAST_DAYS = 7;
export const GCAL_AHEAD_DAYS = 60;
export const GCAL_MAX_ROWS = 300;
const GCAL_URL = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]{3,200}\/(private-[0-9a-f]{16,64}|public)\/basic\.ics$/;

/** The address they pasted, cleaned (webcal:// is fine), or '' when it is not a Google iCal address. */
export function gcalCleanUrl(v: unknown) {
  const s = String(v ?? '').trim().replace(/^webcal:\/\//i, 'https://');
  return GCAL_URL.test(s) ? s : '';
}

/** What the page may show of the address: never the key. */
export const gcalMask = (url: string) => (url ? url.replace(/private-[0-9a-f]+/, 'private-••••') : '');

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const unescape = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (day: string, n: number) => ymd(new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000));

type Prop = { name: string; params: Record<string, string>; value: string };
type When = { date: true; day: string } | { date: false; utc: number; tz: string; wall: number };

/** Unfolded content lines → the VEVENTs, each a list of properties. */
export function icsEvents(text: string) {
  const lines = String(text).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out: Prop[][] = [];
  let cur: Prop[] | null = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') cur = [];
    else if (line === 'END:VEVENT') (cur && out.push(cur), (cur = null));
    else if (cur) {
      const i = line.indexOf(':');
      if (i < 1) continue;
      const [name, ...ps] = line.slice(0, i).split(';');
      const params: Record<string, string> = {};
      for (const p of ps) {
        const j = p.indexOf('=');
        if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, '');
      }
      cur.push({ name: name.toUpperCase(), params, value: line.slice(i + 1) });
    }
    if (out.length > 3000) break;
  }
  return out;
}

/** Minutes a zone is ahead of UTC at `utc` (Asia/Taipei when the zone is unknown). */
function tzOffset(tz: string, utc: number) {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const p: Record<string, number> = {};
    for (const x of f.formatToParts(new Date(utc))) if (x.type !== 'literal') p[x.type] = Number(x.value);
    return (Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - utc) / 60000;
  } catch {
    return 480;
  }
}
/** A wall-clock time in `tz` → UTC ms. */
function wallToUtc(wall: number, tz: string) {
  let utc = wall - tzOffset(tz, wall) * 60000;
  utc = wall - tzOffset(tz, utc) * 60000;
  return utc;
}

function parseWhen(p: Prop | undefined): When | null {
  if (!p) return null;
  const v = p.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  if (!m[4] || p.params.VALUE === 'DATE') return { date: true, day: `${m[1]}-${m[2]}-${m[3]}` };
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const tz = m[7] ? 'UTC' : p.params.TZID || 'Asia/Taipei';
  return { date: false, utc: m[7] ? wall : wallToUtc(wall, tz), tz, wall };
}

/** Taipei date and HH:MM of a UTC instant. */
const taipei = (utc: number) => {
  const d = new Date(utc + 8 * 3600000);
  return { day: ymd(d), time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` };
};

const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** The occurrence starts (as wall-clock ms in the event's zone, or as dates) of a repeating event, up to `until`. */
function expand(start: When, rule: string, untilWall: number) {
  const r: Record<string, string> = {};
  for (const kv of rule.split(';')) {
    const [k, v] = kv.split('=');
    if (k && v) r[k.toUpperCase()] = v;
  }
  const freq = r.FREQ;
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = r.COUNT ? Math.max(1, Number(r.COUNT)) : Infinity;
  const until = r.UNTIL ? parseWhen({ name: 'UNTIL', params: {}, value: r.UNTIL }) : null;
  const untilMs = until ? (until.date ? Date.parse(until.day + 'T23:59:59Z') : until.utc + (start.date ? 0 : tzOffset(start.tz, until.utc) * 60000)) : Infinity;
  const base = start.date ? Date.parse(start.day + 'T00:00:00Z') : start.wall;
  const limit = Math.min(untilWall, untilMs);
  const out: number[] = [];
  const byday = (r.BYDAY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const push = (t: number) => (t >= base && t <= limit && out.length < count ? (out.push(t), true) : t <= limit);
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [base];
  for (let i = 0; i < 1500 && out.length < count; i++) {
    const d = new Date(base);
    if (freq === 'DAILY') {
      if (!push(base + i * interval * 86400000)) break;
    } else if (freq === 'WEEKLY') {
      const days = byday.length ? byday.map((x) => WD.indexOf(x.slice(-2))).filter((n) => n >= 0).sort() : [d.getUTCDay()];
      const weekStart = base - d.getUTCDay() * 86400000 + i * interval * 7 * 86400000;
      let more = true;
      for (const wd of days) more = push(weekStart + wd * 86400000) && more;
      if (!more || weekStart > limit) break;
    } else if (freq === 'MONTHLY') {
      const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i * interval, 1, d.getUTCHours(), d.getUTCMinutes()));
      if (m.getTime() > limit) break;
      const nth = byday[0]?.match(/^([+-]?\d)?(SU|MO|TU|WE|TH|FR|SA)$/);
      if (nth && nth[1]) {
        const n = Number(nth[1]);
        const wd = WD.indexOf(nth[2]);
        const days: number[] = [];
        for (let x = new Date(m); x.getUTCMonth() === m.getUTCMonth(); x = new Date(x.getTime() + 86400000)) if (x.getUTCDay() === wd) days.push(x.getTime());
        const t = n > 0 ? days[n - 1] : days[days.length + n];
        if (t !== undefined) push(t);
      } else {
        const t = new Date(m.getTime());
        t.setUTCDate(d.getUTCDate());
        if (t.getUTCMonth() === m.getUTCMonth()) push(t.getTime());
      }
    } else {
      const t = new Date(base);
      t.setUTCFullYear(d.getUTCFullYear() + i * interval);
      if (t.getTime() > limit) break;
      if (t.getUTCDate() === d.getUTCDate()) push(t.getTime());
    }
  }
  return out;
}

export type GcalRow = { ext_uid: string; day: string; time: string; end_time: string; title: string; location: string };

/** The 行程 to keep from a feed, for the window around `today` (Asia/Taipei). */
export function gcalRows(text: string, today: string): GcalRow[] {
  const from = addDays(today, -GCAL_PAST_DAYS);
  const to = addDays(today, GCAL_AHEAD_DAYS);
  const toWall = Date.parse(to + 'T23:59:59Z') + 86400000; // a day of slack for zones behind Taipei
  const events = icsEvents(text);
  const get = (e: Prop[], n: string) => e.find((p) => p.name === n);
  // Moved or cancelled single occurrences (RECURRENCE-ID) replace the repeating one's.
  const moved = new Set<string>();
  for (const e of events) {
    const rid = parseWhen(get(e, 'RECURRENCE-ID'));
    const uid = get(e, 'UID')?.value ?? '';
    if (rid && uid) moved.add(`${uid}@${rid.date ? rid.day : rid.utc}`);
  }
  const rows: GcalRow[] = [];
  // key = Google's UID (plus which occurrence / which day), so a moved 行程 stays the same row.
  const add = (key: string, startUtc: number | null, startDay: string, endUtc: number | null, title: string, location: string) => {
    if (startUtc === null) {
      if (startDay >= from && startDay <= to) rows.push({ ext_uid: key.slice(0, 300), day: startDay, time: '', end_time: '', title, location });
      return;
    }
    const s = taipei(startUtc);
    if (s.day < from || s.day > to) return;
    const e = endUtc && endUtc > startUtc ? taipei(endUtc) : null;
    const end = e && e.day === s.day && e.time > s.time ? e.time : '';
    rows.push({ ext_uid: key.slice(0, 300), day: s.day, time: s.time, end_time: end, title, location });
  };
  for (const e of events) {
    if (/^CANCELLED$/i.test(get(e, 'STATUS')?.value ?? '')) continue;
    const uid = clip(get(e, 'UID')?.value, 250);
    const start = parseWhen(get(e, 'DTSTART'));
    if (!uid || !start) continue;
    const title = clip(unescape(get(e, 'SUMMARY')?.value ?? ''), 80) || '（Google 行程）';
    const location = clip(unescape(get(e, 'LOCATION')?.value ?? ''), 60);
    const end = parseWhen(get(e, 'DTEND'));
    const ex = new Set(e.filter((p) => p.name === 'EXDATE').flatMap((p) => p.value.split(',').map((v) => parseWhen({ ...p, value: v }))).filter(Boolean).map((w) => (w!.date ? w!.day : String(w!.utc))));
    const rule = get(e, 'RRULE')?.value;
    const rid = get(e, 'RECURRENCE-ID');
    const isOverride = Boolean(rid);
    const repeats = Boolean(rule && !isOverride);
    const starts = repeats ? expand(start, rule, toWall) : [start.date ? Date.parse(start.day + 'T00:00:00Z') : start.wall];
    for (const t of starts) {
      if (start.date) {
        const day = ymd(new Date(t));
        if (ex.has(day) || (!isOverride && moved.has(`${uid}@${day}`))) continue;
        // An all-day event over several days: each day (at most 14).
        const days = end?.date ? Math.min(14, Math.max(1, Math.round((Date.parse(end.day) - Date.parse(start.day)) / 86400000))) : 1;
        const key = repeats ? `${uid}@${day}` : isOverride ? `${uid}@${rid!.value}` : uid;
        for (let k = 0; k < days; k++) add(k ? `${key}#${k}` : key, null, addDays(day, k), null, title, location);
      } else {
        const utc = start.tz === 'UTC' ? t : wallToUtc(t, start.tz);
        if (ex.has(String(utc)) || (!isOverride && moved.has(`${uid}@${utc}`))) continue;
        const span = end && !end.date ? end.utc - start.utc : 0;
        add(repeats ? `${uid}@${utc}` : isOverride ? `${uid}@${rid!.value}` : uid, utc, '', span > 0 ? utc + span : null, title, location);
      }
      if (rows.length >= GCAL_MAX_ROWS * 2) break;
    }
  }
  const seen = new Set<string>();
  return rows
    .filter((r) => !seen.has(r.ext_uid) && seen.add(r.ext_uid))
    .sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time))
    .slice(0, GCAL_MAX_ROWS);
}

// 行事曆 ← Google 行事曆: the address check, the feed → 行程 (repeats, moved and cancelled ones,
// zones), and the sync that keeps ids, updates, removes, and never touches the friend's own 行程.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gcalCleanUrl, gcalMask, gcalRows } from '../supabase/functions/_shared/aprico-sec-gcal-model.ts';
import { gcalAction, gcalTick } from '../supabase/functions/_shared/aprico-sec-gcal.ts';

const U = 'U' + 'a'.repeat(32);
const URL1 = 'https://calendar.google.com/calendar/ical/me%40gmail.com/private-0123456789abcdef0123456789abcdef/basic.ics';
const NOW = Date.parse('2026-12-10T02:00:00Z'); // 10:00 Taipei, Thursday
const respond = (data: unknown, status = 200) => ({ data, status }) as any;
const cal = (...ev: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...ev.flatMap((e) => ['BEGIN:VEVENT', ...e.trim().split('\n').map((l) => l.trim()), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');

test('only a Google iCal address is kept; the page never sees the key', () => {
  assert.equal(gcalCleanUrl(URL1), URL1);
  assert.equal(gcalCleanUrl(URL1.replace('https://', 'webcal://')), URL1);
  assert.equal(gcalCleanUrl('https://calendar.google.com/calendar/ical/x%40gmail.com/public/basic.ics').endsWith('/public/basic.ics'), true);
  assert.equal(gcalCleanUrl('https://evil.example.com/calendar/ical/a/private-0123456789abcdef/basic.ics'), '');
  assert.equal(gcalCleanUrl('https://calendar.google.com/calendar/embed?src=x'), '');
  assert.ok(!gcalMask(URL1).includes('0123456789abcdef'));
});

test('a feed becomes Taipei 行程: timed, all-day, repeating, moved, cancelled, outside the window', () => {
  const rows = gcalRows(
    cal(
      'UID:a\nDTSTART:20261210T060000Z\nDTEND:20261210T070000Z\nSUMMARY:拍 MVP 廣告\nLOCATION:工作室\\, 2F',
      'UID:b\nDTSTART;VALUE=DATE:20261212\nDTEND;VALUE=DATE:20261214\nSUMMARY:台中出差',
      'UID:c\nDTSTART;TZID=Asia/Taipei:20261201T090000\nDTEND;TZID=Asia/Taipei:20261201T093000\nRRULE:FREQ=WEEKLY;BYDAY=TU\nEXDATE;TZID=Asia/Taipei:20261215T090000\nSUMMARY:週會',
      'UID:c\nRECURRENCE-ID;TZID=Asia/Taipei:20261222T090000\nDTSTART;TZID=Asia/Taipei:20261223T140000\nDTEND;TZID=Asia/Taipei:20261223T150000\nSUMMARY:週會（改期）',
      'UID:d\nDTSTART;TZID=America/New_York:20261211T200000\nSUMMARY:跟紐約開會',
      'UID:e\nDTSTART:20261211T010000Z\nSTATUS:CANCELLED\nSUMMARY:取消了',
      'UID:f\nDTSTART;VALUE=DATE:20270601\nSUMMARY:太遠',
    ),
    '2026-12-10',
  );
  const at = (t: string) => rows.filter((r) => r.title === t).map((r) => `${r.day} ${r.time}-${r.end_time}`);
  assert.deepEqual(at('拍 MVP 廣告'), ['2026-12-10 14:00-15:00']);
  assert.equal(rows.find((r) => r.title === '拍 MVP 廣告')!.location, '工作室, 2F');
  assert.deepEqual(at('台中出差'), ['2026-12-12 -', '2026-12-13 -']);
  // Weekly from 12/01: 12/08 (in the window), 12/15 skipped, 12/22 moved, then every Tuesday to the end.
  const weekly = at('週會');
  assert.ok(weekly.includes('2026-12-08 09:00-09:30') && weekly.includes('2026-12-29 09:00-09:30'));
  assert.ok(!weekly.includes('2026-12-01 09:00-09:30')); // before the window (a week back)
  assert.ok(!weekly.some((w) => w.startsWith('2026-12-15') || w.startsWith('2026-12-22')));
  assert.ok(weekly.every((w) => w <= '2027-02-08'));
  assert.deepEqual(at('週會（改期）'), ['2026-12-23 14:00-15:00']);
  assert.deepEqual(at('跟紐約開會'), ['2026-12-12 09:00-']); // 20:00 New York = 09:00 Taipei next day
  assert.deepEqual(at('取消了'), []);
  assert.deepEqual(at('太遠'), []);
});

function fakeDb(tables: Record<string, any[]>) {
  let nextId = 100;
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select';
    let patch: any = null;
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      delete: () => ((mode = 'delete'), q),
      insert: async (v: any[]) => (tables[table].push(...v.map((r) => ({ id: nextId++, ...r }))), { error: null }),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      lt: (k: string, v: any) => (where.push((r) => r[k] < v), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok: any) => {
        const hit = rows();
        if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
        if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
        return ok({ data: hit, error: null });
      },
    };
    return q;
  };
  return { from };
}

test('sync: members only; ids kept, changes updated, removed ones gone; own 行程 untouched; stop removes', async () => {
  const tables: any = {
    line_oa_kit_subscriptions: [{ line_subject: U, status: 'active', paid_until: '2027-12-31' }],
    line_oa_kit_sec_events: [{ id: 1, line_user_id: U, kind: 'event', day: '2026-12-11', time: '', end_time: '', title: '自己的', location: '', source_kind: 'self' }],
  };
  const db = fakeDb(tables);
  let feed = cal('UID:a\nDTSTART:20261210T060000Z\nSUMMARY:拍廣告', 'UID:b\nDTSTART;VALUE=DATE:20261211\nSUMMARY:出差');
  let status = 200;
  const fetcher = (async (u: string) => (assert.equal(u, URL1), new Response(feed, { status }))) as any;
  assert.equal((await gcalAction({ action: 'sec_gcal_set', url: 'https://x.com/a.ics' }, db, U, respond, NOW, fetcher)).status, 400);
  let r = await gcalAction({ action: 'sec_gcal_set', url: URL1 }, db, U, respond, NOW, fetcher);
  assert.equal(r.status, 200);
  assert.equal(r.data.gcal.count, 2);
  assert.ok(!JSON.stringify(r.data).includes('0123456789abcdef'));
  const google = () => tables.line_oa_kit_sec_events.filter((e: any) => e.source_kind === 'google');
  assert.equal(google().length, 2);
  const idOf = (t: string) => google().find((e: any) => e.title === t)?.id;
  const shoot = idOf('拍廣告');
  // An hour later: 拍廣告 moved, 出差 deleted in Google.
  feed = cal('UID:a\nDTSTART:20261210T080000Z\nSUMMARY:拍廣告');
  const later = NOW + 3600_000;
  assert.equal(await gcalTick(db, later, fetcher), 1);
  assert.equal(google().length, 1);
  assert.equal(idOf('拍廣告'), shoot);
  assert.equal(google()[0].time, '16:00');
  assert.equal(tables.line_oa_kit_sec_events.find((e: any) => e.id === 1).title, '自己的');
  assert.equal(await gcalTick(db, later + 60_000, fetcher), 0); // not again within the hour
  // The address stops working: the 行程 stay, the error is shown.
  status = 404;
  r = await gcalAction({ action: 'sec_gcal_sync' }, db, U, respond, later + 120_000, fetcher);
  assert.match(r.data.gcal.error, /讀不到/);
  assert.equal(google().length, 1);
  // Stop: the Google 行程 go, the friend's own stay.
  r = await gcalAction({ action: 'sec_gcal_set', url: '' }, db, U, respond, later, fetcher);
  assert.equal(r.data.gcal, null);
  assert.equal(google().length, 0);
  assert.equal(tables.line_oa_kit_sec_events.length, 1);
  // Not a member.
  tables.line_oa_kit_subscriptions = [];
  assert.equal((await gcalAction({ action: 'sec_gcal_get' }, db, U, respond, NOW, fetcher)).status, 403);
});

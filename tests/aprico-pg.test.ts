// 限時頁（pg）: validation, date ranges, module content, and the four actions against a fake database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PG_MAX_ACTIVE, PG_MAX_PER_DAY, pgAction, pgClean, pgExpiresAt, pgModules, pgRange, pgStats, pgToday } from '../supabase/functions/_shared/aprico-pg.ts';

const U = 'U' + 'a'.repeat(32);
const V = 'U' + 'b'.repeat(32);
// 2026-12-17 (Thursday) 12:00 in Taipei.
const NOW = Date.parse('2026-12-17T04:00:00Z');
const respond = (data: unknown, status = 200) => ({ data, status }) as any;

/** A small stand-in for the supabase-js query builder over in-memory tables. */
function fakeDb(tables: Record<string, any[]>) {
  let nextId = 100;
  return {
    from(table: string) {
      const rows = (tables[table] ??= []);
      const where: ((r: any) => boolean)[] = [];
      let op: 'select' | 'insert' | 'update' = 'select';
      let payload: any = null;
      let one = false;
      let lim = Infinity;
      let sort: [string, boolean] | null = null;
      const run = () => {
        if (op === 'insert') {
          const row = { pg_id: nextId++, ...payload };
          rows.push(row);
          return { data: [row], error: null };
        }
        let hit = rows.filter((r) => where.every((w) => w(r)));
        if (op === 'update') {
          hit.forEach((r) => Object.assign(r, payload));
          return { data: hit, error: null };
        }
        if (sort) {
          const [k, asc] = sort;
          hit = [...hit].sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (asc ? 1 : -1));
        }
        hit = hit.slice(0, lim);
        return one ? { data: hit[0] ?? null, error: null } : { data: hit, error: null };
      };
      const q: any = {
        select: () => q,
        insert: (p: any) => ((op = 'insert'), (payload = p), q),
        update: (p: any) => ((op = 'update'), (payload = p), q),
        eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
        in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
        is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
        gt: (k: string, v: any) => (where.push((r) => r[k] > v), q),
        gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
        lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
        order: (k: string, o: any) => ((sort = [k, o?.ascending !== false]), q),
        limit: (n: number) => ((lim = n), q),
        maybeSingle: () => ((one = true), q),
        then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
      };
      return q;
    },
  };
}
const member = (extra: Record<string, any[]> = {}) => ({
  line_oa_kit_subscriptions: [{ line_subject: U, status: 'active', paid_until: '2027-01-10' }],
  pico_users: [{ line_user_id: U, trial_until: null }, { line_user_id: V, trial_until: null }],
  pico_pg_pages: [],
  pico_events: [],
  ...extra,
});

test('日期範圍：今天、本週（週一到週日）、下週、最近 7 天、自訂最長 31 天', () => {
  assert.equal(pgToday(NOW), '2026-12-17');
  assert.equal(pgToday(Date.parse('2026-12-17T16:30:00Z')), '2026-12-18'); // 00:30 in Taipei
  assert.deepEqual(pgRange('today', '2026-12-17'), { from: '2026-12-17', to: '2026-12-17' });
  assert.deepEqual(pgRange('this_week', '2026-12-17'), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepEqual(pgRange('this_week', '2026-12-20'), { from: '2026-12-14', to: '2026-12-20' }); // Sunday
  assert.deepEqual(pgRange('next_week', '2026-12-17'), { from: '2026-12-21', to: '2026-12-27' });
  assert.deepEqual(pgRange('last7', '2026-12-17'), { from: '2026-12-11', to: '2026-12-17' });
  assert.deepEqual(pgRange('custom', '2026-12-17', '2026-12-01', '2026-12-31'), { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(pgRange('custom', '2026-12-17', '2026-12-01', '2027-01-01'), '資料範圍最長 31 天');
  assert.equal(pgRange('custom', '2026-12-17', '2026-12-10', '2026-12-09'), '結束日期要在開始日期之後');
  assert.equal(pgRange('custom', '2026-12-17', '2026-02-30', '2026-03-01'), '請選開始和結束日期');
  assert.equal(pgRange('month', '2026-12-17'), '資料範圍不正確');
});

test('建立內容檢查：範本、標題 20 字、1～6 個不重複模組、1～5 天', () => {
  const ok = pgClean({ template: 'week_events', modules: ['events', 'stats'], days: 3 }, NOW) as any;
  assert.equal(ok.title, '本週行程');
  assert.equal(ok.rangeKind, 'this_week');
  assert.deepEqual(ok.modules, [{ type: 'events' }, { type: 'stats' }]);
  assert.equal(pgClean({ template: 'x', modules: ['events'], days: 1 }, NOW), '範本不正確');
  assert.equal(pgClean({ template: 'custom', title: '一二三四五六七八九十一二三四五六七八九十一', modules: ['events'], days: 1 }, NOW), '標題最多 20 個字');
  assert.equal(pgClean({ template: 'custom', modules: [], days: 1 }, NOW), '至少選 1 個模組');
  assert.equal(pgClean({ template: 'custom', modules: ['events', 'events'], days: 1 }, NOW), '同一個模組只能放一次');
  assert.equal(pgClean({ template: 'custom', modules: ['memories'], days: 1 }, NOW), '模組不正確'); // 皮可記住的事 is never a module
  assert.equal(pgClean({ template: 'custom', modules: ['events'], days: 6 }, NOW), '期限要選 1 到 5 天');
  assert.equal(pgClean({ template: 'custom', modules: ['events'], days: 0 }, NOW), '期限要選 1 到 5 天');
  assert.equal(pgExpiresAt(NOW, 3), '2026-12-20T04:00:00.000Z'); // 建立後滿 3×24 小時
});

const ev = (id: number, kind: string, day: string, time = '', title = `t${id}`, extra: any = {}) => ({ id, line_user_id: U, kind, day, time, end_time: '', title, location: '', amount: null, archived: false, ...extra });

test('模組內容：倒數日、行程依日期時間排序、記帳加總、統計卡', () => {
  const rows = [
    ev(1, 'event', '2026-12-18', '19:00', '晚餐'),
    ev(2, 'event', '2026-12-18', '09:00', '開會'),
    ev(3, 'event', '2026-12-15', '', '補休'),
    ev(4, 'event', '2026-12-18', '14:00', '牙醫', { location: '中山' }),
    ev(5, 'expense', '2026-12-16', '', '午餐', { amount: 120 }),
    ev(6, 'expense', '2026-12-16', '', '咖啡', { amount: 80 }),
    ev(7, 'todo', '2026-12-16', '', '交報告', { archived: true }),
    ev(8, 'memo', '2026-12-17', '', '門號'),
  ];
  const open = [ev(9, 'todo', '2026-12-10', '', '買牛奶'), ev(8, 'memo', '2026-12-17', '', '門號'), ev(10, 'remind', '2026-12-01', '08:00', '吃藥')];
  const [count, list, todos, notes, money, stats] = pgModules(['countdown', 'events', 'todos', 'notes', 'expense', 'stats'], rows as any, open as any, '2026-12-17') as any[];
  assert.deepEqual(count.next, { title: '開會', day: '2026-12-18', time: '09:00', daysLeft: 1 });
  assert.deepEqual(list.items.map((e: any) => e.title), ['補休', '開會', '牙醫', '晚餐']);
  assert.equal(list.items[2].location, '中山');
  assert.deepEqual(todos.items.map((t: any) => t.title), ['買牛奶']);
  assert.equal(todos.stashed, 1);
  assert.deepEqual(notes.items.map((n: any) => n.title), ['門號', '吃藥']);
  assert.equal(money.total, 200);
  assert.deepEqual(money.byDay, [{ day: '2026-12-16', total: 200 }]);
  assert.deepEqual(stats.byKind, { event: 4, todo: 1, memo: 1, expense: 2 });
  assert.equal(stats.total, 8);
  assert.deepEqual(stats.busiest, { day: '2026-12-18', count: 3 });
  assert.deepEqual(stats.slots, { morning: 1, afternoon: 1, evening: 1, allDay: 1 });
  assert.equal(pgStats([]).busiest, null);
});

test('pg_create：會員可開，非會員不行，同時最多 3 頁，建立後到期時間正確', async () => {
  const tables = member();
  const db = fakeDb(tables);
  let r = await pgAction({ action: 'pg_create', template: 'week_events', modules: ['events'], days: 2 }, db, U, respond, NOW);
  assert.equal(r.status, 200);
  assert.equal(r.data.page.expiresAt, '2026-12-19T04:00:00.000Z');
  assert.equal(r.data.page.from, '2026-12-14');
  assert.equal(tables.pico_pg_pages[0].line_user_id, U);
  assert.equal(tables.pico_pg_pages[0].pg_share_token, undefined); // v1: no share link
  for (let i = 0; i < PG_MAX_ACTIVE - 1; i++) await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, U, respond, NOW);
  r = await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, U, respond, NOW);
  assert.equal(r.status, 409);
  // After the 1-day pages expire there is room again.
  r = await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, U, respond, NOW + 25 * 3600000);
  assert.equal(r.status, 200);
  // V has no membership and no trial.
  r = await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, V, respond, NOW);
  assert.equal(r.status, 403);
  assert.equal(r.data.code, 'not_member');
  // A trial that is still running counts.
  tables.pico_users[1].trial_until = '2026-12-18T00:00:00Z';
  r = await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, V, respond, NOW);
  assert.equal(r.status, 200);
  // A subscription that ended does not.
  tables.line_oa_kit_subscriptions[0].paid_until = '2026-12-16';
  assert.equal((await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, U, respond, NOW + 50 * 3600000)).status, 403);
  // Bad input never reaches the database.
  assert.equal((await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 9 }, db, U, respond, NOW)).status, 400);
});

test('pg_get：只讀自己的、範圍內的紀錄；到期後不給內容；pg_list 與 pg_delete', async () => {
  const tables = member({
    pico_events: [ev(1, 'event', '2026-12-18', '09:00', '開會'), ev(2, 'event', '2026-12-25', '09:00', '範圍外'), { ...ev(3, 'event', '2026-12-18', '10:00', '別人的'), line_user_id: V }],
  });
  const db = fakeDb(tables);
  const made = await pgAction({ action: 'pg_create', template: 'week_events', modules: ['events', 'stats'], days: 1 }, db, U, respond, NOW);
  const id = made.data.page.id;
  let r = await pgAction({ action: 'pg_get', id }, db, U, respond, NOW + 3600000);
  assert.deepEqual(r.data.modules[0].items.map((e: any) => e.title), ['開會']);
  assert.equal(r.data.modules[1].total, 1);
  assert.equal(r.data.today, '2026-12-17');
  // Someone else asking for this id gets nothing.
  assert.equal((await pgAction({ action: 'pg_get', id }, db, V, respond, NOW)).status, 404);
  // Expired: the page header only, no records.
  r = await pgAction({ action: 'pg_get', id }, db, U, respond, NOW + 25 * 3600000);
  assert.equal(r.status, 200);
  assert.equal(r.data.page.expired, true);
  assert.equal(r.data.modules, null);
  // The list keeps expired pages for 30 days, then leaves them out.
  r = await pgAction({ action: 'pg_list' }, db, U, respond, NOW + 25 * 3600000);
  assert.equal(r.data.pages.length, 1);
  assert.equal(r.data.active, 0);
  assert.equal(r.data.allowed, true);
  r = await pgAction({ action: 'pg_list' }, db, U, respond, NOW + 32 * 86400000);
  assert.equal(r.data.pages.length, 0);
  // 沿用設定再開一頁: same settings, dates counted again from that day.
  r = await pgAction({ action: 'pg_create', again: id }, db, U, respond, NOW + 7 * 86400000);
  assert.equal(r.status, 200);
  assert.equal(r.data.page.from, '2026-12-21');
  assert.deepEqual(r.data.page.modules, ['events', 'stats']);
  assert.equal((await pgAction({ action: 'pg_create', again: id }, db, V, respond, NOW)).status, 404);
  // Delete: only one's own.
  await pgAction({ action: 'pg_delete', id }, db, V, respond, NOW);
  assert.equal(tables.pico_pg_pages[0].pg_deleted_at, undefined);
  r = await pgAction({ action: 'pg_delete', id }, db, U, respond, NOW);
  assert.equal(r.data.note, '已刪除');
  assert.equal((await pgAction({ action: 'pg_get', id }, db, U, respond, NOW)).status, 404);
  assert.equal((await pgAction({ action: 'pg_get', id: 'x' }, db, U, respond, NOW)).status, 400);
  // A deleted page cannot be reopened with 沿用設定.
  assert.equal((await pgAction({ action: 'pg_create', again: id }, db, U, respond, NOW + 8 * 86400000)).status, 404);
});

test('pg_create：24 小時內最多建立 PG_MAX_PER_DAY 頁，刪了又開也算', async () => {
  const tables = member();
  const db = fakeDb(tables);
  for (let i = 0; i < PG_MAX_PER_DAY; i++) {
    const r = await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, U, respond, NOW + i);
    assert.equal(r.status, 200);
    await pgAction({ action: 'pg_delete', id: r.data.page.id }, db, U, respond, NOW + i);
  }
  const r = await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, U, respond, NOW + 60000);
  assert.equal(r.status, 429);
  assert.equal(r.data.code, 'daily');
  // A day later there is room again.
  assert.equal((await pgAction({ action: 'pg_create', template: 'expense', modules: ['expense'], days: 1 }, db, U, respond, NOW + 25 * 3600000)).status, 200);
});

test('LINE 說「開一頁」「限時頁」會回限時頁卡片，按鈕開會員中心的限時頁', async () => {
  const { PG_WORDS, PG_URL, pgCard } = await import('../supabase/functions/_shared/aprico-secretary.ts');
  assert.deepEqual(PG_WORDS, ['開一頁', '做一頁', '限時頁']);
  assert.match(PG_URL, /member\.html\?tab=member&view=pg$/);
  assert.ok(JSON.stringify(pgCard()).includes(PG_URL));
});

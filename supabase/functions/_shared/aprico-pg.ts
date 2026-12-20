// 限時頁（程式代號 pg）: 會員中心 → 📄 限時頁. A member (or someone in the 3-day trial) opens a page
// that lives 1–5 days and shows the records or stats they picked, read live from pico_events every
// time it opens. The page row keeps only the settings; no AI is called, so the monthly allowance is
// untouched. Once a page expires it can only be opened again as a new page with the same settings;
// expired rows stay 30 days for that, then pico.pico_pg_cleanup() removes them.
// v1 is for the owner only: no share link (pg_share_token stays null).

type Respond = (data: unknown, status?: number) => Response;

export const PG_ACTIONS = ['pg_list', 'pg_create', 'pg_get', 'pg_delete'];
export const PG_MAX_ACTIVE = 3;
/** 24 小時內最多建立幾頁（含已刪除的），擋住「刪了又開」洗資料表。 */
export const PG_MAX_PER_DAY = 10;
export const PG_MAX_MODULES = 6;
export const PG_MAX_RANGE_DAYS = 31;
export const PG_KEEP_DAYS = 30;
export const PG_MODULES = ['countdown', 'events', 'todos', 'notes', 'expense', 'stats'] as const;
export const PG_COVERS = ['calendar', 'check', 'coin', 'star'] as const;
export const PG_RANGES = ['today', 'this_week', 'next_week', 'last7', 'custom'] as const;
export const PG_TEMPLATES: Record<string, { title: string; range: string; modules: string[]; cover: string }> = {
  week_events: { title: '本週行程', range: 'this_week', modules: ['countdown', 'events', 'stats'], cover: 'calendar' },
  todo_sprint: { title: '待辦衝刺', range: 'today', modules: ['todos', 'notes'], cover: 'check' },
  expense: { title: '記帳小結', range: 'this_week', modules: ['expense', 'stats'], cover: 'coin' },
  custom: { title: '我的限時頁', range: 'this_week', modules: ['events'], cover: 'star' },
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOUR = 3600 * 1000;
const DAY_MS = 24 * HOUR;
const PG_COLS =
  'pg_id,pg_title,pg_template,pg_modules,pg_range_kind,pg_range_from,pg_range_to,pg_days,pg_theme,pg_cover,pg_created_at,pg_expires_at';

/** Today's date in Taipei, YYYY-MM-DD. */
export const pgToday = (now: number) => new Date(now + 8 * HOUR).toISOString().slice(0, 10);
export const pgAddDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
const validDay = (d: unknown): d is string => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
const spanDays = (from: string, to: string) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS) + 1;

/** The dates a range kind covers, counted from `today` (weeks run Monday to Sunday). A string is the error. */
export function pgRange(kind: string, today: string, from?: unknown, to?: unknown): { from: string; to: string } | string {
  const weekday = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7; // Monday = 0
  if (kind === 'today') return { from: today, to: today };
  if (kind === 'this_week') return { from: pgAddDays(today, -weekday), to: pgAddDays(today, 6 - weekday) };
  if (kind === 'next_week') return { from: pgAddDays(today, 7 - weekday), to: pgAddDays(today, 13 - weekday) };
  if (kind === 'last7') return { from: pgAddDays(today, -6), to: today };
  if (kind !== 'custom') return '資料範圍不正確';
  if (!validDay(from) || !validDay(to)) return '請選開始和結束日期';
  if (to < from) return '結束日期要在開始日期之後';
  if (spanDays(from, to) > PG_MAX_RANGE_DAYS) return `資料範圍最長 ${PG_MAX_RANGE_DAYS} 天`;
  if (from < pgAddDays(today, -365) || to > pgAddDays(today, 365)) return '日期要在一年以內';
  return { from, to };
}

/** The page asked for, validated; a string is the error to show. */
export function pgClean(b: any, now: number) {
  const template = String(b?.template ?? '');
  const base = PG_TEMPLATES[template];
  if (!base) return '範本不正確';
  const title = String(b?.title ?? base.title).replace(/\s+/g, ' ').trim();
  if (!title) return '請填標題';
  if ([...title].length > 20) return '標題最多 20 個字';
  if (!Array.isArray(b?.modules) || !b.modules.length) return '至少選 1 個模組';
  const types = b.modules.map((m: any) => String(typeof m === 'string' ? m : m?.type ?? ''));
  if (types.length > PG_MAX_MODULES) return `最多選 ${PG_MAX_MODULES} 個模組`;
  if (types.some((t: string) => !(PG_MODULES as readonly string[]).includes(t))) return '模組不正確';
  if (new Set(types).size !== types.length) return '同一個模組只能放一次';
  const days = Number(b?.days);
  if (!Number.isInteger(days) || days < 1 || days > 5) return '期限要選 1 到 5 天';
  const cover = String(b?.cover ?? base.cover);
  if (!(PG_COVERS as readonly string[]).includes(cover)) return '封面不正確';
  const rangeKind = String(b?.range ?? base.range);
  const range = pgRange(rangeKind, pgToday(now), b?.from, b?.to);
  if (typeof range === 'string') return range;
  return { title, template, modules: types.map((type: string) => ({ type })), rangeKind, ...range, days, cover };
}

/** 到期時間 = 建立時間 + 天數 × 24 小時. */
export const pgExpiresAt = (createdMs: number, days: number) => new Date(createdMs + days * DAY_MS).toISOString();

/** What the page list and the page header show. */
export function pgPublic(row: any, now: number) {
  return {
    id: row.pg_id,
    title: row.pg_title,
    template: row.pg_template,
    modules: (row.pg_modules ?? []).map((m: any) => m.type),
    rangeKind: row.pg_range_kind,
    from: row.pg_range_from,
    to: row.pg_range_to,
    days: row.pg_days,
    cover: row.pg_cover,
    createdAt: row.pg_created_at,
    expiresAt: row.pg_expires_at,
    expired: Date.parse(row.pg_expires_at) <= now,
  };
}

type Ev = { id: number; kind: string; day: string | null; time: string; end_time?: string; title: string; location?: string; amount?: number | null; archived: boolean };
const byDayTime = (a: Ev, b: Ev) => String(a.day).localeCompare(String(b.day)) || (a.time || '99:99').localeCompare(b.time || '99:99') || a.id - b.id;
const slotOf = (time: string) => (!time ? 'allDay' : time < '12:00' ? 'morning' : time < '18:00' ? 'afternoon' : 'evening');

/** 統計卡: counts by kind for the range, the busiest day and when the 行程 fall. */
export function pgStats(rows: Ev[]) {
  const live = rows; // 庫存的也算「記過」
  const count = (k: string[]) => live.filter((r) => k.includes(r.kind)).length;
  const events = live.filter((r) => r.kind === 'event');
  const perDay = new Map<string, number>();
  for (const e of events) if (e.day) perDay.set(e.day, (perDay.get(e.day) ?? 0) + 1);
  let busiest: { day: string; count: number } | null = null;
  for (const [day, n] of [...perDay].sort((a, b) => a[0].localeCompare(b[0]))) if (!busiest || n > busiest.count) busiest = { day, count: n };
  const slots = { morning: 0, afternoon: 0, evening: 0, allDay: 0 };
  for (const e of events) slots[slotOf(e.time)]++;
  const byKind = { event: count(['event']), todo: count(['todo']), memo: count(['memo', 'remind']), expense: count(['expense']) };
  return { total: byKind.event + byKind.todo + byKind.memo + byKind.expense, byKind, busiest, slots };
}

/** The content of each picked module, in the page's order. */
export function pgModules(types: string[], rows: Ev[], open: Ev[], today: string) {
  const events = rows.filter((r) => r.kind === 'event' && !r.archived).sort(byDayTime);
  return types.map((type) => {
    if (type === 'countdown') {
      const next = events.find((e) => e.day && e.day >= today) ?? null;
      return { type, next: next && { title: next.title, day: next.day, time: next.time, daysLeft: spanDays(today, next.day!) - 1 } };
    }
    if (type === 'events')
      return { type, items: events.slice(0, 100).map((e) => ({ day: e.day, time: e.time, end: e.end_time ?? '', title: e.title, location: e.location ?? '' })) };
    if (type === 'todos') {
      const todos = open.filter((r) => r.kind === 'todo');
      return { type, items: todos.slice(0, 50).map((t) => ({ title: t.title, day: t.day })), more: Math.max(0, todos.length - 50), stashed: rows.filter((r) => r.kind === 'todo' && r.archived).length };
    }
    if (type === 'notes')
      return { type, items: open.filter((r) => r.kind === 'memo' || r.kind === 'remind').slice(0, 30).map((n) => ({ kind: n.kind, title: n.title, time: n.time })) };
    if (type === 'expense') {
      const items = rows.filter((r) => r.kind === 'expense' && !r.archived).sort(byDayTime);
      const perDay = new Map<string, number>();
      for (const x of items) perDay.set(String(x.day), (perDay.get(String(x.day)) ?? 0) + (Number(x.amount) || 0));
      return {
        type,
        total: items.reduce((s, x) => s + (Number(x.amount) || 0), 0),
        count: items.length,
        byDay: [...perDay].map(([day, total]) => ({ day, total })),
        items: items.slice(0, 100).map((x) => ({ day: x.day, title: x.title, amount: Number(x.amount) || 0 })),
      };
    }
    return { type, ...pgStats(rows) };
  });
}

/** 會員或試用期才能開新頁（已開的頁面照常看到到期為止）。 */
async function pgAllowed(db: any, subject: string, today: string, now: number) {
  const [{ data: subs }, { data: user }] = await Promise.all([
    db.from('line_oa_kit_subscriptions').select('status').eq('line_subject', subject).eq('status', 'active').gte('paid_until', today).limit(1),
    db.from('pico_users').select('trial_until').eq('line_user_id', subject).limit(1).maybeSingle(),
  ]);
  return (subs?.length ?? 0) > 0 || (!!user?.trial_until && Date.parse(user.trial_until) > now);
}

async function pgList(db: any, subject: string, respond: Respond, now: number, note = '') {
  const since = new Date(now - PG_KEEP_DAYS * DAY_MS).toISOString();
  const [{ data, error }, allowed] = await Promise.all([
    db
      .from('pico_pg_pages')
      .select(PG_COLS)
      .eq('line_user_id', subject)
      .is('pg_deleted_at', null)
      .gt('pg_expires_at', since)
      .order('pg_created_at', { ascending: false })
      .limit(20),
    pgAllowed(db, subject, pgToday(now), now),
  ]);
  if (error) return respond({ error: '暫時無法讀取，請稍後再試' }, 503);
  const pages = (data ?? []).map((r: any) => pgPublic(r, now));
  return respond({ pages, active: pages.filter((p: any) => !p.expired).length, max: PG_MAX_ACTIVE, allowed, ...(note ? { note } : {}) });
}

export async function pgAction(b: any, db: any, subject: string, respond: Respond, now = Date.now()) {
  const today = pgToday(now);
  const id = Number(b?.id);
  const goodId = Number.isSafeInteger(id) && id > 0;
  if (b.action === 'pg_list') return pgList(db, subject, respond, now);

  if (b.action === 'pg_delete') {
    if (!goodId) return respond({ error: '資料格式不正確' }, 400);
    const { error } = await db
      .from('pico_pg_pages')
      .update({ pg_deleted_at: new Date(now).toISOString() })
      .eq('pg_id', id)
      .eq('line_user_id', subject)
      .is('pg_deleted_at', null);
    if (error) return respond({ error: '暫時無法刪除，請稍後再試' }, 503);
    return pgList(db, subject, respond, now, '已刪除');
  }

  if (b.action === 'pg_create') {
    // 「沿用設定再開一頁」: the old page's settings, its dates counted again from today.
    let ask = b;
    if (b.again !== undefined) {
      const again = Number(b.again);
      if (!Number.isSafeInteger(again) || again < 1) return respond({ error: '資料格式不正確' }, 400);
      const { data: old } = await db
        .from('pico_pg_pages')
        .select(PG_COLS)
        .eq('pg_id', again)
        .eq('line_user_id', subject)
        .is('pg_deleted_at', null) // 刪掉的頁不能再拿來沿用
        .limit(1)
        .maybeSingle();
      if (!old) return respond({ error: '找不到這一頁' }, 404);
      const span = spanDays(old.pg_range_from, old.pg_range_to);
      ask = {
        template: old.pg_template,
        title: old.pg_title,
        modules: (old.pg_modules ?? []).map((m: any) => m.type),
        days: old.pg_days,
        cover: old.pg_cover,
        range: old.pg_range_kind,
        from: today,
        to: pgAddDays(today, span - 1),
      };
    }
    const page = pgClean(ask, now);
    if (typeof page === 'string') return respond({ error: page }, 400);
    if (!(await pgAllowed(db, subject, today, now))) return respond({ error: '限時頁是會員與試用期的功能，加入會員後就能開。', code: 'not_member' }, 403);
    const { data: live, error: countError } = await db
      .from('pico_pg_pages')
      .select('pg_id')
      .eq('line_user_id', subject)
      .is('pg_deleted_at', null)
      .gt('pg_expires_at', new Date(now).toISOString());
    if (countError) return respond({ error: '暫時無法建立，請稍後再試' }, 503);
    if ((live?.length ?? 0) >= PG_MAX_ACTIVE) return respond({ error: `同時最多 ${PG_MAX_ACTIVE} 頁，先刪掉一頁或等它到期。`, code: 'full' }, 409);
    const { data: recent, error: recentError } = await db
      .from('pico_pg_pages')
      .select('pg_id')
      .eq('line_user_id', subject)
      .gt('pg_created_at', new Date(now - DAY_MS).toISOString())
      .limit(PG_MAX_PER_DAY + 1);
    if (recentError) return respond({ error: '暫時無法建立，請稍後再試' }, 503);
    if ((recent?.length ?? 0) >= PG_MAX_PER_DAY) return respond({ error: `24 小時內最多開 ${PG_MAX_PER_DAY} 頁，明天再試。`, code: 'daily' }, 429);
    const { data, error } = await db
      .from('pico_pg_pages')
      .insert({
        line_user_id: subject,
        pg_title: page.title,
        pg_template: page.template,
        pg_modules: page.modules,
        pg_range_kind: page.rangeKind,
        pg_range_from: page.from,
        pg_range_to: page.to,
        pg_days: page.days,
        pg_cover: page.cover,
        pg_created_at: new Date(now).toISOString(),
        pg_expires_at: pgExpiresAt(now, page.days),
      })
      .select(PG_COLS);
    if (error || !data?.length) return respond({ error: '暫時無法建立，請稍後再試' }, 503);
    return respond({ page: pgPublic(data[0], now) });
  }

  if (b.action === 'pg_get') {
    if (!goodId) return respond({ error: '資料格式不正確' }, 400);
    const { data: row, error } = await db
      .from('pico_pg_pages')
      .select(PG_COLS)
      .eq('pg_id', id)
      .eq('line_user_id', subject)
      .is('pg_deleted_at', null)
      .limit(1)
      .maybeSingle();
    if (error) return respond({ error: '暫時無法讀取，請稍後再試' }, 503);
    if (!row) return respond({ error: '找不到這一頁，可能已經刪除了' }, 404);
    const page = pgPublic(row, now);
    if (page.expired) return respond({ page, modules: null });
    const types: string[] = page.modules;
    const needOpen = types.includes('todos') || types.includes('notes');
    const [{ data: rows, error: e1 }, { data: open, error: e2 }] = await Promise.all([
      db
        .from('pico_events')
        .select('id,kind,day,time,end_time,title,location,amount,archived')
        .eq('line_user_id', subject)
        .gte('day', page.from)
        .lte('day', page.to)
        .order('day', { ascending: true })
        .limit(500),
      needOpen
        ? db
            .from('pico_events')
            .select('id,kind,day,time,title,archived')
            .eq('line_user_id', subject)
            .in('kind', ['todo', 'memo', 'remind'])
            .eq('archived', false)
            .order('id', { ascending: false })
            .limit(100)
        : { data: [], error: null },
    ]);
    if (e1 || e2) return respond({ error: '暫時無法讀取，請稍後再試' }, 503);
    return respond({ page, today, readAt: new Date(now).toISOString(), modules: pgModules(types, rows ?? [], open ?? [], today) });
  }
  return respond({ error: '不支援的操作' }, 400);
}

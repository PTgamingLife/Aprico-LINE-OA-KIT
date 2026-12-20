import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evdAgain, evdCheck, evdFill, evdKey, evdNote, evdRemember, evdSame, evdSplit } from '../supabase/functions/_shared/aprico-evd.ts';
import { evdSeen } from '../supabase/functions/_shared/aprico-sec-group-digest.ts';
import { shareAction } from '../supabase/functions/_shared/aprico-sec-share.ts';

const A = 'U' + 'a'.repeat(32);
const B = 'U' + 'b'.repeat(32);
const G = 'C' + 'd'.repeat(32);
const NOW = Date.parse('2026-12-20T08:00:00Z');
const ev = (title: string, time = '16:00', extra: any = {}) => ({ kind: 'event', day: '2026-12-20', time, title, ...extra });

// Tables are arrays; filters are applied for real.
function fakeDb(tables: Record<string, any[]>) {
  let nextId = 1000;
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select',
      patch: any = null;
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      insert: async (v: any[]) => (tables[table].push(...v.map((r) => ({ id: nextId++, archived: false, ...r }))), { error: null }),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok: any) => {
        const hit = rows();
        if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
        return ok({ data: hit, error: null });
      },
    };
    return q;
  };
  return { from, rpc: async () => ({ data: null }) };
}

test('evd: the 12/20 movie written four ways is one 行程', () => {
  const self = ev('公益電影 @西門國賓大戲院 （16:00）');
  const g1 = ev('公益電影-復仇者聯盟', '16:00', { location: '西門國賓大戲院' });
  const g3 = ev('公益電影：復仇者聯盟（入場）', '16:00', { location: '西門國賓大戲院' });
  assert.equal(evdKey(self.title), '公益電影西門國賓大戲院');
  assert.ok(evdSame(self, g1));
  assert.ok(evdSame(g1, g1));
  assert.ok(evdSame(g1, g3));
  assert.ok(evdSame(self, g3));
  assert.ok(evdSame(ev('和賴般姐上耳穴講座', '14:00'), ev('帶賴般姐去耳穴講座', '14:00')));
  assert.ok(evdSame(ev('看牙醫', '09:00'), ev('看牙醫', '09:00')));
  assert.ok(evdSame(ev('右腦經濟 @台北車站5樓會議廳 （14:00-16:00）', '14:00'), ev('右腦經濟', '14:00')));
});

test('evd: different times, days or things stay separate', () => {
  assert.equal(evdSame(ev('公益電影', '16:00'), ev('公益電影', '19:00')), false);
  assert.equal(evdSame(ev('公益電影'), { ...ev('公益電影'), day: '2026-12-21' }), false);
  assert.equal(evdSame(ev('開會', '10:00'), ev('聚餐', '10:00')), false);
  assert.equal(evdSame(ev('團隊會議', '10:00'), ev('團隊午餐', '10:00')), false);
  assert.equal(evdSame(ev('週日電影聚會（YUX裕翔+2確定參加）', ''), ev('公益電影-復仇者聯盟')), false); // 整日 vs 16:00
  assert.equal(evdSame(ev('會議', '10:00', { location: '騰訊會議' }), ev('讀書會', '10:00')), false);
  // 沒有時間的只比標題，要更像
  assert.ok(evdSame(ev('週日電影聚會', ''), ev('週日電影聚會（確定參加）', '')));
  assert.equal(evdSame(ev('聚會', ''), ev('家庭聚會', '')), false);
  assert.ok(evdSame(ev('上午帶媽媽看醫生', ''), ev('帶媽媽看醫生', '')));
  assert.ok(evdSame(ev('ESPRING （示範：盧瑩(淨水器示範；汙染危機：晨雄；H/C: 曉琪/柏廷哥）', ''), ev('ESPRING （示範: 盧瑩(淨水器示範；汗染危機：晨維；H/C: 曉琪/柏廷哥）', '')));
  assert.equal(evdSame(ev('醒獅團(APEX) （主題: 重塑領導力；耳穴專業班 (早上)；健康專業班 (下午)；H/C 運昇哥/韋老師）', ''), ev('耳穴專業班 (早上)', '')), false);
  assert.equal(evdSame(ev('耳穴專業班 （早上）', ''), ev('健康專業班 （下午）', '')), false);
});

test('evd: split keeps new ones, todos and memos, and drops repeats inside one batch', () => {
  const have = [{ id: 1, ...ev('公益電影 @西門國賓大戲院 （16:00）') }];
  const rows = [ev('公益電影-復仇者聯盟'), ev('北投讀書會', '12:00'), ev('北投讀書會', '12:00'), { kind: 'todo', day: '2026-12-20', title: '公益電影' }];
  const { keep, dup } = evdSplit(have, rows);
  assert.deepEqual(keep.map((r) => r.title), ['北投讀書會', '公益電影']);
  assert.equal(dup.length, 2);
  assert.equal(dup[0].hit.id, 1);
  assert.match(evdNote(dup), /已經有了[\s\S]*還是要新增/);
  assert.doesNotMatch(evdNote(dup, false), /還是要新增/);
});

test('evd: check reads only this person\'s open 行程; fill adds a missing place, never the title', async () => {
  const tables: any = {
    pico_events: [
      { id: 1, line_user_id: A, kind: 'event', day: '2026-12-20', time: '16:00', end_time: '', title: '公益電影 @西門國賓大戲院', location: '', archived: false },
      { id: 2, line_user_id: B, kind: 'event', day: '2026-12-20', time: '12:00', end_time: '', title: '北投讀書會', location: '', archived: false },
      { id: 3, line_user_id: A, kind: 'event', day: '2026-12-20', time: '09:00', end_time: '', title: '看牙醫', location: '', archived: true },
    ],
  };
  const db = fakeDb(tables);
  const { keep, dup } = await evdCheck(db, A, [ev('公益電影-復仇者聯盟', '16:00', { end_time: '18:30', location: '西門國賓大戲院' }), ev('北投讀書會', '12:00'), ev('看牙醫', '09:00')]);
  assert.deepEqual(keep.map((r) => r.title), ['北投讀書會', '看牙醫']); // B's and archived rows don't count
  await evdFill(db, A, dup);
  assert.equal(tables.pico_events[0].location, '西門國賓大戲院');
  assert.equal(tables.pico_events[0].end_time, '18:30');
  assert.equal(tables.pico_events[0].title, '公益電影 @西門國賓大戲院');
});

test('evd: 「還是要新增」 saves what was skipped, once, within 24 hours', async () => {
  const tables: any = { pico_users: [{ line_user_id: A }, { line_user_id: B }], pico_events: [] };
  const db = fakeDb(tables);
  assert.equal(await evdAgain(db, A, NOW), '現在沒有被略過的行程。');
  await evdRemember(db, A, [{ row: ev('看牙醫', '09:00'), hit: ev('看牙醫', '09:00') }], NOW);
  assert.equal(await evdAgain(db, B, NOW), '現在沒有被略過的行程。');
  assert.match(await evdAgain(db, A, NOW + 3600000), /另外存了 1 筆/);
  assert.equal(tables.pico_events.length, 1);
  assert.equal(tables.pico_events[0].line_user_id, A);
  assert.equal(await evdAgain(db, A, NOW + 3600000), '現在沒有被略過的行程。');
  await evdRemember(db, A, [{ row: ev('看牙醫', '09:00'), hit: ev('看牙醫', '09:00') }], NOW);
  assert.equal(await evdAgain(db, A, NOW + 25 * 3600000), '現在沒有被略過的行程。');
});

test('evd: 群組整理 does not send again what is on the calendar or already in 收到的訊息', async () => {
  const tables: any = {
    pico_events: [{ id: 1, line_user_id: A, kind: 'event', day: '2026-12-20', time: '16:00', title: '公益電影 @西門國賓大戲院', archived: false }],
    pico_inbox: [
      { id: 5, from_user: G, to_user: A, kind: 'event', day: '2026-12-24', time: '', title: '平安夜家聚料理會', status: 'declined', created_at: '2026-12-18T14:00:00Z' },
      { id: 6, from_user: 'C' + 'e'.repeat(32), to_user: A, kind: 'event', day: '2026-12-22', time: '12:00', title: '北投健康讀書會', status: 'pending', created_at: '2026-12-18T14:00:00Z' },
    ],
  };
  const m: any = { id: 1, group_id: G, line_user_id: A, name: '', features: { calendar: true }, tally: '', keep7: false, digested_at: '' };
  const { keep } = await evdSeen(fakeDb(tables), m, [ev('公益電影-復仇者聯盟'), { ...ev('平安夜家聚料理會', ''), day: '2026-12-24' }, { ...ev('北投健康讀書會', '12:00'), day: '2026-12-22' }, { kind: 'todo', day: null, title: '帶票' }], NOW);
  // 另一個群組送過的不算這個群組的
  assert.deepEqual(keep.map((r: any) => r.title), ['北投健康讀書會', '帶票']);
});

test('evd: agreeing to a 收到的訊息 行程 you already have adds no second one', async () => {
  const tables: any = {
    pico_users: [{ line_user_id: A }],
    pico_links: [],
    pico_groups: [{ group_id: G, name: '513教室小組-1' }],
    pico_group_members: [{ group_id: G, line_user_id: A }],
    pico_events: [{ id: 1, line_user_id: A, kind: 'event', day: '2026-12-20', time: '16:00', end_time: '', title: '公益電影-復仇者聯盟', location: '', archived: false }],
    pico_inbox: [
      { id: 9, from_user: G, to_user: A, kind: 'event', day: '2026-12-20', time: '16:00', end_time: '', location: '西門國賓大戲院', title: '公益電影：復仇者聯盟（入場）', status: 'pending', created_at: '2026-12-19T14:00:00Z' },
      { id: 10, from_user: G, to_user: A, kind: 'event', day: '2026-12-22', time: '12:00', end_time: '', location: '', title: '北投健康讀書會', status: 'pending', created_at: '2026-12-19T14:00:00Z' },
    ],
  };
  const respond = (data: unknown, status = 200) => Response.json(data, { status });
  const r = await shareAction({ action: 'sec_inbox_decide', ids: [9, 10], accept: true }, fakeDb(tables), A, '', respond, NOW);
  assert.equal(r.status, 200);
  const mine = tables.pico_events.filter((e: any) => e.line_user_id === A);
  assert.deepEqual(mine.map((e: any) => e.title), ['公益電影-復仇者聯盟', '北投健康讀書會']);
  assert.equal(mine[0].location, '西門國賓大戲院');
  assert.deepEqual(tables.pico_inbox.map((x: any) => x.status), ['accepted', 'accepted']);
});

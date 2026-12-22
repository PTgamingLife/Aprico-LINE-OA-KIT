import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyShare, askShare, inboxNews, sendShare, SHARE_PREFIX, shareAction } from '../supabase/functions/_shared/aprico-sec-share.ts';
import { picoShareRpc } from './pico-share-fake.ts';

const A = 'U' + 'a'.repeat(32);
const B = 'U' + 'b'.repeat(32);
const C = 'U' + 'c'.repeat(32);
const respond = (data: unknown, status = 200) => Response.json(data, { status });
const NOW = Date.parse('2026-12-05T04:00:00Z');
// A fake database: tables are arrays and filters are applied for real.
// `me`: the JWT's user for the share functions (null = server).
function fakeDb(tables: Record<string, any[]>, take: () => any, me: string | null = null) {
  const fns = picoShareRpc(tables, me, { now: NOW });
  const calls: any[] = [];
  let nextId = 100;
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select',
      patch: any = null,
      head = false;
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: (_c?: string, o?: any) => ((head = !!o?.head), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      delete: () => ((mode = 'delete'), q),
      insert: async (v: any[]) => (tables[table].push(...v.map((r) => ({ id: nextId++, weight: 1, created_at: '2026-12-05T03:00:00.000Z', ...r }))), { error: null }),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok: any) => {
        const hit = rows();
        if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
        if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
        return ok({ data: head ? null : hit, count: hit.length, error: null });
      },
    };
    return q;
  };
  const rpc = async (name: string, args: any) => {
    calls.push([name, args]);
    const done = await fns(name, args);
    if (done) return done;
    if (name === 'pico_take') return { data: take() };
    if (name === 'pico_user') {
      if (!tables.pico_users.some((u) => u.line_user_id === args.p_user)) tables.pico_users.push({ line_user_id: args.p_user, settings: {} });
      return { data: tables.pico_users.find((u) => u.line_user_id === args.p_user) };
    }
    return { data: null };
  };
  return { db: { from, rpc }, calls };
}

function world(paid = [A, B]) {
  const tables: Record<string, any[]> = {
    line_oa_kit_subscriptions: paid.map((s) => ({ line_subject: s, status: 'active', paid_until: '2027-01-01' })),
    pico_users: [{ line_user_id: A, ref_code: 'AAAA' }, { line_user_id: B, ref_code: 'BBBB' }, { line_user_id: C, ref_code: 'CCCC' }],
    pico_links: [],
    pico_inbox: [],
    pico_events: [
      { id: 1, line_user_id: A, kind: 'event', day: '2026-12-19', time: '10:00', title: '開會', archived: false },
      { id: 2, line_user_id: A, kind: 'event', day: '2026-12-19', time: '19:00', title: '聚餐', archived: false },
      { id: 3, line_user_id: A, kind: 'event', day: '2026-12-20', time: '', title: '別天', archived: false },
    ],
  };
  const { db } = fakeDb(tables, () => null);
  const dbFor = (who: string) => fakeDb(tables, () => null, who).db;
  const act = async (who: string, b: any, name = '') => {
    const r = await shareAction(b, dbFor(who), who, name, respond, NOW);
    return { status: r.status, body: await r.json() };
  };
  return { tables, db, dbFor, act };
}

test('串接: by 會員碼, the other side agrees, then both ways with their own names', async () => {
  const { tables, act } = world();
  assert.equal((await act(A, { action: 'sec_link_add', code: 'apr-bbbb', nickname: '小張' }, '小華')).status, 200);
  assert.equal((await act(A, { action: 'sec_link_add', code: 'APR-BBBB', nickname: '張' })).status, 409); // already
  const inv = await act(B, { action: 'sec_inbox' });
  assert.deepEqual(inv.body.invites.map((l: any) => [l.status, l.name]), [['received', '小華']]);
  const id = inv.body.invites[0].id;
  const ok = await act(B, { action: 'sec_link_accept', id, nickname: '小華' });
  assert.deepEqual(ok.body.links.map((l: any) => [l.status, l.name]), [['active', '小華']]);
  assert.deepEqual(tables.pico_links.map((l) => l.status), ['active', 'active']);
  // Removing on one side removes both.
  const mine = (await act(A, { action: 'sec_links' })).body.links[0];
  await act(A, { action: 'sec_link_remove', id: mine.id });
  assert.equal(tables.pico_links.length, 0);
});

test('串接 is for members on both sides; a wrong code or one\'s own is refused', async () => {
  const { act } = world([A]);
  assert.equal((await act(A, { action: 'sec_link_add', code: 'APR-CCCC', nickname: '小明' })).status, 403);
  assert.equal((await act(A, { action: 'sec_link_add', code: 'APR-ZZZZ', nickname: '小明' })).status, 404);
  assert.equal((await act(A, { action: 'sec_link_add', code: 'APR-AAAA', nickname: '我' })).status, 400);
  assert.equal((await act(C, { action: 'sec_link_add', code: 'APR-AAAA', nickname: '小華' })).status, 403);
});

test('皮可 sends to a linked friend; it waits in 收到的訊息 until they agree', async () => {
  const { tables, db, dbFor, act } = world();
  await act(A, { action: 'sec_link_add', code: 'APR-BBBB', nickname: '小張' }, '小華');
  // Not agreed yet: 皮可 cannot send.
  assert.match(await sendShare(dbFor(A), A, { to: '小張', what: 'todo', day: '', time: '', title: '幫我買個雞腿便當' }, NOW), /還沒有串接/);
  const inv = (await act(B, { action: 'sec_inbox' })).body.invites[0];
  await act(B, { action: 'sec_link_accept', id: inv.id, nickname: '小華' });
  assert.match(await sendShare(dbFor(A), A, { to: '小明', what: 'todo', day: '', time: '', title: 'x' }, NOW), /要傳給誰.*小張/);
  assert.match(await sendShare(dbFor(A), A, { to: '小張', what: 'copy_day', day: '2026-12-19', time: '', title: '' }, NOW), /2 筆行程傳給小張/);
  assert.match(await sendShare(dbFor(A), A, { to: '小張', what: 'event', day: '2026-12-11', time: '', title: '一起去看電影' }, NOW), /1 筆行程/);
  assert.match(await sendShare(dbFor(A), A, { to: '張', what: 'todo', day: '', time: '', title: '幫我買個雞腿便當' }, NOW), /1 筆待辦傳給小張/);
  assert.equal(tables.pico_inbox.length, 4);
  // Nothing is in B's own records before they agree.
  assert.equal(tables.pico_events.filter((e) => e.line_user_id === B).length, 0);
  const got = (await act(B, { action: 'sec_inbox' })).body.received;
  assert.deepEqual(got.map((r: any) => [r.who, r.kind, r.status]).sort(), [['小華', 'event', 'pending'], ['小華', 'event', 'pending'], ['小華', 'event', 'pending'], ['小華', 'todo', 'pending']]);
  const todo = got.find((r: any) => r.kind === 'todo');
  const ev = got.filter((r: any) => r.kind === 'event').map((r: any) => r.id);
  await act(B, { action: 'sec_inbox_decide', ids: ev, accept: true });
  await act(B, { action: 'sec_inbox_decide', ids: [todo.id], accept: false });
  const mineB = tables.pico_events.filter((e) => e.line_user_id === B);
  assert.deepEqual(mineB.map((e) => [e.day, e.time, e.title, e.source_kind, e.source_name]).sort(), [['2026-12-11', '', '一起去看電影', 'friend', '小華'], ['2026-12-19', '10:00', '開會', 'friend', '小華'], ['2026-12-19', '19:00', '聚餐', 'friend', '小華']]);
  // The morning reminder tells A about the answers once; the page shows them too.
  const news = await inboxNews(db, [A, B], NOW);
  assert.match(news.get(A)!, /4 則已回覆（3 則同意）/);
  assert.equal(news.has(B), false);
  assert.equal((await inboxNews(db, [A], NOW)).size, 0);
  // A deciding someone else's items does nothing.
  assert.equal((await act(A, { action: 'sec_inbox_decide', ids: [todo.id], accept: true })).body.received.length, 0);
  const sent = (await act(A, { action: 'sec_inbox' })).body.sent;
  assert.deepEqual(sent.map((r: any) => r.status).sort(), ['accepted', 'accepted', 'accepted', 'declined']);
});

test('收到的訊息: a waiting item older than 7 days expires and cannot be accepted', async () => {
  const { tables, act } = world();
  tables.pico_inbox.push({ id: 9, from_user: A, to_user: B, kind: 'memo', day: null, time: '', title: '舊的', status: 'pending', created_at: '2026-11-20T00:00:00Z' });
  const got = (await act(B, { action: 'sec_inbox' })).body.received;
  assert.equal(got[0].status, 'expired');
  await act(B, { action: 'sec_inbox_decide', ids: [9], accept: true });
  assert.equal(tables.pico_events.filter((e) => e.line_user_id === B).length, 0);
});

test('皮可 傳給朋友: only a confirmation card first; 確認傳送 sends, 取消 or an old card does not', async () => {
  const { tables, dbFor, act } = world();
  await act(A, { action: 'sec_link_add', code: 'APR-BBBB', nickname: '小張' }, '小華');
  const inv = (await act(B, { action: 'sec_inbox' })).body.invites[0];
  await act(B, { action: 'sec_link_accept', id: inv.id, nickname: '小華' });
  // Asking only shows the card: nothing is in the friend's inbox yet.
  const card: any = await askShare(dbFor(A), A, { to: '小張', what: 'copy_day', day: '2026-12-19', time: '', title: '' }, NOW);
  assert.equal(card.type, 'flex');
  assert.match(card.altText, /2 筆行程傳給小張/);
  assert.match(JSON.stringify(card.contents.body), /開會.*聚餐/);
  assert.equal(tables.pico_inbox.length, 0);
  const [cancel, ok] = card.contents.footer.contents.map((b: any) => b.action.data);
  assert.ok(ok.startsWith(SHARE_PREFIX) && ok.length <= 300);
  assert.match(await applyShare(dbFor(A), A, cancel, NOW), /不傳了/);
  assert.equal(tables.pico_inbox.length, 0);
  // An old card does nothing.
  assert.match(await applyShare(dbFor(A), A, ok, NOW + 31 * 60000), /過期/);
  assert.equal(tables.pico_inbox.length, 0);
  // 確認傳送 sends to that friend, rows read again.
  assert.match(await applyShare(dbFor(A), A, ok, NOW + 60000), /2 筆行程傳給小張/);
  assert.equal(tables.pico_inbox.length, 2);
  // A card naming someone who is not a linked friend sends nothing.
  const forged = SHARE_PREFIX + JSON.stringify({ f: 'U' + 'c'.repeat(32), w: 'todo', d: '', t: '', n: 'x', x: Math.floor(NOW / 60000) + 30 });
  assert.match(await applyShare(dbFor(A), A, forged, NOW), /沒有串接/);
  assert.equal(tables.pico_inbox.length, 2);
  // An unclear name gets a question, not a card.
  const who: any = await askShare(dbFor(A), A, { to: '小明', what: 'todo', day: '', time: '', title: 'x' }, NOW);
  assert.equal(who.type, 'text');
  assert.match(who.text, /要傳給誰.*小張/);
});

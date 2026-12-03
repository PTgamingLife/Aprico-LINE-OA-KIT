import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_RE,
  connectCode,
  connectGateway,
  oawConnect,
} from '../supabase/functions/_shared/oaw-connect.ts';
import { runtimeKeyDigest } from '../supabase/functions/_shared/runtime-ai.ts';

const owner = 'U' + 'b'.repeat(32);
const projectId = '11111111-1111-4111-8111-111111111111';

function fakeDb({ paid = true, claimRows = [] as any[], outwardId = null as string | null } = {}) {
  const log: any[] = [];
  const q = (table: string) => {
    const call: any = { table, filters: [] };
    log.push(call);
    const chain: any = {
      select: (cols: string) => ((call.select = cols), chain),
      insert: async (row: any) => ((call.insert = row), { error: null }),
      upsert: async (row: any) => ((call.upsert = row), { error: null }),
      update: (row: any) => ((call.update = row), chain),
      eq: (c: string, v: any) => (call.filters.push(['eq', c, v]), chain),
      is: (c: string, v: any) => (call.filters.push(['is', c, v]), chain),
      gt: (c: string, v: any) => (call.filters.push(['gt', c, v]), chain),
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({
        data: table === 'line_oa_kit_navigator' ? (outwardId ? { project_id: outwardId } : null) : { id: projectId },
      }),
      then: (resolve: any) =>
        resolve(
          call.select && call.update
            ? { data: claimRows, error: null }
            : table === 'line_oa_kit_designs'
              ? { data: [{ id: outwardId }, { id: projectId }].filter((p) => p.id), error: null }
              : { data: null, error: null },
        ),
    };
    return chain;
  };
  return {
    log,
    from: q,
    rpc: async () => ({ data: { paid } }),
  };
}

const ask = (text = '連接我的OA') => ({
  type: 'message',
  replyToken: 'r',
  source: { type: 'user', userId: owner },
  message: { type: 'text', text },
});

test('codes use an unambiguous 10-letter alphabet', () => {
  for (let i = 0; i < 50; i++) assert.match(connectCode(), CODE_RE);
});

test('asking in the Aprico OA stores only the digest and replies with a share link', async () => {
  const db = fakeDb(),
    replies: any[] = [];
  const handled = await connectGateway(ask(), {
    authenticated: true,
    db,
    reply: async (_t, m) => replies.push(...m),
  });
  assert.equal(handled, true);
  const row = db.log.find((c) => c.table === 'line_oa_kit_connect_codes').insert;
  assert.match(row.code_digest, /^[a-f0-9]{64}$/);
  assert.equal(row.project_id, projectId);
  const uri = replies[0].contents.footer.contents[0].action.uri;
  const code = decodeURIComponent(uri.split('?')[1]).replace('連接 ', '');
  assert.match(code, CODE_RE);
  assert.equal(await runtimeKeyDigest(code), row.code_digest);
});

test('unpaid owners get the subscription pitch and no code', async () => {
  const db = fakeDb({ paid: false }),
    replies: any[] = [];
  await connectGateway(ask(), {
    authenticated: true,
    db,
    reply: async (_t, m) => replies.push(...m),
  });
  assert.match(replies[0].altText, /尚未訂閱/);
  assert.ok(!db.log.some((c) => c.table === 'line_oa_kit_connect_codes'));
});

test('other messages and unauthenticated events pass through', async () => {
  const reply = async () => assert.fail('must not reply');
  assert.equal(
    await connectGateway(ask('你好'), { authenticated: true, db: fakeDb(), reply }),
    false,
  );
  assert.equal(await connectGateway(ask(), { authenticated: false, db: fakeDb(), reply }), false);
});

const claim = (code: string) =>
  new Request('https://x/functions/v1/line-oa-kit-runtime-ai/connect', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });

test('a valid code is claimed once for a key and the owner is notified', async () => {
  const db = fakeDb({ claimRows: [{ line_subject: owner, project_id: projectId }] }),
    pushed: any[] = [];
  const res = await oawConnect(claim('abcdefghjk'), db, async (to, m) => pushed.push([to, m]));
  assert.equal(res.status, 200);
  assert.match((await res.json()).key, /^aprico_[a-f0-9]{64}$/);
  const update = db.log.find((c) => c.table === 'line_oa_kit_connect_codes');
  assert.deepEqual(
    update.filters.map((f: any) => f[1]),
    ['code_digest', 'used_at', 'expires_at'],
  );
  assert.equal(pushed[0][0], owner);
  const cards = pushed[0][1];
  assert.equal(cards.at(-1).contents.footer.contents[0].action.data, 'oaw-revoke:' + projectId);
  // A friend of the Aprico secretary: its reminders go off once, and they are told how to turn them back on.
  assert.match(cards[0].altText, /Aprico 的提醒已關閉/);
  const mute = db.log.find((c) => c.table === 'line_oa_kit_sec_users' && c.update);
  assert.deepEqual([mute.update.settings.remind, mute.update.settings.moved, mute.update.settings.here], [false, true, false]);
});

test('connecting again does not turn the reminders off a second time', async () => {
  const db = fakeDb({ claimRows: [{ line_subject: owner, project_id: projectId }] }),
    pushed: any[] = [];
  const from = db.from;
  (db as any).from = (table: string) => {
    const c = from(table);
    if (table === 'line_oa_kit_sec_users') c.maybeSingle = async () => ({ data: { settings: { remind: true, moved: true } } });
    return c;
  };
  await oawConnect(claim('abcdefghjk'), db, async (to, m) => pushed.push([to, m]));
  assert.equal(pushed[0][1].length, 1);
  assert.ok(!db.log.some((c) => c.table === 'line_oa_kit_sec_users' && c.update));
});

test('unknown, used or malformed codes get no key', async () => {
  assert.equal((await oawConnect(claim('ABCDEFGHJK'), fakeDb(), async () => {})).status, 404);
  assert.equal((await oawConnect(claim('short'), fakeDb(), async () => {})).status, 400);
});

test('「連接我的事業OA」 connects the outward account; 「連接我的OA」 keeps to the secretary account', async () => {
  const outwardId = '22222222-2222-4222-8222-222222222222';
  const run = async (text: string, db: any) => {
    const replies: any[] = [];
    await connectGateway(ask(text), { authenticated: true, db, reply: async (_t, m) => replies.push(...m) });
    return { replies, row: db.log.find((c: any) => c.table === 'line_oa_kit_connect_codes')?.insert };
  };
  const out = await run('連接我的事業OA', fakeDb({ outwardId }));
  // The earlier wording still works.
  assert.equal((await run('連接我的對外OA', fakeDb({ outwardId }))).row.project_id, outwardId);
  assert.equal(out.row.project_id, outwardId);
  assert.match(out.replies[0].altText, /事業官方帳號/);
  // The outward account was saved last, yet the plain word still means the secretary account.
  assert.equal((await run('連接我的OA', fakeDb({ outwardId }))).row.project_id, projectId);
  const none = await run('連接我的事業OA', fakeDb());
  assert.equal(none.row, undefined);
  assert.match(none.replies[0].altText, /還沒有事業官方帳號/);
});

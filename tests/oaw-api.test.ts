import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oawApi, validOawConfig, cleanDigest } from '../supabase/functions/_shared/oaw-api.ts';
import { runtimeKeyDigest } from '../supabase/functions/_shared/runtime-ai.ts';

const key = 'aprico_' + 'a'.repeat(64);
const projectId = '11111111-1111-4111-8111-111111111111';
const owner = 'U' + 'b'.repeat(32);
const cell = (label = '', action = 'message', content = '') => ({
  label,
  action,
  content,
  format: 'text',
});
const config = {
  oaName: '測試',
  grid: 4,
  theme: 0,
  cells: [
    cell('關於我們', 'message', '介紹'),
    cell(),
    cell(),
    cell(),
    cell(),
    cell(),
    cell(),
    cell(),
  ],
  welcome: '歡迎',
  failure: '稍後回覆',
  secretary: false,
};

function fixture(paidRows: unknown[] = [], locked = false, outward = false, plan = '') {
  const calls: any[] = [];
  const db = {
    from(table: string) {
      const q: any = {
        select: () => q,
        eq: () => q,
        is: () => q,
        neq: () => q,
        or: () => q,
        order: () => q,
        limit: async () => ({ data: table === 'line_oa_kit_payments' ? paidRows : [] }),
        maybeSingle: async () => ({
          data:
            table === 'line_oa_kit_navigator'
              ? outward
                ? { project_id: projectId, source: 'plan' }
                : null
              : table === 'line_oa_kit_owner_locks'
                ? locked
                  ? { project_id: projectId }
                  : null
                : { project_id: projectId, line_subject: owner },
        }),
      };
      return q;
    },
    rpc: async (name: string, args: any) => {
      calls.push({ name, args });
      if (name === 'line_oa_kit_quota_status')
        return {
          data: paidRows.length
            ? { paid: true, percentLeft: 63, extraTwdLeft: 20, ...(plan ? { plan } : {}) }
            : { paid: false },
        };
      return { data: { reserved: 3 } };
    },
  };
  return { db, calls };
}

const req = (route: string, body: unknown, auth = key) =>
  new Request(`https://x/functions/v1/line-oa-kit-runtime-ai/${route}`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + auth },
    body: JSON.stringify(body),
  });

const ai = (payload: unknown) => async (url: any, options: any) => {
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  const body = JSON.parse(String(options.body));
  assert.equal(body.model, 'claude-sonnet-5-5');
  assert.equal(body.output_config.format.type, 'json_schema');
  return Response.json({
    id: 'msg',
    model: body.model,
    stop_reason: 'end_turn',
    usage: { input_tokens: 300, output_tokens: 200 },
    content: [{ type: 'text', text: JSON.stringify(payload) }],
  });
};

test('every OAW route requires a valid project key', async () => {
  const { db } = fixture();
  const res = await oawApi(req('status', {}, 'aprico_bad'), db, 'k');
  assert.equal(res.status, 401);
  assert.ok(await runtimeKeyDigest(key));
});

test('status reports the subscription quota as percentages', async () => {
  // `latest` is the newest released template version (shown on the app's settings page).
  // `latestNotes` is what that release changed (the secretary tells its owner once per release).
  const { latest, latestNotes, latestImpacts, impactsSince, ...unpaid } = await (await oawApi(req('status', {}), fixture().db, 'k')).json();
  assert.match(latest, /^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/);
  assert.ok(Array.isArray(latestNotes) && latestNotes.length);
  assert.ok(Array.isArray(impactsSince) && impactsSince.every((i: any) => i.since)); // every impact on record, with its version
  assert.ok(Array.isArray(latestImpacts)); // what the release touches; the secretary matches it to its own orbs
  assert.deepEqual(unpaid, { paid: false, locked: false, plan: 'secretary' });
  const { latest: _, latestNotes: __, latestImpacts: ___, impactsSince: ____, ...paid } = await (
    await oawApi(req('status', {}), fixture([{ project_id: projectId }]).db, 'k')
  ).json();
  assert.deepEqual(paid, { paid: true, percentLeft: 63, extraTwdLeft: 20, locked: false, plan: 'secretary' });
});

test('status reports the emergency lock', async () => {
  const body = await (await oawApi(req('status', {}), fixture([], true).db, 'k')).json();
  assert.equal(body.locked, true);
});

test('design returns a validated config and bills the owner quota as design', async () => {
  const { db, calls } = fixture();
  const changed = { ...config, grid: 6 };
  const res = await oawApi(
    req('design', { requestId: 'evt-design-0001', request: '改成 6 格', config }),
    db,
    'k',
    ai({ summary: '選單改成 6 格。', config: changed }),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { summary: '選單改成 6 格。', config: changed });
  assert.equal(calls[0].name, 'line_oa_kit_quota_reserve');
  assert.equal(calls[0].args.p_feature, 'design');
  assert.equal(calls[0].args.p_subject, owner);
  assert.equal(calls[1].name, 'line_oa_kit_quota_settle');
  assert.equal(calls[1].args.p_usage.feature, 'design');
});

test('design rejects an invalid AI config instead of passing it on', async () => {
  const bad = { ...config, cells: config.cells.slice(0, 4) };
  const res = await oawApi(
    req('design', { requestId: 'evt-design-0002', request: '改', config }),
    fixture().db,
    'k',
    ai({ summary: 'x', config: bad }),
  );
  assert.equal(res.status, 502);
});

test('design input is validated before any points are reserved', async () => {
  const { db, calls } = fixture();
  const res = await oawApi(req('design', { requestId: 'short', request: '改', config }), db, 'k');
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test('digest extracts records and drops malformed ones', async () => {
  const res = await oawApi(
    req('digest', {
      requestId: 'evt-digest-0001',
      messages: [{ at: '2026-11-12 10:00', who: 'owner', text: '明天下午三點看牙醫，午餐 120' }],
    }),
    fixture().db,
    'k',
    ai({
      events: [
        { date: '2026-11-13', time: '15:00', title: '看牙醫', place: ' 仁愛路牙醫診所 ' },
        { date: 'tomorrow', time: '', title: 'x' },
      ],
      expenses: [
        { date: '2026-11-12', amount: 120, note: '午餐' },
        { date: '2026-11-12', amount: -5, note: 'bad' },
      ],
      todos: [],
      life: [],
      summary: '今天也辛苦了',
    }),
  );
  const out = await res.json();
  // The place the chat named is kept (trimmed); an event without one gets ''.
  assert.deepEqual(out.events, [{ date: '2026-11-13', time: '15:00', title: '看牙醫', place: '仁愛路牙醫診所' }]);
  assert.deepEqual(out.expenses, [{ date: '2026-11-12', amount: 120, note: '午餐' }]);
});

test('points errors map to clear status codes', async () => {
  const db = { ...fixture().db, rpc: async () => ({ data: { error: 'points_insufficient' } }) };
  const res = await oawApi(
    req('digest', {
      requestId: 'evt-digest-0002',
      messages: [{ at: 'x', who: 'friend', text: 'hi' }],
    }),
    db,
    'k',
  );
  assert.equal(res.status, 402);
});

test('config validator and digest cleaner guard the boundary', () => {
  assert.ok(validOawConfig(config));
  assert.ok(!validOawConfig({ ...config, theme: 9 }));
  assert.ok(validOawConfig({ ...config, shape: 2 }));
  assert.ok(!validOawConfig({ ...config, shape: 6 }));
  // Card look (領航者版): optional for older apps, checked when present; picture names pass through.
  assert.ok(validOawConfig({ ...config, card: { head: 'image', size: 'giga', hero: 'abcdef0123456789.jpg' } }));
  assert.ok(!validOawConfig({ ...config, card: { head: 'fancy', size: 'mega' } }));
  assert.ok(
    !validOawConfig({
      ...config,
      cells: [...config.cells.slice(0, 7), cell('網站', 'web', 'http://x')],
    }),
  );
  assert.equal(cleanDigest({ summary: 'x'.repeat(100) }).summary.length, 60);
});

test('rate limited owners get 429 instead of an AI call', async () => {
  const db = { ...fixture().db, rpc: async () => ({ data: { error: 'rate_limited' } }) };
  const res = await oawApi(
    req('digest', {
      requestId: 'evt-digest-0003',
      messages: [{ at: 'x', who: 'owner', text: 'hi' }],
    }),
    db,
    'k',
    async () => {
      throw Error('AI must not be called');
    },
  );
  assert.equal(res.status, 429);
});

test('compose returns a short text and rejects bad input before billing', async () => {
  const { db, calls } = fixture();
  const bad = await oawApi(req('compose', { requestId: 'evt-compose-0001', mode: 'x', text: 'a' }), db, 'k');
  assert.equal(bad.status, 400);
  assert.equal(calls.length, 0);
  const res = await oawApi(
    req('compose', { requestId: 'evt-compose-0002', mode: 'polish', text: '週六十點門口集合' }),
    fixture().db,
    'k',
    ai({ text: '📢 週六上午 10 點在門口集合，記得準時喔！' }),
  );
  assert.deepEqual(await res.json(), { text: '📢 週六上午 10 點在門口集合，記得準時喔！' });
});

test('an outward account whose owner is off the 領航者版: status says so and AI routes are refused before any charge', async () => {
  // The owner pays for the 秘書版 only (the quota status carries no navigator plan).
  const { db, calls } = fixture([{ project_id: projectId }], false, true);
  const status = await (await oawApi(req('status', {}), db, 'k')).json();
  assert.equal(status.plan, 'navigator');
  assert.equal(status.outward, true);
  assert.equal(status.aiPaused, true);
  const res = await oawApi(req('design', { requestId: 'r'.repeat(16), text: '改成 6 格', config: {} }), db, 'k');
  assert.equal(res.status, 402);
  assert.equal((await res.json()).error, 'navigator_paused');
  assert.ok(!calls.some((c) => c.name === 'line_oa_kit_quota_reserve'));
});

test('status tells the secretary account when its owner is on the 領航者版', async () => {
  const paid = [{ project_id: projectId }];
  const on = await (await oawApi(req('status', {}), fixture(paid, false, false, 'navigator').db, 'k')).json();
  // The account itself is still the private secretary; only the owner's membership differs.
  assert.equal(on.plan, 'secretary');
  assert.equal(on.navigatorMember, true);
  const off = await (await oawApi(req('status', {}), fixture(paid, false, false, 'secretary').db, 'k')).json();
  assert.equal(off.navigatorMember, undefined);
  assert.equal((await (await oawApi(req('status', {}), fixture().db, 'k')).json()).navigatorMember, undefined);
});

test('光球設定 runs on the smart model with room to think; every other route keeps the default', async () => {
  const { quotaHoldUsd, SMART_MODEL, QUOTA_MODEL } = await import('../supabase/functions/_shared/metered-text.ts');
  const { db, calls } = fixture();
  let sent: any;
  const fetcher = async (_url: any, options: any) => {
    sent = JSON.parse(String(options.body));
    return Response.json({
      id: 'msg',
      model: sent.model,
      stop_reason: 'end_turn',
      usage: { input_tokens: 2500, output_tokens: 1800 },
      // A thinking block comes first; only the text block is the answer.
      content: [
        { type: 'thinking', thinking: '', signature: 'x' },
        { type: 'text', text: JSON.stringify({ pieces: [{ id: 1, text: '記下行程', question: '', params: { topic: '行程' } }], note: '會記下行程。', template: '', face: '', suggest: [], drop: [] }) },
      ],
    });
  };
  const res = await oawApi(
    req('orb', { requestId: 'evt-orb-smart-01', patient: true, target: 'both', pieces: [{ id: 1, type: 'record', text: '記下行程' }] }),
    db,
    'k',
    fetcher as typeof fetch,
  );
  assert.equal(res.status, 200);
  assert.equal(sent.model, SMART_MODEL);
  assert.equal(SMART_MODEL, 'claude-opus-5-5');
  assert.deepEqual(sent.thinking, { type: 'adaptive' });
  assert.equal(sent.output_config.effort, 'medium');
  assert.equal(sent.max_tokens, 6000);
  assert.match(JSON.parse(sent.messages[0].content).conversation, /1:1 chat and one or more groups/);
  // The hold covers the dearer model and stays under the database's per-call ceiling (US$0.30).
  const reserve = calls.find((c: any) => c.name === 'line_oa_kit_quota_reserve').args.p_max_usd;
  assert.ok(reserve > 0.12 && reserve <= 0.3, String(reserve));
  const settle = calls.find((c: any) => c.name === 'line_oa_kit_quota_settle').args.p_usage;
  assert.equal(settle.model, SMART_MODEL);
  assert.equal(settle.outputTokens, 1800);
  // The default model's hold is unchanged.
  assert.equal(quotaHoldUsd(1000, 400), quotaHoldUsd(1000, 400, QUOTA_MODEL));
  assert.equal(quotaHoldUsd(1000, 400), 0.007);
});

test('an app from before the longer wait keeps the default model for 光球設定', async () => {
  // Older apps give up after 60 s; the smart model could still be thinking (and be billed).
  const { db } = fixture();
  let model = '';
  const fetcher = async (_u: any, o: any) => {
    const sent = JSON.parse(String(o.body));
    model = sent.model;
    return Response.json({ id: 'm', model, stop_reason: 'end_turn', usage: { input_tokens: 300, output_tokens: 200 },
      content: [{ type: 'text', text: JSON.stringify({ pieces: [{ id: 1, text: '記下行程', question: '', params: { topic: '行程' } }], note: '', template: '', face: '', suggest: [], drop: [] }) }] });
  };
  const res = await oawApi(req('orb', { requestId: 'evt-orb-old-0001', target: 'me', pieces: [{ id: 1, type: 'record', text: '記下行程' }] }), db, 'k', fetcher as typeof fetch);
  assert.equal(res.status, 200);
  assert.equal(model, 'claude-sonnet-5-5');
});

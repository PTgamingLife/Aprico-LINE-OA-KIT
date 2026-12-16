import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  billingAction,
  billingReminders,
  reminderCard,
} from '../supabase/functions/_shared/oaw-billing.ts';

const subject = 'U' + 'b'.repeat(32);
const respond = (data: unknown, status = 200) => Response.json(data, { status });
const env =
  (mode = 'production') =>
  (k: string) =>
    ({
      LINE_OA_KIT_LINEPAY_MODE: mode,
      LINE_OA_KIT_LINEPAY_CHANNEL_ID: '1234567890',
      LINE_OA_KIT_LINEPAY_CHANNEL_SECRET: 'secret',
      LINE_OA_KIT_LINEPAY_LIVE_ENABLED: 'true',
    })[k];
const ORDER = '11111111-1111-4111-8111-111111111111';
const TX = '2026111312345678901';

function fakeDb({ paid = false, order = null as any, plan = 'secretary', nextPlan = undefined as any } = {}) {
  const rpcs: any[] = [],
    updates: any[] = [];
  let row: any = order;
  const q = (table: string) => {
    const c: any = { table, filters: {} };
    const chain: any = {
      select: () => chain,
      insert: (row: any) => ((c.insert = row), chain),
      update: (row: any) => (updates.push(row), (c.update = row), chain),
      delete: () => ((c.delete = true), chain),
      eq: (k: string, v: any) => ((c.filters[k] = v), chain),
      gt: () => chain,
      order: () => chain,
      limit: () => chain,
      single: async () => {
        if (c.insert) row = { id: ORDER, ...c.insert, status: 'requesting', currency: 'TWD' };
        if (c.update) row = { ...row, ...c.update };
        return { data: row };
      },
      maybeSingle: async () => ({ data: c.update ? { id: ORDER } : order }),
      then: (r: any) => r(c.delete ? { data: [{ token_hash: 'x' }] } : { data: null, error: null }),
    };
    return chain;
  };
  return {
    rpcs,
    updates,
    from: q,
    rpc: async (name: string, args: any) => {
      rpcs.push({ name, args });
      if (name === 'line_oa_kit_quota_status')
        return { data: paid ? { paid: true, percentLeft: 90, plan, nextPlan } : { paid: false } };
      if (name === 'line_oa_kit_navigator_next')
        return { data: plan === 'navigator' ? { paid: true, plan, nextPlan: args.p_plan } : { error: 'not_navigator' } };
      if (name === 'line_oa_kit_navigator_quote')
        return { data: { plan: 'secretary', percentLeft: 30, monthsLeft: 0, creditTwd: 54 } };
      if (name === 'line_oa_kit_quota_order_settle')
        return { data: { status: 'paid', paidUntil: '2027-11-13' } };
      if (name === 'line_oa_kit_promo_redeem')
        return {
          data:
            args.p_code === 'AIClass'
              ? { ok: true, months: 1, paidUntil: '2026-12-28' }
              : { error: args.p_code === 'Full' ? 'full' : args.p_code === 'Sec' ? 'navigator_member' : 'unknown' },
        };
      if (name === 'line_oa_kit_billing_due')
        return { data: [{ line_subject: subject, paid_until: '2026-12-12', kind: 'soon' }] };
      return { data: null };
    },
  };
}

function linePayApi() {
  const calls: string[] = [];
  const fetcher = async (url: any, o: any) => {
    const path = String(url).replace(/^https:\/\/[^/]+/, '');
    calls.push(`${o.method} ${path}`);
    if (path === '/v4/payments/request')
      return new Response(
        `{"returnCode":"0000","info":{"transactionId":${TX},"paymentUrl":{"web":"https://web-pay.line.me/pay"}}}`,
      );
    if (path.endsWith('/check')) return Response.json({ returnCode: '0110' });
    if (path.endsWith('/confirm')) return Response.json({ returnCode: '0000' });
    if (path.startsWith('/v4/payments?'))
      return new Response(
        `{"returnCode":"0000","info":[{"transactionType":"PAYMENT","transactionId":${TX},"orderId":"${ORDER}","currency":"TWD","payInfo":[{"amount":3870}]}]}`,
      );
    return Response.json({ returnCode: '9999' });
  };
  return { calls, fetcher };
}

test('a yearly order is created at NT$3,870 and sends the buyer to LINE Pay', async () => {
  const pay = linePayApi();
  const res = await billingAction(
    { action: 'sub_create', product: 'year' },
    fakeDb(),
    subject,
    respond,
    env(),
    pay.fetcher as any,
  );
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.equal(out.order.paymentUrl, 'https://web-pay.line.me/pay');
  assert.ok(pay.calls.includes('POST /v4/payments/request'));
});

test('top-ups need an active subscription; unknown products are refused', async () => {
  const pay = linePayApi();
  assert.equal(
    (
      await billingAction(
        { action: 'sub_create', product: 'topup30' },
        fakeDb(),
        subject,
        respond,
        env(),
        pay.fetcher as any,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await billingAction(
        { action: 'sub_create', product: 'free' },
        fakeDb(),
        subject,
        respond,
        env(),
        pay.fetcher as any,
      )
    ).status,
    400,
  );
  assert.equal(pay.calls.length, 0);
});

test('confirm captures, verifies with LINE Pay, then settles once in the database', async () => {
  const pay = linePayApi();
  const db = fakeDb({
    order: {
      id: ORDER,
      line_subject: subject,
      product: 'year',
      amount: 3870,
      currency: 'TWD',
      environment: 'production',
      status: 'pending',
      transaction_id: TX,
    },
  });
  const res = await billingAction(
    { action: 'sub_confirm', orderId: ORDER },
    db,
    subject,
    respond,
    env(),
    pay.fetcher as any,
  );
  assert.equal(res.status, 200);
  assert.ok(pay.calls.some((c) => c.endsWith('/confirm')));
  const settle = db.rpcs.find((r) => r.name === 'line_oa_kit_quota_order_settle');
  assert.deepEqual(settle.args, { p_order: ORDER, p_subject: subject, p_transaction: TX });
});

test('reminders need a valid one-use tick and push one renewal card per row', async () => {
  const pushed: any[] = [];
  const bad = await billingReminders(
    new Request('https://x', { method: 'POST' }),
    fakeDb(),
    async () => {},
  );
  assert.equal(bad.status, 401);
  const ok = await billingReminders(
    new Request('https://x', { method: 'POST', headers: { 'x-billing-tick': 'a'.repeat(64) } }),
    fakeDb(),
    async (to, m) => pushed.push([to, m]),
  );
  assert.deepEqual(await ok.json(), { ok: true, sent: 1 });
  assert.equal(pushed[0][0], subject);
  assert.match(reminderCard('due', '2026-12-12').altText, /今天/);
});

test('加值碼 opens a free month without LINE Pay; wrong, full and oversized codes are refused', async () => {
  const db = fakeDb();
  // LINE Pay is off here: the code still works.
  const off = () => undefined;
  const ok = await billingAction({ action: 'sub_redeem', code: ' AIClass ' }, db, subject, respond, off);
  assert.deepEqual(await ok.json(), { ok: true, months: 1, paidUntil: '2026-12-28', plan: 'secretary' });
  assert.deepEqual(db.rpcs.at(-1), { name: 'line_oa_kit_promo_redeem', args: { p_subject: subject, p_code: 'AIClass' } });
  const bad = await billingAction({ action: 'sub_redeem', code: 'nope' }, db, subject, respond, off);
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /找不到這組加值碼/);
  const full = await billingAction({ action: 'sub_redeem', code: 'Full' }, db, subject, respond, off);
  assert.match((await full.json()).error, /名額已經用完/);
  const before = db.rpcs.length;
  const long = await billingAction({ action: 'sub_redeem', code: 'x'.repeat(41) }, db, subject, respond, off);
  assert.equal(long.status, 400);
  assert.equal(db.rpcs.filter((r: any) => r.name === 'line_oa_kit_promo_redeem').length, 3);
  assert.ok(db.rpcs.length >= before);
});

const navEnv = (k: string) => (k === 'LINE_OA_KIT_NAVIGATOR_OFFER_ENABLED' ? 'true' : env()(k));

const offEnv = (k: string) => (k === 'LINE_OA_KIT_NAVIGATOR_OFFER_ENABLED' ? 'false' : env()(k));

test('領航者版 is on sale unless the switch is off', async () => {
  const shown = await (
    await billingAction({ action: 'sub_status' }, fakeDb({ paid: true }), subject, respond, env())
  ).json();
  assert.equal(shown.navigator.products.navigator_month.amount, 990);
  const pay = linePayApi();
  const off = await (
    await billingAction({ action: 'sub_status' }, fakeDb({ paid: true }), subject, respond, offEnv)
  ).json();
  assert.equal(off.navigator, undefined);
  const res = await billingAction(
    { action: 'sub_create', product: 'navigator_month', acceptNavigator: true },
    fakeDb({ paid: true }),
    subject,
    respond,
    offEnv,
    pay.fetcher as any,
  );
  assert.equal(res.status, 400);
  assert.equal(pay.calls.length, 0);
});

test('領航者版: the status carries the conversion, and buying needs the owner to agree first', async () => {
  const pay = linePayApi();
  const on = await (
    await billingAction({ action: 'sub_status' }, fakeDb({ paid: true }), subject, respond, navEnv)
  ).json();
  assert.equal(on.navigator.products.navigator_month.amount, 990);
  assert.equal(on.navigator.products.navigator_year.amount, 9900);
  assert.equal(on.navigator.quote.creditTwd, 54);

  const refused = await billingAction(
    { action: 'sub_create', product: 'navigator_month' },
    fakeDb({ paid: true }),
    subject,
    respond,
    navEnv,
    pay.fetcher as any,
  );
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).code, 'accept_required');
  assert.equal(pay.calls.length, 0);

  const db = fakeDb({ paid: true });
  const res = await billingAction(
    { action: 'sub_create', product: 'navigator_year', acceptNavigator: true },
    db,
    subject,
    respond,
    navEnv,
    pay.fetcher as any,
  );
  assert.equal(res.status, 200);
  // Full price: the referral discount is never looked up for the 領航者版.
  assert.ok(!db.rpcs.some((r) => r.name === 'pico_user'));
  assert.ok(pay.calls.includes('POST /v4/payments/request'));
});

test('a 領航者版 owner cannot buy a 秘書版 month in its place', async () => {
  const pay = linePayApi();
  const res = await billingAction(
    { action: 'sub_create', product: 'month' },
    fakeDb({ paid: true, plan: 'navigator' }),
    subject,
    respond,
    navEnv,
    pay.fetcher as any,
  );
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, 'navigator_active');
  assert.equal(pay.calls.length, 0);
});

test('下個月改為秘書版月費: a 領航者版 member can choose it, then pay the 秘書版 fee', async () => {
  const pay = linePayApi();
  const call = (b: any, db: any) => billingAction(b, db, subject, respond, navEnv, pay.fetcher as any);
  const chosen = await call({ action: 'sub_plan_next', plan: 'secretary' }, fakeDb({ paid: true, plan: 'navigator' }));
  assert.equal((await chosen.json()).quota.nextPlan, 'secretary');
  assert.equal((await call({ action: 'sub_plan_next', plan: 'secretary' }, fakeDb({ paid: true }))).status, 409);
  assert.equal((await call({ action: 'sub_plan_next', plan: 'free' }, fakeDb({ paid: true }))).status, 400);
  const res = await call(
    { action: 'sub_create', product: 'month' },
    fakeDb({ paid: true, plan: 'navigator', nextPlan: 'secretary' }),
  );
  assert.equal(res.status, 200);
  assert.ok(pay.calls.includes('POST /v4/payments/request'));
});

test('a 秘書版 加值碼 is refused for a 領航者版 member; reminders name the fee that is due', async () => {
  const res = await billingAction({ action: 'sub_redeem', code: 'Sec' }, fakeDb({ paid: true, plan: 'navigator' }), subject, respond, navEnv);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /限秘書版/);
  assert.match(reminderCard('soon', '2026-12-29', 'navigator').altText, /領航者版即將到期.*NT\$990/);
  assert.match(reminderCard('due', '2026-12-29', 'switch').altText, /改為秘書版月費 NT\$180/);
  assert.match(reminderCard('soon', '2026-12-29').altText, /月費即將到期/);
});

test('a 領航者版 member sees their plan and can renew even while the offer is closed to others', async () => {
  const pay = linePayApi();
  const member = await (
    await billingAction({ action: 'sub_status' }, fakeDb({ paid: true, plan: 'navigator' }), subject, respond, offEnv)
  ).json();
  assert.equal(member.navigator.products.navigator_month.amount, 990);
  const res = await billingAction(
    { action: 'sub_create', product: 'navigator_month', acceptNavigator: true },
    fakeDb({ paid: true, plan: 'navigator' }),
    subject,
    respond,
    offEnv,
    pay.fetcher as any,
  );
  assert.equal(res.status, 200);
  // Everyone else still sees nothing.
  const other = await (await billingAction({ action: 'sub_status' }, fakeDb({ paid: true }), subject, respond, offEnv)).json();
  assert.equal(other.navigator, undefined);
});

test('短影音加購 1 支: members only, NT$19, LINE Pay comes back to the 短影音 page', async () => {
  const pay = linePayApi();
  const bodies: any[] = [];
  const fetcher = async (url: any, o: any) => (o.body && bodies.push(JSON.parse(o.body)), pay.fetcher(url, o));
  const no = await billingAction({ action: 'sub_create', product: 'sv_extra', returnTo: 'member' }, fakeDb(), subject, respond, env(), fetcher as any);
  assert.equal(no.status, 409);
  const res = await billingAction({ action: 'sub_create', product: 'sv_extra', returnTo: 'member' }, fakeDb({ paid: true }), subject, respond, env(), fetcher as any);
  assert.equal(res.status, 200);
  assert.equal(bodies[0].amount, 19);
  assert.match(bodies[0].redirectUrls.confirmUrl, /member\.html\?tab=sv&pay=sub&order=/);
});

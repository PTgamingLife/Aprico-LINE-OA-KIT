// Manual DB test for 20261129000100_navigator_subscription.sql using PGlite (in-memory Postgres).
// Run: npm i --no-save @electric-sql/pglite@0.3.5 && node tests/oaw-navigator-db.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.line_oa_kit_designs (id uuid primary key);
  create table public.line_oa_kit_quota_orders (
    id uuid primary key default gen_random_uuid(), line_subject text not null,
    product text not null constraint line_oa_kit_quota_orders_product_check
      check (product in ('month', 'year', 'topup30', 'topup50')),
    amount integer not null, environment text not null, status text not null default 'pending',
    transaction_id text, updated_at timestamptz default now(), settled_at timestamptz);
  create table public.line_oa_kit_billing_reminders (line_subject text, paid_until date, kind text);
  create table public.line_oa_kit_promo_codes (code_hash text primary key, months int not null, max_uses int not null,
    valid_until timestamptz not null, note text not null default '');
  create table public.line_oa_kit_promo_uses (code_hash text, line_subject text, used_at timestamptz default now(), primary key (code_hash, line_subject));
  create table public.line_oa_kit_promo_tries (line_subject text, day date, tries int not null default 0, primary key (line_subject, day));
  create schema extensions;
  create function extensions.digest(t text, kind text) returns bytea language sql immutable as $f$ select sha256(convert_to(t, 'UTF8')) $f$;`);
const m = 'supabase/migrations/';
for (const f of [
  '20261112000100_oaw_subscription_quota',
  '20261112000200_oaw_quota_claude',
  '20261112000300_oaw_quota_rate_limit',
])
  await db.exec(readFileSync(m + f + '.sql', 'utf8'));
await db.exec(`insert into public.line_oa_kit_quota_rates (version, usd_to_twd, monthly_price_twd, cost_ratio, grace_price_twd)
  values (2, 32, 180, 0.2, 20)`);
const sql = readFileSync(m + '20261129000100_navigator_subscription.sql', 'utf8');
await db.exec(sql);
await db.exec(sql); // idempotent re-run
const j = async (q, p = []) => Object.values((await db.query(q, p)).rows[0])[0];
const U = (c) => 'U' + c.repeat(32);
const period = async (u) =>
  (
    await db.query(
      `select * from public.line_oa_kit_quota_periods where line_subject=$1 order by period_start desc`,
      [u],
    )
  ).rows;
const order = async (u, product, amount, environment = 'production') =>
  j(
    `insert into public.line_oa_kit_quota_orders (line_subject, product, amount, environment, transaction_id)
     values ($1,$2,$3,$4,'tx') returning id`,
    [u, product, amount, environment],
  );
const settle = (id, u) => j(`select public.line_oa_kit_quota_order_settle($1,$2,'tx')`, [id, u]);

// 1. No subscription: nothing to convert; buying starts a 領航者 month with NT$198 of cost.
let q = await j(`select public.line_oa_kit_navigator_quote($1)`, [U('a')]);
assert.deepEqual(q, { plan: 'none', creditTwd: 0 });
let r = await settle(await order(U('a'), 'navigator_month', 990), U('a'));
assert.equal(r.status, 'paid');
assert.equal(r.creditTwd, 0);
let s = await j(`select public.line_oa_kit_quota_status($1)`, [U('a')]);
assert.equal(s.plan, 'navigator');
assert.equal(s.percentLeft, 100);
assert.equal(Number((await period(U('a')))[0].limit_twd), 198);

// 2. Monthly 秘書版 from 10 days ago with 30% left -> NT$54 of extra quota.
await j(`select public.line_oa_kit_subscription_extend($1, 1, 'manual')`, [U('b')]);
await db.query(
  `update public.line_oa_kit_subscriptions set started_on = started_on - 10, paid_until = paid_until - 10 where line_subject=$1`,
  [U('b')],
);
await db.query(`delete from public.line_oa_kit_quota_periods where line_subject=$1`, [U('b')]);
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('b')]);
assert.equal(s.plan, 'secretary');
await db.query(
  `update public.line_oa_kit_quota_periods set used_twd = limit_twd * 0.7 where line_subject=$1`,
  [U('b')],
);
q = await j(`select public.line_oa_kit_navigator_quote($1)`, [U('b')]);
assert.equal(q.percentLeft, 30);
assert.equal(q.monthsLeft, 0);
assert.equal(q.creditTwd, 54);
r = await settle(await order(U('b'), 'navigator_month', 990), U('b'));
assert.equal(r.creditTwd, 54);
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('b')]);
assert.equal(s.plan, 'navigator');
assert.equal(s.percentLeft, 100);
assert.equal(s.extraTwdLeft, 54 + 20); // converted quota plus this month's grace
// Settling again grants nothing more.
assert.equal(
  (
    await settle(
      (
        await db.query(`select id from public.line_oa_kit_quota_orders where line_subject=$1`, [
          U('b'),
        ])
      ).rows[0].id,
      U('b'),
    )
  ).already,
  true,
);

// 3. Yearly 秘書版, 2 months in, half of this month used, NT$50 top-up unused:
//    90 (this month) + 9 whole months * 180 = NT$1,710, and the top-up is kept.
await j(`select public.line_oa_kit_subscription_extend($1, 12, 'manual')`, [U('c')]);
await db.query(
  `update public.line_oa_kit_subscriptions set started_on = (started_on - interval '2 months 5 days')::date,
  paid_until = (paid_until - interval '2 months 5 days')::date where line_subject=$1`,
  [U('c')],
);
await db.query(`delete from public.line_oa_kit_quota_periods where line_subject=$1`, [U('c')]);
await j(`select public.line_oa_kit_quota_topup($1, 50)`, [U('c')]);
await db.query(
  `update public.line_oa_kit_quota_periods set used_twd = limit_twd * 0.5 where line_subject=$1`,
  [U('c')],
);
q = await j(`select public.line_oa_kit_navigator_quote($1)`, [U('c')]);
assert.equal(q.monthsLeft, 9);
assert.equal(q.creditTwd, 90 + 9 * 180);
r = await settle(await order(U('c'), 'navigator_year', 9900), U('c'));
assert.equal(r.creditTwd, 1710);
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('c')]);
assert.equal(s.extraTwdLeft, 1710 + 50 + 20);

// 4. Renewing while active only adds time; no second conversion.
const before = s.paidUntil;
r = await settle(await order(U('c'), 'navigator_month', 990), U('c'));
assert.equal(r.creditTwd, 0);
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('c')]);
assert.ok(s.paidUntil > before);
assert.equal(s.extraTwdLeft, 1710 + 50 + 20);

// 5. Next month: the extra quota is carried over, the grace is new.
await db.query(
  `update public.line_oa_kit_subscriptions set started_on = (started_on - interval '1 month 2 days')::date where line_subject=$1`,
  [U('c')],
);
await db.query(
  `update public.line_oa_kit_quota_periods set period_start = (period_start - interval '1 month 2 days')::date,
  topup_used_twd = 10 where line_subject=$1`,
  [U('c')],
);
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('c')]);
assert.equal((await period(U('c'))).length, 3); // 秘書版 month, first 領航者 month, this month
assert.equal(s.extraTwdLeft, 1710 + 50 - 50 + 20); // NT$10 of cost used = NT$50 at sale price
assert.equal(s.percentLeft, 100);

// 6. A 秘書版 payment while the 領航者版 is active becomes extra quota, not a cheaper month.
r = await settle(await order(U('a'), 'month', 180), U('a'));
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('a')]);
assert.equal(s.plan, 'navigator');
assert.equal(s.extraTwdLeft, 180 + 20);

// 7. Ran out: the API stops (paid false). A 秘書版 month puts them back on the 秘書版.
await db.query(
  `update public.line_oa_kit_subscriptions set paid_until = current_date - 40, started_on = current_date - 70 where line_subject=$1`,
  [U('a')],
);
await db.query(
  `update public.line_oa_kit_quota_periods set period_start = period_start - 70 where line_subject=$1`,
  [U('a')],
);
assert.deepEqual(await j(`select public.line_oa_kit_quota_status($1)`, [U('a')]), { paid: false });
await settle(await order(U('a'), 'month', 180), U('a'));
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('a')]);
assert.equal(s.plan, 'secretary');
assert.equal(Number((await period(U('a')))[0].limit_twd), 36);

// 8. Ran out, then back on the 領航者版: the extra quota left at that time returns.
await db.query(
  `update public.line_oa_kit_subscriptions set paid_until = current_date - 3 where line_subject=$1`,
  [U('b')],
);
await db.query(
  `update public.line_oa_kit_quota_periods set period_start = period_start - 40 where line_subject=$1`,
  [U('b')],
);
r = await settle(await order(U('b'), 'navigator_month', 990), U('b'));
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('b')]);
assert.equal(s.plan, 'navigator');
assert.equal(s.extraTwdLeft, 54 + 20);

// 9. Sandbox payments grant nothing.
r = await settle(await order(U('d'), 'navigator_month', 990, 'sandbox'), U('d'));
assert.equal(r.status, 'test_paid');
assert.deepEqual(await j(`select public.line_oa_kit_quota_status($1)`, [U('d')]), { paid: false });

// 10. Subscribed to the 秘書版 today, then upgraded today: one row, larger limit, usage kept.
await j(`select public.line_oa_kit_subscription_extend($1, 1, 'manual')`, [U('e')]);
await j(`select public.line_oa_kit_quota_status($1)`, [U('e')]);
await db.query(`update public.line_oa_kit_quota_periods set used_twd = 9 where line_subject=$1`, [
  U('e'),
]);
r = await settle(await order(U('e'), 'navigator_month', 990), U('e'));
const rows = await period(U('e'));
assert.equal(rows.length, 1);
assert.equal(Number(rows[0].limit_twd), 198);
assert.equal(Number(rows[0].used_twd), 9);

// 11. 「下個月改為秘書版月費」: only for a 領航者版 member; shows in the status; can be undone.
const sub = async (u) =>
  (await db.query(`select * from public.line_oa_kit_subscriptions where line_subject=$1`, [u]))
    .rows[0];
const day = (d) => new Date(d).toISOString().slice(0, 10);
assert.equal(
  (await j(`select public.line_oa_kit_navigator_next($1,'secretary')`, [U('a')])).error,
  'not_navigator',
);
s = await j(`select public.line_oa_kit_navigator_next($1,'secretary')`, [U('e')]);
assert.equal(s.plan, 'navigator');
assert.equal(s.nextPlan, 'secretary');
assert.equal(
  (await j(`select public.line_oa_kit_navigator_next($1,'navigator')`, [U('e')])).nextPlan,
  undefined,
);
await j(`select public.line_oa_kit_navigator_next($1,'secretary')`, [U('e')]);

// 12. Paying the 秘書版 month early: 領航者版 runs to its end, the 秘書版 month follows it.
const endE = day((await sub(U('e'))).paid_until);
r = await settle(await order(U('e'), 'month', 180), U('e'));
let row = await sub(U('e'));
assert.equal(day(row.navigator_until), endE);
assert.ok(day(row.paid_until) > endE);
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('e')]);
assert.equal(s.plan, 'navigator');
assert.equal(s.navigatorUntil, endE);
assert.equal(
  (await j(`select public.line_oa_kit_navigator_next($1,'navigator')`, [U('e')])).error,
  'switch_paid',
);
// Renewing the 領航者版 after that moves the 秘書版 month later instead of losing it.
await settle(await order(U('e'), 'navigator_month', 990), U('e'));
row = await sub(U('e'));
assert.ok(day(row.navigator_until) > endE);
assert.equal(row.next_plan, 'secretary');

// 13. When navigator_until arrives the member is on the 秘書版: NT$36 limit, upgrade converts again.
await db.query(
  `update public.line_oa_kit_subscriptions set started_on = (current_date - interval '2 months')::date,
  navigator_until = current_date, paid_until = (current_date + interval '1 month')::date where line_subject=$1`,
  [U('e')],
);
await db.query(`delete from public.line_oa_kit_quota_periods where line_subject=$1`, [U('e')]);
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('e')]);
assert.equal(s.plan, 'secretary');
assert.equal(s.nextPlan, undefined);
assert.equal(Number((await period(U('e')))[0].limit_twd), 36);
assert.equal((await sub(U('e'))).navigator_until, null);
// Extra quota stays after going back to the 秘書版: next month's row starts with what was left.
await j(`select public.line_oa_kit_quota_topup($1, 50)`, [U('e')]);
await db.query(
  `update public.line_oa_kit_subscriptions set started_on = (started_on - interval '1 month 1 day')::date where line_subject=$1`,
  [U('e')],
);
await db.query(
  `update public.line_oa_kit_quota_periods set period_start = (period_start - interval '1 month 1 day')::date where line_subject=$1`,
  [U('e')],
);
s = await j(`select public.line_oa_kit_quota_status($1)`, [U('e')]);
assert.equal(s.plan, 'secretary');
assert.equal(s.extraTwdLeft, 50 + 20);
// Someone who was never on the 領航者版 keeps the old rule: a top-up ends with its month.
await j(`select public.line_oa_kit_subscription_extend($1, 3, 'manual')`, [U('2')]);
await j(`select public.line_oa_kit_quota_topup($1, 50)`, [U('2')]);
await db.query(
  `update public.line_oa_kit_subscriptions set started_on = (started_on - interval '1 month 1 day')::date where line_subject=$1`,
  [U('2')],
);
await db.query(
  `update public.line_oa_kit_quota_periods set period_start = (period_start - interval '1 month 1 day')::date where line_subject=$1`,
  [U('2')],
);
assert.equal((await j(`select public.line_oa_kit_quota_status($1)`, [U('2')])).extraTwdLeft, 20);

// 14. Reminders name the fee that is due.
for (const [c, plan, next] of [
  ['f', 'navigator', null],
  ['0', 'navigator', 'secretary'],
  ['1', 'secretary', null],
])
  await db.query(
    `insert into public.line_oa_kit_subscriptions (line_subject, status, started_on, paid_until, source, plan, next_plan)
    values ($1, 'active', current_date - 27, (now() at time zone 'Asia/Taipei')::date + 3, 'manual', $2, $3)`,
    [U(c), plan, next],
  );
const due = (await db.query(`select * from public.line_oa_kit_billing_due()`)).rows;
const planOf = (c) => due.find((d) => d.line_subject === U(c))?.plan;
assert.deepEqual([planOf('f'), planOf('0'), planOf('1')], ['navigator', 'switch', 'secretary']);

// 15. 加值碼: 秘書版 codes are refused for a 領航者版 member; a 領航者版 code gives 領航者版 months.
await db.exec(`insert into public.line_oa_kit_promo_codes (code_hash, months, max_uses, valid_until, plan) values
  (encode(sha256('sec'), 'hex'), 1, 9, now() + interval '1 day', 'secretary'),
  (encode(sha256('nav'), 'hex'), 1, 9, now() + interval '1 day', 'navigator');`);
const redeem = (u, code) => j(`select public.line_oa_kit_promo_redeem($1,$2)`, [u, code]);
assert.equal((await redeem(U('f'), 'sec')).error, 'navigator_member');
assert.equal(
  (await db.query(`select count(*)::int n from public.line_oa_kit_promo_uses`)).rows[0].n,
  0,
); // not used up
r = await redeem(U('1'), 'sec');
assert.equal(r.plan, 'secretary');
r = await redeem(U('1'), 'nav');
assert.equal(r.ok, true);
assert.equal(r.plan, 'navigator');
assert.equal(r.creditTwd, 180 + 180); // this month untouched, plus the month the 秘書版 code just gave
assert.equal((await j(`select public.line_oa_kit_quota_status($1)`, [U('1')])).plan, 'navigator');

// 16. 20261129000200_navigator_outward.sql: one outward account per 領航者版 member.
await db.exec(`
  create table public.line_oa_kit_navigator (project_id uuid primary key, since timestamptz not null default now());
  create table public.line_oa_kit_links (id uuid primary key default gen_random_uuid(), status text);
  alter table public.line_oa_kit_designs add column line_subject text;`);
const out = readFileSync(m + '20261129000200_navigator_outward.sql', 'utf8');
await db.exec(out);
await db.exec(out); // idempotent re-run
const P1 = '21111111-1111-4111-8111-111111111111',
  P2 = '22222222-2222-4222-8222-222222222222',
  P3 = '23333333-3333-4333-8333-333333333333';
await db.query(
  `insert into public.line_oa_kit_designs (id, line_subject) values ($1,$4),($2,$4),($3,$5)`,
  [P1, P2, P3, U('f'), U('2')],
);
await db.query(
  `insert into public.line_oa_kit_runtime_keys (project_id, line_subject, key_digest) values ($1,$2,$3)`,
  [P1, U('f'), 'a'.repeat(64)],
);
const mark = (u, p) => j(`select public.line_oa_kit_outward_mark($1,$2)`, [u, p]);
assert.equal((await mark(U('2'), P3)).error, 'navigator_required'); // a 秘書版 member
assert.equal((await mark(U('f'), P3)).error, 'project_not_found'); // someone else's project
assert.equal((await mark(U('f'), P1)).error, 'project_in_use'); // the connected secretary account
assert.deepEqual(await mark(U('f'), P2), { projectId: P2, created: true });
assert.deepEqual(await mark(U('f'), P2), { projectId: P2, created: false }); // asking again returns it
const marked = (
  await db.query(
    `select source, line_subject from public.line_oa_kit_navigator where project_id=$1`,
    [P2],
  )
).rows[0];
assert.deepEqual(marked, { source: 'plan', line_subject: U('f') });
console.log('ALL NAVIGATOR SUBSCRIPTION TESTS PASSED');

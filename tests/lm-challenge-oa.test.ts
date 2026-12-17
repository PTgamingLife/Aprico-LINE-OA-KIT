import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as any).Deno ??= { env: { get: () => undefined } };
const { lmChallengeOA } = await import('../supabase/functions/_shared/lm-challenge-oa.ts');

const ME = 'U' + 'a'.repeat(32);
const F1 = 'U' + 'b'.repeat(32);
const F2 = 'U' + 'c'.repeat(32);
const NOW = Date.parse('2026-12-16T12:00:00Z');

function world() {
  const tables: Record<string, any[]> = {
    lm_ch_drafts: [],
    pico_links: [
      { id: 1, owner: ME, friend: F1, status: 'active', nickname: '小明', their_name: null },
      { id: 2, owner: ME, friend: F2, status: 'active', nickname: null, their_name: '阿華' },
    ],
    lm_challenge_members: [],
    lm_challenges: [],
    pico_ai_usage: [],
  };
  const state = { quota: { allowed: true, kind: 'member' } as any, commits: 0 };
  const from = (t: string) => {
    const where: ((r: any) => boolean)[] = [];
    let del = false;
    const rows = () => tables[t].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      eq: (c: string, v: any) => (where.push((r) => r[c] === v), q),
      in: (c: string, v: any[]) => (where.push((r) => v.includes(r[c])), q),
      order: () => q,
      limit: () => q,
      delete: () => ((del = true), q),
      insert: (rs: any[]) => (tables[t].push(...rs), Promise.resolve({})),
      upsert: (p: any) => {
        tables[t] = tables[t].filter((r) => r.user_id !== p.user_id).concat([p]);
        return Promise.resolve({});
      },
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null }),
      then: (res: any) => {
        const m = rows();
        if (del) {
          tables[t] = tables[t].filter((r) => !m.includes(r));
          return res({});
        }
        return res({ data: m });
      },
    };
    return q;
  };
  const db = {
    from,
    rpc: async (n: string, a: any) => {
      if (n === 'pico_take') {
        if (a.p_commit) state.commits++;
        return { data: state.quota };
      }
      if (n === 'lm_ch_view')
        return {
          data: {
            members: [
              { label: '我', role: 'owner', status: 'accepted', me: true, days: [{ day: 1, score: 100, confirmed: true }, { day: 2, score: 80, confirmed: false }] },
              { label: '小明', role: 'supervisor', status: 'accepted', me: false, days: [] },
            ],
          },
        };
      return { data: null };
    },
  };
  const calls: any[] = [];
  const fetcher: any = async (url: string, init: any) => {
    const body = JSON.parse(init.body);
    calls.push([url.split('/').pop(), body]);
    if (url.endsWith('lm-challenge-ai'))
      return new Response(
        JSON.stringify({
          draft: { process: ['走路 30 分鐘'], restrict_rules: ['不熬夜'], metric_name: '走路分鐘', metric_unit: '分鐘', daily_target: 30, direction: 'up', reason: '溫和起步' },
          // 改過的草稿：lm-challenge-ai 新版會回 usage；舊版沒有，用估計。
          ...(String(body.goal).includes('修改要求') ? { model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 500 } } : {}),
        }),
      );
    if (body.action === 'create') return new Response(JSON.stringify({ challenge_id: 'cid', invites_sent: 2 }));
    if (body.action === 'checkin') return new Response(JSON.stringify({ checkin_id: 'k', day_no: 2, score: 86.7, confirmers_notified: 1 }));
    return new Response('{}', { status: 400 });
  };
  const deps = { now: NOW, fetcher, limit: (t: any) => ({ type: 'text', text: 'LIMIT ' + t.kind }), memberUrl: 'https://m' };
  const say = (text: string) => lmChallengeOA({ type: 'message', message: { type: 'text', text } }, ME, db, deps);
  const tap = (data: string) => lmChallengeOA({ type: 'postback', postback: { data: 'lm_ch=' + data } }, ME, db, deps);
  const raw = (data: string) => lmChallengeOA({ type: 'postback', postback: { data } }, ME, db, deps);
  return { tables, state, calls, say, tap, raw };
}
const chips = (m: any) => (m.quickReply?.items ?? []).map((i: any) => i.action.data);

test('ordinary messages are left to the secretary', async () => {
  const w = world();
  assert.equal(await w.say('明天早上九點看牙醫'), null);
  assert.equal(await w.raw('sec_ic=yao'), null);
});

test('發起挑戰 walks from category to the invites, and AI drafts count once each', async () => {
  const w = world();
  assert.deepEqual(chips((await w.say('發起挑戰'))![0]).slice(0, 4), ['lm_ch=cat:contacts', 'lm_ch=cat:health', 'lm_ch=cat:assets', 'lm_ch=cat:skills']);
  await w.tap('cat:health');
  const draft = (await w.say('每天走路'))![0];
  assert.match(draft.altText, /健康挑戰草稿/);
  await w.say('改成每天 20 分鐘');
  assert.equal(w.calls[1][1].goal, '每天走路（修改要求：每天 20 分鐘）');
  assert.equal(await w.say('明天九點看牙醫'), null, 'other text in the draft step is not taken');
  assert.deepEqual(chips((await w.tap('use'))![0]), ['lm_ch=f:0', 'lm_ch=f:1', 'lm_ch=cancel']);
  await w.tap('f:0');
  await w.tap('r:supervisor');
  await w.tap('f:1');
  assert.deepEqual(chips((await w.tap('r:partner'))![0]), ['lm_ch=d:0', 'lm_ch=d:1', 'lm_ch=d:2', 'lm_ch=cancel']);
  assert.match((await w.tap('d:1'))![0].altText, /12\/17（四） 到 12\/23（三）/);
  assert.match((await w.tap('send'))![0].text, /邀請已送出給 小明、阿華/);
  const create = w.calls.find((c) => c[1].action === 'create')[1].challenge;
  assert.equal(create.owner, ME);
  assert.equal(create.start_date, '2026-12-17');
  assert.deepEqual(create.invitees, [{ member_id: F1, role: 'supervisor' }, { member_id: F2, role: 'partner' }]);
  assert.equal(w.state.commits, 2);
  // 每份草稿的 AI 費用都記進每月額度：第一份沒回 usage 用估計，第二份用實際 usage。
  assert.deepEqual(
    w.tables.pico_ai_usage.map((u) => [u.line_user_id, u.purpose, u.usd]),
    [[ME, 'challenge', 0.011], [ME, 'challenge', 0.007]],
  );
  assert.equal(w.tables.lm_ch_drafts.length, 0);
  assert.match((await w.tap('use'))![0].text, /過期/);
});

test('no allowance: no AI call, the limit card, and the draft is dropped', async () => {
  const w = world();
  w.state.quota = { allowed: false, kind: 'free' };
  await w.say('發起挑戰');
  await w.tap('cat:assets');
  assert.equal((await w.say('存錢'))![0].text, 'LIMIT free');
  assert.equal(w.calls.length, 0);
  assert.equal(w.tables.pico_ai_usage.length, 0);
  assert.equal(w.tables.lm_ch_drafts.length, 0);
});

test('no linked friends: points to 會員中心', async () => {
  const w = world();
  w.tables.pico_links = [];
  const out = (await w.say('發起挑戰'))![0];
  assert.match(out.altText, /還沒有串接朋友/);
  assert.equal(w.tables.lm_ch_drafts.length, 0);
});

test('打卡 records today, asks which one when there are two, and 我的挑戰 shows no raw values', async () => {
  const w = world();
  assert.match((await w.say('打卡 3'))![0].text, /沒有進行中的挑戰/);
  const add = (id: string, goal: string) => {
    w.tables.lm_challenge_members.push({ challenge_id: id, member_id: ME, role: 'owner', status: 'accepted' });
    w.tables.lm_challenges.push({ id, goal, category: 'health', metric_name: '走路分鐘', metric_unit: '分鐘', start_date: '2026-12-15', end_date: '2026-12-21', status: 'active', created_at: id });
  };
  add('c1', '每天走路');
  assert.match((await w.say('打卡 25 分鐘'))![0].text, /第 2 天記下了：25 分鐘（走路分鐘），分數 86\.7/);
  assert.deepEqual(w.calls[0][1], { action: 'checkin', challenge_id: 'c1', member_id: ME, value: 25 });
  add('c2', '每天記帳');
  assert.deepEqual(chips((await w.say('打卡 3'))![0]), ['lm_ch=ck:c1:3', 'lm_ch=ck:c2:3']);
  await w.tap('ck:c2:3');
  assert.equal(w.calls.at(-1)[1].challenge_id, 'c2');
  assert.match((await w.say('打卡'))![0].text, /例如「打卡 3」/);
  const mine = (await w.say('我的挑戰'))![0];
  assert.match(mine.altText, /第 2\/7 天/);
  assert.match(mine.altText, /我　✅⏳/);
});

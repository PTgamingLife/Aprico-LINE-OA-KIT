import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as any).Deno ??= { env: { get: () => undefined } };
const { lmChallengeOA, lmAutoCard, lmAutoTap, lmHasNumber, LM_AUTO_DAILY } = await import('../supabase/functions/_shared/lm-challenge-oa.ts');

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
    lm_challenge_checkins: [],
  };
  const state = { quota: { allowed: true, kind: 'member' } as any, commits: 0, ai: null as any };
  const from = (t: string) => {
    const where: ((r: any) => boolean)[] = [];
    let del = false;
    let counting = false;
    const rows = () => tables[t].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: (_c?: string, o?: any) => ((counting = !!o?.count), q),
      gte: (c: string, v: any) => (where.push((r) => r[c] >= v), q),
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
        return res(counting ? { count: m.length } : { data: m });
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
      if (n === 'lm_ch_board_issue') return { data: 'f'.repeat(48) };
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
    if (url.includes('api.anthropic.com')) {
      const ai = state.ai ?? { match: -1, value: 0 };
      return new Response(JSON.stringify({ model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 400, output_tokens: 20 }, content: [{ type: 'text', text: JSON.stringify(ai) }] }));
    }
    if (url.endsWith('lm-challenge-ai'))
      return new Response(
        JSON.stringify({
          draft: { process: ['走路 30 分鐘'], restrict_rules: ['不熬夜'], metric_name: '走路分鐘', metric_unit: '分鐘', daily_target: 30, direction: 'up', reason: '溫和起步' },
          // 改過的草稿：lm-challenge-ai 新版會回 usage；舊版沒有，用估計。
          ...(String(body.goal).includes('修改要求') ? { model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 500 } } : {}),
        }),
      );
    if (body.action === 'create') return new Response(JSON.stringify({ challenge_id: 'cid', invites_sent: 2 }));
    if (body.action === 'add')
      return body.challenge_id === 'closed'
        ? new Response(JSON.stringify({ error: 'add_closed' }), { status: 400 })
        : new Response(JSON.stringify({ challenge_id: body.challenge_id, status: 'active', day_no: 2, invites_sent: body.invitees.length }));
    if (body.action === 'checkin') return new Response(JSON.stringify({ checkin_id: 'k', day_no: 2, score: 86.7, confirmers_notified: 1 }));
    return new Response('{}', { status: 400 });
  };
  const deps = { now: NOW, fetcher, limit: (t: any) => ({ type: 'text', text: 'LIMIT ' + t.kind }), memberUrl: 'https://m' };
  const say = (text: string) => lmChallengeOA({ type: 'message', message: { type: 'text', text } }, ME, db, deps);
  const tap = (data: string) => lmChallengeOA({ type: 'postback', postback: { data: 'lm_ch=' + data } }, ME, db, deps);
  const raw = (data: string) => lmChallengeOA({ type: 'postback', postback: { data } }, ME, db, deps);
  return { tables, state, calls, say, tap, raw, db, deps, fetcher };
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
  assert.match((await w.tap('send'))![0].text, /邀請排好了，會在 小明、阿華 自己設定的早上或晚上時間送到/);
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
  // 「看圖表」按鈕：兩個挑戰各一個，開 challenge.html，看板 token 放在 # 後面
  const uris = mine.contents.footer.contents.map((b: any) => b.action);
  assert.deepEqual(uris.map((a: any) => a.type), ['uri', 'uri']);
  assert.deepEqual(uris.map((a: any) => a.label), ['📈 每天走路', '📈 每天記帳']);
  assert.equal(uris[0].uri, 'https://ptgaminglife.github.io/Aprico-LINE-OA-KIT/challenge.html#lmb_v=' + 'f'.repeat(48));
});

test('加入挑戰: the owner invites more linked friends within 24 hours, up to 10 in all', async () => {
  const w = world();
  const F3 = 'U' + 'd'.repeat(32);
  w.tables.pico_links.push({ id: 3, owner: ME, friend: F3, status: 'active', nickname: null, their_name: '小美' });
  // 沒有挑戰
  assert.match((await w.say('加入挑戰'))![0].text, /沒有可以加人的挑戰/);
  // 25 小時前送出的挑戰不能加
  w.tables.lm_challenges.push({ id: 'old', owner_id: ME, goal: '早就開始', status: 'active', created_at: new Date(NOW - 25 * 3600000).toISOString() });
  w.tables.lm_challenge_members.push({ challenge_id: 'old', member_id: ME, role: 'owner', status: 'accepted' });
  assert.match((await w.say('加入挑戰'))![0].text, /沒有可以加人的挑戰/);
  // 別人發起、我只是隊友的挑戰也不能加
  w.tables.lm_challenges.push({ id: 'theirs', owner_id: F1, goal: '別人的', status: 'active', created_at: new Date(NOW - 3600000).toISOString() });
  w.tables.lm_challenge_members.push({ challenge_id: 'theirs', member_id: ME, role: 'partner', status: 'accepted' });
  assert.match((await w.say('加入挑戰'))![0].text, /沒有可以加人的挑戰/);
  assert.match((await w.tap('a:theirs'))![0].text, /只有發起人/);
  // 3 小時前送出：F1 已在裡面，F2 婉拒過，只剩 F3 可以邀
  w.tables.lm_challenges.push({ id: 'c9', owner_id: ME, goal: '每天關心朋友', status: 'active', created_at: new Date(NOW - 3 * 3600000).toISOString() });
  w.tables.lm_challenge_members.push(
    { challenge_id: 'c9', member_id: ME, role: 'owner', status: 'accepted' },
    { challenge_id: 'c9', member_id: F1, role: 'partner', status: 'accepted' },
    { challenge_id: 'c9', member_id: F2, role: 'partner', status: 'declined' },
  );
  const [intro, pick] = (await w.say('加入挑戰'))!;
  assert.match(intro.text, /在「每天關心朋友」加人，整組最多 10 人，可以在 12\/17 17:00 前邀請/);
  assert.deepEqual(chips(pick), ['lm_ch=f:0', 'lm_ch=cancel']);
  assert.match(pick.text, /最多 8 位/);
  await w.tap('f:0');
  // 只剩一位朋友可選：選完角色就直接送出，不用選日期
  const done = (await w.tap('r:partner'))![0];
  assert.match(done.text, /已邀請 小美 加入「每天關心朋友」/);
  assert.match(done.text, /現在第 2 天/);
  const add = w.calls.find((c) => c[1].action === 'add')[1];
  assert.deepEqual(add, { action: 'add', challenge_id: 'c9', owner: ME, invitees: [{ member_id: F3, role: 'partner' }] });
  assert.equal(w.tables.lm_ch_drafts.length, 0);
  assert.equal(w.state.commits, 0, '加人不扣額度');
  // 滿 10 人
  for (let i = 0; i < 8; i++) w.tables.lm_challenge_members.push({ challenge_id: 'c9', member_id: 'x' + i, role: 'partner', status: 'invited' });
  assert.match((await w.tap('a:c9'))![0].text, /已經 10 人/);
  // 「我的挑戰」按鈕不需要草稿
  assert.match((await w.tap('mine'))![0].altText, /我的挑戰/);
});

test('加入挑戰: 兩個以上可加人的挑戰先選一個；後端說超過 24 小時就告訴發起人', async () => {
  const w = world();
  for (const id of ['closed', 'c2'])
    w.tables.lm_challenges.push({ id, owner_id: ME, goal: '挑戰' + id, status: 'pending', created_at: new Date(NOW - 3600000).toISOString() }),
      w.tables.lm_challenge_members.push({ challenge_id: id, member_id: ME, role: 'owner', status: 'accepted' });
  assert.deepEqual(chips((await w.say('加入挑戰'))![0]), ['lm_ch=a:closed', 'lm_ch=a:c2', 'lm_ch=cancel']);
  await w.tap('a:closed');
  await w.tap('f:0');
  await w.tap('r:supervisor');
  assert.match((await w.tap('done'))![0].text, /超過 24 小時/);
});

test('聊天自動打卡：先免費篩，符合才問 AI，判斷是就跳確認卡；只有本人按得動', async () => {
  assert.equal(lmHasNumber('今天好累'), false);
  assert.equal(lmHasNumber('一起吃飯吧'), false);
  assert.equal(lmHasNumber('今天關心了三個朋友'), true);
  assert.equal(lmHasNumber('走了 5000 步'), true);
  assert.equal(lmHasNumber('喝了兩杯水'), true);
  const w = world();
  const o = { aiKey: 'k', now: NOW, fetcher: w.fetcher };
  const ai = () => w.calls.filter((c) => c[0] === 'messages').length;
  // 沒有進行中的挑戰：不問 AI
  assert.equal(await lmAutoCard(w.db, ME, '今天關心了 4 個朋友', o), null);
  assert.equal(ai(), 0);
  const ch = '11111111-2222-3333-4444-555555555555';
  w.tables.lm_challenge_members.push({ challenge_id: ch, member_id: ME, role: 'owner', status: 'accepted' });
  w.tables.lm_challenges.push({ id: ch, goal: '每天關心五個朋友', category: 'contacts', metric_name: '主動關心朋友人數', metric_unit: '人', daily_target: 3, direction: 'up', start_date: '2026-12-15', end_date: '2026-12-21', status: 'active', created_at: '2026-12-15T00:00:00Z' });
  // 沒數字：不問 AI
  assert.equal(await lmAutoCard(w.db, ME, '今天跟小明聊很久', o), null);
  assert.equal(ai(), 0);
  // AI 說不是
  assert.equal(await lmAutoCard(w.db, ME, '明天 3 點開會', o), null);
  assert.equal(ai(), 1);
  assert.deepEqual(w.tables.pico_ai_usage.map((u) => u.purpose), ['challenge_auto']);
  // AI 說是：私訊卡片寫挑戰名稱和第幾天
  w.state.ai = { match: 0, value: 4 };
  const card = await lmAutoCard(w.db, ME, '今天關心了四個朋友', o);
  assert.match(card.altText, /要把 4 人 記到「每天關心五個朋友」第 2 天嗎/);
  const ak = card.contents.footer.contents[0].action.data;
  assert.equal(ak, `lm_ch=ak:${ch}:4:${ME}`);
  // 群組卡片不寫挑戰內容
  const g = await lmAutoCard(w.db, ME, '今天關心了四個朋友', { ...o, group: true, who: async () => 'Poting' });
  assert.match(g.altText, /Poting，要把 4 人 記到你的挑戰今天嗎？只有你本人按得動/);
  assert.doesNotMatch(g.altText, /關心五個朋友/);
  // 別人按：不打卡
  assert.match((await lmAutoTap(ak.slice(6), F1, w.db, w.deps, true))[0].text, /不是給你的/);
  assert.equal(w.calls.filter((c) => c[1].action === 'checkin').length, 0);
  // 本人在群組按：打卡、回覆不寫挑戰內容
  const done = (await lmAutoTap(ak.slice(6), ME, w.db, w.deps, true))[0].text;
  assert.match(done, /記好了，第 2 天/);
  assert.doesNotMatch(done, /主動關心/);
  assert.deepEqual(w.calls.find((c) => c[1].action === 'checkin')[1], { action: 'checkin', challenge_id: ch, member_id: ME, value: 4 });
  // 私訊按「記進去」走一般打卡回覆；「不是」不打卡
  assert.match((await w.tap(`ak:${ch}:4:${ME}`))![0].text, /第 2 天記下了：4 人/);
  assert.match((await w.tap(`an:${ME}`))![0].text, /沒有記/);
  // 今天已確認：不再問
  const before = ai();
  w.tables.lm_challenge_checkins.push({ challenge_id: ch, member_id: ME, day_no: 2, confirmed_by: F1 });
  assert.equal(await lmAutoCard(w.db, ME, '又關心了 2 個', o), null);
  assert.equal(ai(), before);
  w.tables.lm_challenge_checkins = [];
  // 沒額度：不問 AI
  w.state.quota = { allowed: false, kind: 'member', reason: 'month' };
  assert.equal(await lmAutoCard(w.db, ME, '關心了 2 個', o), null);
  assert.equal(ai(), before);
  w.state.quota = { allowed: true, kind: 'member' };
  // 每天上限
  for (let i = 0; i < LM_AUTO_DAILY; i++) w.tables.pico_ai_usage.push({ line_user_id: ME, purpose: 'challenge_auto', at: new Date(NOW).toISOString() });
  assert.equal(await lmAutoCard(w.db, ME, '關心了 2 個', o), null);
  assert.equal(ai(), before);
});

test('群組裡開始的草稿，私訊打字不會接上；「+1」不會被當成聊天打卡', async () => {
  const w = world();
  w.tables.lm_ch_drafts.push({ user_id: ME, step: 'goal', data: { group: 'C' + '1'.repeat(32), category: 'health' }, expires_at: new Date(NOW + 600000).toISOString() });
  assert.equal(await w.say('每天走路'), null);
  assert.equal(w.calls.length, 0);
  assert.equal(await lmAutoCard(w.db, ME, '+1', { aiKey: 'k', now: NOW, fetcher: w.fetcher }), null);
  assert.equal(w.calls.length, 0);
});

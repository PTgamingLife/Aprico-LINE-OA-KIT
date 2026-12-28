import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as any).Deno ??= { env: { get: () => undefined } };
const { lmChallengeOA, lmAutoCard, lmAutoTap, lmHasNumber, lmMaybeEdit, lmSaidCard, lmSaidRecord, LM_ASK_MAX, LM_AUTO_DAILY } = await import('../supabase/functions/_shared/lm-challenge-oa.ts');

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
    pico_users: [{ line_user_id: ME, pico_photo: null, pico_photo_until: null, pico_pick: null, pico_pick_until: null }],
  };
  const state = { quota: { allowed: true, kind: 'member' } as any, commits: 0, ai: null as any, edit: false, onDraft: null as null | (() => Promise<any>) };
  const from = (t: string) => {
    const where: ((r: any) => boolean)[] = [];
    let del = false;
    let counting = false;
    let patch: any = null;
    const rows = () => tables[t].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: (_c?: string, o?: any) => ((counting = !!o?.count), q),
      gte: (c: string, v: any) => (where.push((r) => r[c] >= v), q),
      eq: (c: string, v: any) => (where.push((r) => r[c] === v), q),
      in: (c: string, v: any[]) => (where.push((r) => v.includes(r[c])), q),
      order: () => q,
      limit: () => q,
      delete: () => ((del = true), q),
      update: (p: any) => ((patch = p), q),
      insert: (rs: any[]) => (tables[t].push(...rs), Promise.resolve({})),
      upsert: (p: any) => {
        tables[t] = tables[t].filter((r) => r.user_id !== p.user_id).concat([p]);
        return Promise.resolve({});
      },
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null }),
      then: (res: any) => {
        const m = rows();
        if (patch) m.forEach((r) => Object.assign(r, patch));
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
      const ai = body.model.includes('haiku') ? { edit: state.edit } : state.ai ?? { match: -1, value: 0 };
      return new Response(JSON.stringify({ model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 400, output_tokens: 20 }, content: [{ type: 'text', text: JSON.stringify(ai) }] }));
    }
    if (url.endsWith('lm-challenge-ai')) {
      const during = state.onDraft;
      state.onDraft = null;
      await during?.();
      return new Response(
        JSON.stringify({
          draft: { process: ['走路 30 分鐘'], restrict_rules: ['不熬夜'], metric_name: '走路分鐘', metric_unit: '分鐘', daily_target: 30, direction: 'up', reason: '溫和起步' },
          // 改過的草稿：lm-challenge-ai 新版會回 usage；舊版沒有，用估計。
          ...(body.edits ? { goal: body.goal + '（改' + body.edits.length + '）', model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 500 } } : {}),
        }),
      );
    }
    if (body.action === 'create') return new Response(JSON.stringify({ challenge_id: 'cid', invites_sent: 2 }));
    if (body.action === 'add')
      return body.challenge_id === 'closed'
        ? new Response(JSON.stringify({ error: 'add_closed' }), { status: 400 })
        : new Response(JSON.stringify({ challenge_id: body.challenge_id, status: 'active', day_no: 2, invites_sent: body.invitees.length }));
    if (body.action === 'checkin') return new Response(JSON.stringify({ checkin_id: 'k', day_no: 2, score: 86.7, confirmers_notified: 1 }));
    return new Response('{}', { status: 400 });
  };
  const deps = { now: NOW, aiKey: 'k', fetcher, limit: (t: any) => ({ type: 'text', text: 'LIMIT ' + t.kind }), memberUrl: 'https://m' };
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
  await w.tap('mo:habit');
  const draft = (await w.say('每天走路'))![0];
  assert.match(draft.altText, /健康挑戰草稿/);
  await w.say('改成每天 20 分鐘');
  assert.equal(w.calls[1][1].goal, '每天走路');
  assert.equal(w.calls[1][1].user_id, ME, '私訊的草稿照舊讀自己的大腦');
  assert.deepEqual(w.calls[1][1].edits, ['改成每天 20 分鐘']);
  assert.equal(w.calls[1][1].prev.metric_name, '走路分鐘');
  assert.equal(await w.say('明天九點看牙醫'), null, 'other text in the draft step is not taken');
  assert.deepEqual(chips((await w.tap('use'))![0]), ['lm_ch=solo', 'lm_ch=f:0', 'lm_ch=f:1', 'lm_ch=cancel']);
  await w.tap('f:0');
  await w.tap('r:supervisor');
  await w.tap('f:1');
  assert.deepEqual(chips((await w.tap('r:partner'))![0]), ['lm_ch=d:0', 'lm_ch=d:1', 'lm_ch=d:2', 'lm_ch=cancel']);
  assert.match((await w.tap('d:1'))![0].altText, /12\/17（四） 到 12\/23（三）/);
  assert.match((await w.tap('send'))![0].text, /12\/17（四）開始第 1 輪。邀請會在 小明、阿華 自己設定的早上或晚上時間送到/);
  const create = w.calls.find((c) => c[1].action === 'create')[1].challenge;
  assert.equal(create.owner, ME);
  assert.deepEqual([create.lm_rules, create.lm_mode, create.lm_setup], [2, 'habit', {}]);
  assert.equal(create.start_date, '2026-12-17');
  assert.deepEqual(create.invitees, [{ member_id: F1, role: 'supervisor' }, { member_id: F2, role: 'partner' }]);
  assert.equal(w.state.commits, 2);
  // 每份草稿的 AI 費用都記進每月額度：第一份沒回 usage 用估計，第二份用實際 usage。
  assert.deepEqual(
    w.tables.pico_ai_usage.filter((u) => u.line_user_id).map((u) => [u.line_user_id, u.purpose, u.usd]),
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

test('沒有串接的朋友也能發起：自己做，直接選開始日', async () => {
  const w = world();
  w.tables.pico_links = [];
  await w.say('發起挑戰');
  await w.tap('cat:assets');
  await w.say('每天記帳');
  assert.deepEqual(chips((await w.tap('use'))![0]), ['lm_ch=d:0', 'lm_ch=d:1', 'lm_ch=d:2', 'lm_ch=cancel']);
  assert.match((await w.tap('d:0'))![0].altText, /一個人做，自己打卡就算數/);
  const done = (await w.tap('send'))![0].text;
  assert.match(done, /今天開始第 1 輪/);
  assert.doesNotMatch(done, /邀請/);
  assert.deepEqual(w.calls.find((c) => c[1].action === 'create')[1].challenge.invitees, []);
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
  for (const t of ['+1', '+1 參加']) assert.equal(await lmAutoCard(w.db, ME, t, { aiKey: 'k', now: NOW, fetcher: w.fetcher }), null);
  assert.equal(w.calls.length, 0);
});

const CH = '11111111-2222-3333-4444-555555555555';
const CH2 = '22222222-2222-3333-4444-555555555555';
function withChallenge(over: any = {}, w = world()) {
  const id = over.id ?? CH;
  w.tables.lm_challenge_members.push({ challenge_id: id, member_id: ME, role: 'owner', status: 'accepted' });
  w.tables.lm_challenges.push({ id, goal: '每天跟五位朋友打招呼', category: 'contacts', metric_name: '打招呼人數', metric_unit: '人', daily_target: 5, direction: 'up', start_date: '2026-12-15', end_date: '2026-12-21', status: 'active', created_at: '2026-12-15T00:00:00Z', ...over });
  const o = { aiKey: 'k', now: NOW, fetcher: w.fetcher };
  return { ...w, said: (t: string) => lmSaidCard(w.db, ME, t, o), auto: (t: string) => lmAutoCard(w.db, ME, t, o), ai: () => w.calls.filter((c) => c[0] === 'messages'), user: w.tables.pico_users[0], checkins: () => w.calls.filter((c) => c[1].action === 'checkin').length };
}
const acts = (m: any) => (m.contents.footer?.contents ?? []).map((b: any) => b.action.data);

test('哪些話算「記到挑戰」：問做法、邀人、別天、取消、提醒都不算', () => {
  for (const t of ['這張能放到挑戰嗎？', '幫我記到挑戰裡', '這張記到我的挑戰', '這個加到挑戰', '幫我放進健康挑戰', '挑戰幫我記一下', '幫我打卡', '幫我打卡五個人', '這樣算打卡嗎', '這張可以算挑戰嗎'])
    assert.equal(lmSaidRecord(t), 'ask', t);
  for (const t of ['我的挑戰是每天問候五位 這就是五位', '今天挑戰完成 40 分鐘']) assert.equal(lmSaidRecord(t), 'done', t);
  for (const t of ['挑戰怎麼打卡？', '要怎麼記到挑戰', '把小明加進挑戰', '我想加入挑戰', '不要記到挑戰', '昨天的可以記到挑戰嗎', '晚上九點提醒我記到挑戰', '傳到挑戰群組', '我的挑戰', '打卡 3', '挑戰好難喔', '這是挑戰第三天', '明天三點看牙醫', '幫我打卡上班', '記得買牛奶'])
    assert.equal(lmSaidRecord(t), null, t);
});

test('照片後說「這張能放到挑戰嗎」：沒有數字也給確認卡（先放每日目標），按了才打卡；打字「記進去」再給同一張', async () => {
  const w = withChallenge();
  Object.assign(w.user, { pico_photo: '聊天列表，很多人傳了照片', pico_photo_until: new Date(NOW + 300000).toISOString() });
  const card = await w.said('這張能放到挑戰嗎？');
  assert.match(card.altText, /要把 5 人 記到「每天跟五位朋友打招呼」第 2 天嗎/);
  assert.match(card.altText, /這是每日目標，我還不確定你今天的數字/);
  assert.deepEqual(acts(card), [`lm_ch=ak:${CH}:5:${ME}`, `lm_ch=an:${ME}`]);
  // 照片描述有給 AI 看，並交代不能用猜的
  const sent = w.ai()[0][1];
  assert.match(sent.messages[0].content, /聊天列表/);
  assert.match(sent.system, /never count or estimate/);
  // 打字說「記進去」：再給一次卡，還是要按才打卡
  assert.deepEqual(acts(await w.said('記進去')), acts(card));
  assert.equal(w.checkins(), 0);
  assert.equal(w.ai().length, 1, '再給卡片不用再問 AI');
  await w.tap(acts(card)[0].slice(6));
  assert.equal(w.checkins(), 1);
  // 過了 10 分鐘，「記進去」照平常處理
  w.user.pico_pick_until = new Date(NOW - 1).toISOString();
  assert.equal(await w.said('記進去'), null);
});

test('「我的挑戰是…這就是五位」：不再被當成「我的挑戰」指令擋掉；「幫我記到挑戰裡」不用 AI 就給卡', async () => {
  const w = withChallenge();
  w.state.ai = { match: 0, value: 5 };
  const t = '我的挑戰是每天問候五位 這就是五位';
  for (const card of [await w.said(t), await w.auto(t)]) assert.deepEqual(acts(card), [`lm_ch=ak:${CH}:5:${ME}`, `lm_ch=an:${ME}`]);
  // 聊天自動卡出來後打字「記進去」，帶的是那個數字，不是每日目標
  w.state.ai = { match: 0, value: 4 };
  await w.auto('今天問候了四個朋友');
  assert.equal(acts(await w.said('記進去'))[0], `lm_ch=ak:${CH}:4:${ME}`);
  const n = w.ai().length;
  assert.equal(acts(await w.said('幫我記到挑戰裡'))[0], `lm_ch=ak:${CH}:5:${ME}`);
  assert.equal(w.ai().length, n);
  // 指令和「打卡 3」照舊不跳卡
  for (const c of ['我的挑戰', '我的挑戰！', '發起挑戰', '打卡 3', '打卡3']) assert.equal(await w.auto(c), null, c);
  // AI 說不是在回報：照平常處理，也不再問第二次
  w.state.ai = { match: -1, value: 0 };
  assert.equal(await w.said('挑戰完成三天了'), false);
});

test('兩個挑戰讓他選；今天記過會說會改成多少；「最多」型不先填數字；沒有挑戰、已確認、沒額度都有回覆', async () => {
  const w = withChallenge();
  withChallenge({ id: CH2, goal: '每天走路', metric_unit: '分鐘', daily_target: 30 }, w as any);
  w.tables.lm_challenge_checkins.push({ challenge_id: CH, member_id: ME, day_no: 2, value: 3, confirmed_by: null });
  const two = await w.said('記到挑戰');
  assert.deepEqual(acts(two), [`lm_ch=ak:${CH}:5:${ME}`, `lm_ch=ak:${CH2}:30:${ME}`, `lm_ch=an:${ME}`]);
  assert.match(two.altText, /今天已經記了 3 人，按了會改成 5 人/);
  const down = withChallenge({ goal: '少喝飲料', metric_unit: '杯', daily_target: 1, direction: 'down' });
  const d = await down.said('記到挑戰');
  assert.deepEqual(acts(d), []);
  assert.match(d.altText, /打「打卡 數字」/);
  // 沒額度：不問 AI，還是給卡
  const poor = withChallenge();
  poor.state.quota = { allowed: false, kind: 'member' };
  assert.equal(acts(await poor.said('今天五個人記到挑戰')).length, 2);
  assert.equal(poor.ai().length, 0);
  // 今天已確認／沒有挑戰
  poor.tables.lm_challenge_checkins.push({ challenge_id: CH, member_id: ME, day_no: 2, value: 5, confirmed_by: F1 });
  assert.match((await poor.said('記到挑戰')).text, /已經確認過/);
  const none = world();
  assert.match((await lmSaidCard(none.db, ME, '記到挑戰', { aiKey: 'k', now: NOW, fetcher: none.fetcher })).text, /沒有進行中的挑戰/);
});

/** 走到草稿那一步；ai() 是問過幾次「是不是在改草稿」，drafts() 是送去寫草稿的內容。 */
async function atDraft() {
  const w = world();
  await w.say('發起挑戰');
  await w.tap('cat:health');
  await w.tap('mo:habit');
  await w.say('每天走路');
  return {
    ...w,
    ai: () => w.calls.filter((c) => c[0] === 'messages').length,
    drafts: () => w.calls.filter((c) => c[0] === 'lm-challenge-ai').map((c) => c[1]),
    draft: () => w.tables.lm_ch_drafts[0],
  };
}

test('口語修改：不用「改成」開頭；前幾次的修改和目前的草稿都一起帶，重新產生也不會不見', async () => {
  const w = await atDraft();
  assert.match(JSON.stringify(w.draft().data.ai), /走路 30 分鐘/);
  w.state.edit = true;
  const one = (await w.say('每天 20 分鐘就好'))![0];
  assert.match(one.altText, /挑戰草稿/);
  const two = JSON.stringify((await w.say('皮可，不要跑步'))![0]);
  assert.match(two, /你說過的修改：每天 20 分鐘就好／不要跑步/);
  assert.match(two, /前面改過的會留著/);
  await w.say('改成晚上做');
  const all = ['每天 20 分鐘就好', '不要跑步', '改成晚上做'];
  assert.deepEqual(w.drafts().map((b) => b.edits), [undefined, all.slice(0, 1), all.slice(0, 2), all]);
  assert.ok(w.drafts()[3].prev.process.length, '從目前的草稿改起');
  assert.equal(w.ai(), 2, '「改成…」不用問 AI');
  // 目標跟著改，之後送出的就是新的目標
  assert.match(w.draft().data.goal, /^每天走路（改1）/);
  await w.tap('regen');
  assert.deepEqual(w.drafts()[4].edits, all);
  assert.equal(w.drafts()[4].prev, undefined, '重新產生是重做一份');
  // 是修改：判斷的費用記在自己；一次修改算一則
  assert.equal(w.tables.pico_ai_usage.filter((u) => u.purpose === 'route' && u.line_user_id === ME).length, 2);
  assert.equal(w.state.commits, 5);
  // 「用這個」照舊
  assert.deepEqual(chips((await w.tap('use'))![0]), ['lm_ch=solo', 'lm_ch=f:0', 'lm_ch=f:1', 'lm_ch=cancel']);
  assert.equal(await w.say('太難了，簡單一點'), null, '按了用這個就不再當修改');
});

test('草稿階段說別的事：交回原本的功能，草稿不動，不扣他的額度', async () => {
  const w = await atDraft();
  const before = JSON.stringify(w.draft().data.ai);
  const expires = w.draft().expires_at;
  assert.equal(await w.say('明天早上九點看牙醫'), null);
  assert.equal(w.ai(), 1);
  assert.equal(w.drafts().length, 1);
  assert.equal(w.state.commits, 1, '只有第一份草稿算則數');
  assert.equal(JSON.stringify(w.draft().data.ai), before);
  assert.equal(w.draft().expires_at, expires, '聊別的不延長草稿');
  assert.deepEqual(w.tables.pico_ai_usage.filter((u) => u.purpose === 'route').map((u) => u.line_user_id), [null]);
  // 指令、回應、提醒、網址、「+1」、標別人：連 AI 都不問
  for (const t of ['行事曆', '待辦', '整理', '好', '謝謝', '改備忘 A改成B', '明天早上9點提醒我回電', '看這個 https://a.b/c', '+1', '+1 參加', '👍👍']) assert.equal(await w.say(t), null, t);
  assert.equal(w.ai(), 1);
  assert.equal(lmMaybeEdit('不要跑步', { message: { mention: { mentionees: [{ type: 'user', userId: F1 }] } } }), false);
  assert.equal(lmMaybeEdit('不要跑步', { message: { mention: { mentionees: [{ type: 'user', isSelf: true }] } } }), true);
  // AI 壞掉：當成不是
  const dead = await lmChallengeOA({ type: 'message', message: { type: 'text', text: '不要跑步' } }, ME, w.db, { ...w.deps, fetcher: (async () => new Response('{}', { status: 500 })) as any });
  assert.equal(dead, null);
  // 沒有草稿時完全不問
  await w.tap('cancel');
  assert.equal(await w.say('每天 20 分鐘就好'), null);
  assert.equal(w.ai(), 1);
});

test('同一份草稿問 AI 有上限；到了上限「改成…」還是能改', async () => {
  const w = await atDraft();
  for (let i = 0; i < LM_ASK_MAX + 5; i++) await w.say('今天天氣真好');
  assert.equal(w.ai(), LM_ASK_MAX);
  await w.say('改成每天 10 分鐘');
  assert.deepEqual(w.drafts()[1].edits, ['改成每天 10 分鐘']);
  await w.say('今天天氣真好');
  assert.equal(w.ai(), LM_ASK_MAX + 1, '改過一次就重算');
});

test('連續說兩句：後面那句帶著兩次修改，前面那份不回；中途按了「用這個」或取消不會被蓋回來', async () => {
  const w = await atDraft();
  w.state.edit = true;
  let second: any = null;
  w.state.onDraft = async () => {
    second = await lmChallengeOA({ type: 'message', message: { type: 'text', text: '不要跑步' } }, ME, w.db, { ...w.deps, now: NOW + 1500 });
  };
  assert.deepEqual(await w.say('每天 20 分鐘就好'), [], '前面那份不回');
  assert.match(JSON.stringify(second[0]), /每天 20 分鐘就好／不要跑步/);
  assert.deepEqual(w.draft().data.edits, ['每天 20 分鐘就好', '不要跑步']);
  assert.equal(w.state.commits, 2, '沒給他看的那份不算則數');
  // 想的時候按了「用這個」
  w.state.onDraft = () => w.tap('use');
  assert.match((await w.say('再簡單一點'))![0].text, /已經按了「用這個」/);
  assert.equal(w.draft().step, 'friends');
  // 想的時候取消
  const c = await atDraft();
  c.state.onDraft = () => c.tap('cancel');
  assert.deepEqual(await c.say('改成散步'), []);
  assert.equal(c.tables.lm_ch_drafts.length, 0);
});

test('沒額度時說修改：給額度用完的卡，原本的草稿還在，可以按「用這個」', async () => {
  const w = await atDraft();
  w.state.quota = { allowed: false, kind: 'free' };
  assert.equal((await w.say('改成每天 20 分鐘'))![0].text, 'LIMIT free');
  assert.equal(w.drafts().length, 1);
  assert.deepEqual(chips((await w.tap('use'))![0]), ['lm_ch=solo', 'lm_ch=f:0', 'lm_ch=f:1', 'lm_ch=cancel']);
});

test('改版前還沒作廢的草稿（data.edit）也接得上', async () => {
  const w = await atDraft();
  const d = w.draft().data;
  delete d.edits;
  d.edit = '不要跑步';
  await w.say('改成每天 20 分鐘');
  assert.deepEqual(w.drafts()[1].edits, ['不要跑步', '改成每天 20 分鐘']);
});

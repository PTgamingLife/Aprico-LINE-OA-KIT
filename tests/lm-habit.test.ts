import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as any).Deno ??= { env: { get: () => undefined } };
const M = await import('../supabase/functions/_shared/lm-habit-model.ts');
const { lmHabitMornings, lmHabitNights, lmHabitSay, lmHabitTap } = await import('../supabase/functions/_shared/lm-habit.ts');
const { lmChallengeOA, lmGroupOA } = await import('../supabase/functions/_shared/lm-challenge-oa.ts');
const { obFlush } = await import('../supabase/functions/_shared/aprico-ob.ts');
const { pclInbound, pclOutbound } = await import('../supabase/functions/_shared/pico-chatlog.ts');

const ME = 'U' + 'a'.repeat(32);
const ID = '00000000-0000-4000-8000-000000000001';
const NIGHT = Date.parse('2027-01-06T21:00:00+08:00'); // 第 3 天晚上
const day = (d: number, v: number, ok = v > 0, r = 1) => ({ r, d, v, ok });
const rv = (d: number, a: any, k = 'night', r = 1) => ({ id: 'x', r, d, k, a });
const habit = (o: any = {}): any => ({
  id: ID, member: ME, role: 'owner', goal: '每天走路', category: 'health', mode: 'habit', setup: {}, process: '每天走路 30 分鐘\n穿好鞋先出門', metric: '走路分鐘', unit: '分鐘',
  base: 30, target: 30, direction: 'up', status: 'active', round: 1, start: '2027-01-04', end: '2027-01-10', day: 3, joined: 1, paused: false, muted: false, remind: 'both', asked: false,
  players: 1, total: 2, rounds: [{ r: 1, s: '2027-01-04', e: '2027-01-10' }], days: [day(1, 30), day(2, 30)], rv: [], ...o,
});
const people = (o: any = {}) => habit({ goal: '每天聯絡 3 個人', category: 'contacts', mode: 'contacts', setup: { count: 3, purpose: '找合作' }, metric: '聯絡人數', unit: '人', base: 3, target: 3, ...o });
const weight = (o: any = {}) => habit({ goal: M.LM_WEIGHT_GOAL, mode: 'weight', setup: { minutes: 20 }, metric: '完成項數', unit: '項', base: 2, target: 2, ...o });
const labels = (m: any): string[] => {
  const out: string[] = [];
  const walk = (x: any) => {
    if (!x || typeof x !== 'object') return;
    if (x.action) out.push(x.action.label);
    else Object.values(x).forEach(walk);
  };
  walk(m);
  return out;
};

function world(list: any[]) {
  const writes: any[] = [];
  const tables: Record<string, any[]> = { lm_health_profiles: [], lm_health_logs: [], ob_queue: [], lm_ch_drafts: [], lm_challenge_members: [], lm_challenges: [], pico_links: [] };
  const db = {
    rpc: async (n: string, a: any) => {
      if (n === 'lm_habit_load') return { data: list.filter((h) => a.p_users.includes(h.member) && (h.status === 'active' || a.p_ended)) };
      if (n === 'lm_rv_set') {
        const h = list.find((x) => x.id === a.p_ch);
        let r = h.rv.find((x: any) => x.r === h.round && x.d === a.p_day && x.k === a.p_kind);
        if (!r) h.rv.push((r = rv(a.p_day, {}, a.p_kind, h.round)));
        Object.assign(r.a, a.p_patch);
        return { data: { ok: true, id: 'x', answers: { ...r.a } } };
      }
      writes.push([n, a]);
      if (n === 'lm_ch_renew') return { data: { ok: true, round: 2, start_date: '2027-01-11' } };
      if (n === 'lm_ch_pause') return { data: { ok: true, frozen: true, day_no: 3 } };
      return { data: { ok: true } };
    },
    from: (t: string) => {
      const where: any[] = [];
      let patch: any = null;
      const q: any = {
        select: () => q, gte: () => q, order: () => q, limit: () => q, is: () => q,
        eq: (c: string, v: any) => (where.push((r: any) => r[c] === v), q),
        in: (c: string, v: any[]) => (where.push((r: any) => v.includes(r[c])), q),
        update: (p: any) => ((patch = p), writes.push(['update ' + t, p]), q),
        insert: async (r: any) => (writes.push(['insert ' + t, r]), { error: null }),
        upsert: async (r: any) => (writes.push(['upsert ' + t, r]), (tables[t] = [r].flat()), { error: null }),
        delete: () => (writes.push(['delete ' + t]), (tables[t] = []), q),
        maybeSingle: async () => ({ data: (tables[t] ?? []).find((r) => where.every((w) => w(r))) ?? null }),
        then: (ok: any) => ok({ data: patch ? null : (tables[t] ?? []).filter((r) => where.every((w) => w(r))), error: null }),
      };
      return q;
    },
  };
  const checks: any[] = [];
  const deps: any = {
    now: NIGHT, memberUrl: 'https://m', regate: async () => [{ type: 'text', text: 'GATE' }], mine: async () => [{ type: 'text', text: 'MINE' }],
    checkin: async (ch: string, _u: string, value: number, d: number) => {
      checks.push([ch, value, d]);
      const h = list.find((x) => x.id === ch);
      if (!h) return { day_no: d, score: 100 };
      h.days = [...h.days.filter((x: any) => !(x.d === d && x.r === h.round)), day(d, value, value > 0, h.round)];
      h.total = h.days.filter((x: any) => x.ok).length;
      return { day_no: d, rules: 2, done: value > 0, total: h.total };
    },
  };
  const say = (t: string) => lmHabitSay(t, ME, db, deps, async () => []);
  const tap = (p: string) => lmHabitTap(p, ME, db, deps);
  return { db, deps, writes, tables, checks, say, tap };
}

test('連續天數：今天沒打卡從昨天算、休息日跳過、上一輪接著算；漏天數不算休息日和回答過的', () => {
  assert.equal(M.lmStreak(habit()), 2);
  assert.equal(M.lmStreak(habit({ day: 4, rv: [rv(2, { plan: 'rest' })], days: [day(1, 30), day(2, 30)] })), 2);
  const two = { round: 2, day: 2, days: [day(6, 30), day(7, 30), day(1, 30, true, 2)], rounds: [{ r: 1, s: '2027-01-04', e: '2027-01-10' }, { r: 2, s: '2027-01-11', e: '2027-01-17' }] };
  assert.equal(M.lmStreak(habit(two)), 3);
  assert.equal(M.lmStreak(habit({ ...two, rounds: [two.rounds[0], { r: 2, s: '2027-01-20', e: '2027-01-26' }] })), 1, '中間有空就重新算');
  assert.equal(M.lmMissed(habit({ days: [] })), 2);
  assert.equal(M.lmMissed(habit({ days: [], joined: 3 })), 0, '晚加入的前面不算');
  assert.equal(M.lmMissed(habit({ day: 4, days: [], rv: [rv(3, { miss: 'keep' })] })), 0);
});

test('減量：整數至少差 1；「最多」型是放寬；連兩晚難度或辛苦 4 以上自動減', () => {
  assert.equal(M.lmScale({ base: 1, target: 1, direction: 'up' }, 'half'), 1);
  assert.equal(M.lmScale({ base: 3, target: 3, direction: 'up' }, 'more'), 4);
  assert.equal(M.lmScale({ base: 60, target: 60, direction: 'down' }, 'half'), 90);
  assert.equal(M.lmAmount(habit({ rv: [rv(1, { hard: 4 }), rv(2, { feel: 5 })] })), 21);
  assert.equal(M.lmAmount(habit({ rv: [rv(1, { hard: 3 }), rv(2, { feel: 5 })] })), 30);
});

test('早上每一類不同；漏做不責備；休息日、暫停、關掉提醒都不催', () => {
  assert.match(M.lmMorningText(people()), /今天聯絡 3 人，目的是找合作。先想好第一個找誰/);
  assert.match(M.lmMorningText(people({ days: [day(1, 3)] })), /傳一句近況給一個人就算有做/);
  assert.match(M.lmMorningText(habit({ days: [] })), /目標減半/);
  assert.match(M.lmMorningText(habit({ category: 'assets', mode: 'assets', days: [day(1, 3)] })), /中午 12 點前打「補打卡 數字」/);
  assert.match(M.lmMorningText(habit({ rv: [rv(2, { plan: 'rest' })] })), /休息日/);
  assert.match(M.lmMorningText(habit({ rv: [rv(2, { plan: 'text', plan_text: '早一站下車' })] })), /你昨晚的計畫：早一站下車/);
  for (const o of [{ paused: true }, { muted: true }, { remind: 'night' }, { day: 8 }, { status: 'pending' }]) assert.equal(M.lmMorningText(habit(o)), '', JSON.stringify(o));
  const w = M.lmMorningText(weight(), { metric: 'weight', band: 'lose', logs: [{ day: '2027-01-04', value: 70 }] });
  assert.match(w, /今天兩件事/);
  assert.doesNotMatch(w, /70|減重|大卡|達標|少一點就是進步/, '不顯示體重、不評論');
});

test('晚上：人脈、健康每晚都給；資產、專長打過卡就不給；連漏三天只問一次', () => {
  const night = (h: any) => M.lmNightCard(h);
  assert.match(night(people())!.card.title, /人脈復盤/);
  assert.equal(night(people({ days: [day(1, 3), day(2, 3), day(3, 0)] })), null, '今天沒聯絡就不問三題');
  const h = JSON.stringify(night(habit())!.card);
  for (const s of ['執行難度', '身體感覺', '明天計畫', '自己打一句']) assert.ok(h.includes(s), s);
  const asset = { category: 'assets', mode: 'assets' };
  assert.match(night(habit(asset))!.card.alt, /還沒記/);
  assert.equal(night(habit({ ...asset, days: [day(1, 3), day(2, 3), day(3, 3)] })), null);
  assert.match(JSON.stringify(night(habit({ category: 'skills', mode: 'skills' }))), /10 分鐘的短版/);
  assert.equal(night(habit({ days: [] }))!.ask, true);
  assert.equal(night(habit({ days: [], asked: true })), null);
  assert.equal(night(habit({ rv: [rv(2, { plan: 'rest' })] })), null);
  // 還沒登記的做法先用同類別的預設；職場英文的晚上由 lm-vocab.ts 給單字卡，這裡不另外問。
  assert.match(JSON.stringify(night(habit({ category: 'skills', mode: 'guitar' }))), /短版/);
  assert.equal(night(habit({ category: 'skills', mode: 'english' })), null);
});

test('第 7 天：每一類都有總結和續輪；減重的體重只在卡片裡，通知那一行看不到', () => {
  const all = Array.from({ length: 6 }, (_, i) => day(i + 1, i === 3 ? 0 : 3));
  const c = M.lmNightCard(people({ day: 7, total: 6, days: [...all, day(7, 3)], rv: [rv(1, { circle: 'core', energy: 6, value: '介紹會計師' }), rv(2, { circles: { core: 1, ally: 1, light: 1 }, energy: -4 }), rv(7, { circle: 'ally', energy: 1, value: '' })] }))!.card;
  const s = JSON.stringify(c);
  assert.match(s, /聯絡了 18 人次/);
  assert.match(s, /核心 4、可合作 4、淺交 1/);
  assert.match(s, /平均能量 \+1，最高是週一 \+6，最低是週二 -4/);
  assert.match(s, /介紹會計師/);
  assert.deepEqual(labels(M.lmDraw(c)), ['照舊續輪', '改人數', '改目的', '先暫停']);
  const a = JSON.stringify(M.lmNightCard(habit({ category: 'assets', mode: 'assets', day: 7 })));
  assert.match(a, /哪一筆花得最值得/);
  assert.match(JSON.stringify(M.lmNightCard(habit({ category: 'skills', mode: 'skills', day: 7 }))), /這週學會了什麼/);
  const w = M.lmDraw(M.lmNightCard(weight({ round: 2, day: 7, start: '2027-01-11' }), { metric: 'weight', band: 'lose', logs: [{ day: '2027-01-05', value: 72 }, { day: '2027-01-12', value: 70.5 }, { day: '2027-01-14', value: 70.4 }] })!.card);
  assert.match(JSON.stringify(w.contents), /體重本輪平均 70\.5 公斤（2 次），上一輪平均 72 公斤/);
  assert.match(JSON.stringify(w.contents), /諮詢醫師/, '每週降超過 1 公斤要提醒');
  assert.doesNotMatch(w.altText, /體重|減重|\d{2}/);
});

test('畫出來的卡片：按鈕字 20 字內、data 300 字內、復盤的答案不放進 data 以外的地方', () => {
  for (const h of [habit(), people(), weight(), people({ days: [day(3, 3)], rv: [rv(3, { circle: 'core' })] }), habit({ day: 7 }), habit({ category: 'assets', mode: 'assets', day: 7 })]) {
    const card = M.lmDraw(M.lmNightCard(h)!.card);
    const s = JSON.stringify(card);
    assert.ok(s.length < 30000);
    for (const m of s.matchAll(/"data":"([^"]*)"/g)) assert.ok(m[1].length <= 300 && m[1].startsWith('lm_ch='), m[1]);
    assert.ok(labels(card).every((l) => l.length >= 1 && l.length <= 20));
  }
  const energy = M.lmDraw(M.lmContactsAsk(people({ days: [day(3, 3)], rv: [rv(3, { circle: 'core' })] }))!);
  assert.equal(labels(energy).length, 22, '-10 到 +10 加略過');
  assert.equal(energy.contents.size, 'giga');
});

test('人脈三題：按一題接下一題；打字也可以；寫好的能存成待辦', async () => {
  const w = world([people()]);
  let m = await w.tap(`hb:v:${ID}:3:3`);
  assert.match(m[0].text, /第 3 天有做，累積 3／66 天/);
  assert.match(m[1].altText, /哪一圈/);
  assert.match((await w.say('各圈人數：核心 1、可合作 2、淺交 0'))![0].altText, /能量/);
  assert.match((await w.say('+6'))![0].altText, /什麼價值/);
  m = (await w.say('人脈復盤：介紹會計師給他們'))!;
  assert.deepEqual(m[0].quickReply.items.map((i: any) => i.action.label), ['存成待辦', '不用']);
  assert.match((await w.tap(`hb:t:${ID}:3`))[0].text, /存進待辦/);
  assert.equal(w.writes.find((x) => x[0] === 'insert pico_events')[1][0].title, '介紹會計師給他們');
  assert.equal(await w.say('+6'), null, '沒在問能量時，數字照平常處理');
  assert.equal(await w.say('明天計畫：去開會'), null, '沒按「自己打一句」就是一般記事');
});

test('健康三題：按完才回一句；太累先休息；連三天輕鬆只問不自動加；減重不加', async () => {
  const easy = { hard: 1, feel: 2, plan: 'same' };
  const w = world([habit({ rv: [rv(1, { ...easy }), rv(2, { ...easy })], days: [day(1, 30), day(2, 30), day(3, 30)] })]);
  assert.deepEqual(await w.tap(`hb:q:${ID}:3:hard:1`), []);
  assert.deepEqual(await w.tap(`hb:q:${ID}:3:feel:2`), []);
  const done = await w.tap(`hb:q:${ID}:3:plan:same`);
  assert.match(done[0].text, /明天照舊/);
  assert.match(done[1].altText, /要不要加一點/);
  const t = world([weight({ rv: [rv(1, { ...easy }), rv(2, { ...easy })], days: [day(1, 2), day(2, 2), day(3, 2)] })]);
  assert.match((await t.tap(`hb:q:${ID}:3:feel:5`))[0].text, /先休息/);
  await t.tap(`hb:q:${ID}:3:feel:1`);
  await t.tap(`hb:q:${ID}:3:hard:1`);
  assert.equal((await t.tap(`hb:q:${ID}:3:plan:same`)).length, 1);
});

test('續輪、減半、暫停、提醒時段', async () => {
  const w = world([habit({ day: 7 })]);
  assert.match((await w.tap(`hb:n:${ID}:less`))[0].text, /第 2 輪 1\/11 開始。每天改成 21 分鐘/);
  assert.equal(w.writes.at(-1)[1].p.target, 21);
  await w.tap(`hb:m:${ID}:half`);
  assert.deepEqual(w.writes.at(-1), ['update lm_challenge_members', { lm_asked_at: null, lm_target: 15 }]);
  assert.match((await w.say('暫停挑戰'))![0].text, /先暫停/);
  assert.match(JSON.stringify(await w.say('挑戰提醒')), /都要/);
  await w.tap(`hb:rm:${ID}:night`);
  assert.deepEqual(w.writes.at(-1)[1], { lm_remind: 'night', lm_muted: false });
  // 減得太快時按「加一點」只會照舊續。
  const f = world([weight({ round: 2, day: 7, start: '2026-12-31' })]);
  f.tables.lm_health_profiles = [{ lm_user_id: ME, lm_metric: 'weight', lm_band: 'lose', lm_height_cm: 165 }];
  f.tables.lm_health_logs = [['2026-12-25', 75], ['2027-01-01', 73], ['2027-01-04', 73]].map(([lm_day, lm_value]) => ({ lm_user_id: ME, lm_metric: 'weight', lm_day, lm_value }));
  assert.match((await f.tap(`hb:n:${ID}:more`)).at(-1).text, /先不要再加量/);
  assert.equal(f.writes.find((x) => x[0] === 'lm_ch_renew')[1].p.setup, undefined);
});

test('體重只收正在做減重的人、只收選的那一項；提到不吃、催吐就停下來先關心', async () => {
  const none = world([]);
  for (const t of ['體重 68.5', '我好幾天沒吃了', '一天只吃 900 大卡']) assert.equal(await none.say(t), null, t);
  const w = world([weight()]);
  w.tables.lm_health_profiles = [{ lm_user_id: ME, lm_metric: 'weight', lm_band: 'lose', lm_height_cm: 165 }];
  assert.match((await w.say('體脂 30'))![0].text, /只記這一項/);
  assert.match((await w.say('體重 6850'.slice(0, 6)))![0].text, /再確認/);
  assert.match((await w.say('體重 68.5'))![0].text, /只有你看得到/);
  assert.match((await w.say('一天只吃 900 大卡'))![0].text, /每日最低量/);
  const care = (await w.say('我昨天又催吐了'))![0].text;
  assert.match(care, /1925/);
  assert.doesNotMatch(care, /公斤|大卡/);
  assert.equal(w.writes.at(-1)[0], 'lm_ch_pause');
  assert.match((await w.say('體重 45'))![0].text, /低於健康範圍/);
});

test('發起減重：先同意、過安全題；過輕、未成年、懷孕、飲食失調都不開，也不留數字', async () => {
  const w = world([]);
  const deps: any = { now: NIGHT, limit: () => ({}), memberUrl: 'https://m', fetcher: async () => { throw Error('不該叫 AI'); } };
  const say = (text: string) => lmChallengeOA({ type: 'message', message: { type: 'text', text } }, ME, w.db, deps);
  const tap = (d: string) => lmChallengeOA({ type: 'postback', postback: { data: 'lm_ch=' + d } }, ME, w.db, deps);
  const toBody = async () => {
    await say('發起挑戰');
    await tap('cat:health');
    assert.match(JSON.stringify(await tap('mo:weight')), /同意，開始/);
    await tap('ok:consent');
    await tap('me:bodyfat');
  };
  await toBody();
  assert.match((await say('170 50'))![0].altText, /先不做減重/);
  assert.doesNotMatch(JSON.stringify(w.tables.lm_ch_drafts), /170|50/);
  for (const k of ['minor', 'preg', 'ed']) {
    await toBody();
    await say('165 70');
    assert.match((await tap('sa:' + k))![0].altText, /先不做減重/, k);
    assert.doesNotMatch(JSON.stringify(w.tables.lm_ch_drafts), /165|minor|preg|"ed"/);
  }
  assert.ok(!w.writes.some((x) => x[0] === 'lm_health_open'));
  await toBody();
  await say('165 60');
  assert.match((await tap('sa:none'))![0].text, /只做維持和體能，不設減重目標/);
  const open = w.writes.find((x) => x[0] === 'lm_health_open')[1].p;
  assert.deepEqual([open.band, open.metric], ['keep', 'bodyfat']);
  // 一般習慣說要減重：不叫 AI，指到減重瘦身。
  await say('發起挑戰');
  await tap('cat:health');
  await tap('mo:habit');
  assert.match((await say('我要瘦5公斤'))![0].altText, /不記體重和熱量/);
});

test('群組的健康不收體重目標', async () => {
  const w = world([]);
  const deps: any = { now: NIGHT, limit: () => ({}), memberUrl: 'https://m', gid: 'C' + '1'.repeat(32), who: async () => '小明', fetcher: async () => { throw Error('不該叫 AI'); } };
  const say = (text: string) => lmGroupOA({ type: 'message', message: { type: 'text', text } }, ME, w.db, deps);
  await say('發起挑戰');
  await lmGroupOA({ type: 'postback', postback: { data: 'lm_ch=cat:health' } }, ME, w.db, deps);
  assert.match((await say('一起減肥瘦五公斤'))![0].text, /群組的健康挑戰只做一般習慣/);
  assert.equal(w.tables.lm_ch_drafts[0].step, 'goal', '可以直接再說一次');
});

test('早晚提醒併進原本那一次推播；晚上最多 3 張卡；問過就記下來', async () => {
  const w = world([people(), habit({ id: ID.replace('1', '2') }), habit({ days: [] }), habit(), habit()]);
  assert.match((await lmHabitMornings(w.db, [ME], NIGHT)).get(ME)!, /另外還有 2 個挑戰/);
  const cards = (await lmHabitNights(w.db, [ME], NIGHT)).get(ME)!;
  assert.equal(cards.length, 3);
  assert.equal(w.writes.filter((x) => x[0] === 'update lm_challenge_members').length, 1);
  const sent: any[] = [];
  assert.equal(await obFlush(w.db, async (_to: string, m: any[]) => sent.push(m), ME, '🌙 明天的行程', NIGHT, cards), 1);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].map((m: any) => m.type), ['text', 'flex']);
  assert.equal(sent[0][1].contents.contents.length, 3);
  assert.equal((await lmHabitNights(w.db, [], NIGHT)).size, 0);
});

test('對話紀錄不留身體數值、復盤答案和飲食狀況', () => {
  const inn = (text: string) => pclInbound({ type: 'message', source: { type: 'user', userId: ME }, message: { type: 'text', text } })!.text;
  for (const t of ['體重 68.5', '內臟脂肪：9', '165 68', '身高165 體重68', '人脈復盤：介紹會計師', '能量 +6', '我昨天催吐了', '好幾天沒吃']) assert.equal(inn(t), '[挑戰的個人紀錄]', t);
  for (const t of ['明天九點看牙醫', '打卡 3', '體重計在哪買', '3 5 開會', '能量飲料買一箱']) assert.equal(inn(t), t);
  assert.doesNotMatch(pclOutbound(ME, [{ type: 'text', text: '記好了。這一輪平均 68.5 公斤（2 次），上一輪 70 公斤。' }])!.text, /68|70/);
});

test('太少的熱量才提醒；身高體重看得懂常見寫法', () => {
  assert.equal(M.lmTooLittle('一天只吃 900 大卡'), true);
  assert.equal(M.lmTooLittle('這個便當 900 大卡'), false);
  assert.equal(M.lmTooLittle('每天吃 1800 大卡'), false);
  assert.deepEqual(M.lmHeightWeight('身高 1.65 體重 68'), { height: 165, weight: 68 });
  assert.equal(M.lmHeightWeight('68'), null);
});

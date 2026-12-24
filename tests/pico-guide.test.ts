import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
process.env.APRICO_BUILD_CENTER_OPEN = 'true';
import { GUIDE_INSTRUCTIONS, isHowTo, PICO_GUIDE } from '../supabase/functions/_shared/pico-guide.ts';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { PICO_INSTRUCTIONS } from '../supabase/functions/_shared/aprico-sec-pico.ts';
import { TOUR_INSTRUCTIONS } from '../supabase/functions/_shared/aprico-tour.ts';

const src = (f: string) => readFileSync(new URL(`../supabase/functions/_shared/${f}`, import.meta.url), 'utf8');

test('questions about how to use 皮可 are recognised; ordinary ones are not', () => {
  for (const t of [
    '在群組要啟動要說什麼？',
    '群組要怎麼用',
    '皮可可以做什麼',
    '你有什麼功能？',
    '怎麼發起挑戰',
    '打卡要怎麼打？',
    '會員有什麼好處？',
    '卜卦怎麼用',
    '有哪些指令',
    '教我用短影音',
    '請問推薦朋友有什麼優惠',
  ])
    assert.equal(isHowTo(t), true, t);
  for (const t of ['我這週有什麼事？', '明天九點看牙醫', '週五下午三點開會', '記得繳停車費', '老婆的鞋子穿 24 號', '今天好累'])
    assert.equal(isHowTo(t), false, t);
});

test('every command in the guide is one the code really answers', () => {
  const group = src('aprico-sec-group.ts');
  for (const w of ['加入', '退出', '整理', '說明']) assert.match(group, new RegExp(`ask === '${w}'`), w);
  const lm = src('lm-challenge-oa.ts');
  for (const w of ['發起挑戰', '我的挑戰', '取消挑戰']) assert.match(lm, new RegExp(`'${w}'`), w);
  assert.match(lm, /打卡/);
  const sec = src('aprico-secretary.ts');
  for (const w of ["CAL_WORD = '行事曆'", "TODO_WORD = '待辦'", "GAME_WORD = '小遊戲'", "PICO_WORD = '皮可'", "text === '整理'"]) assert.ok(sec.includes(w), w);
  assert.match(src('aprico-iching.ts'), /卜卦/);
  for (const w of ['皮可 加入', '皮可 整理', '皮可 退出', '皮可 說明', '發起挑戰', '打卡 3', '我的挑戰', '行事曆', '待辦', '整理', '卜卦', '小遊戲', '👥 群組'])
    assert.ok(PICO_GUIDE.includes(w), w);
  // 知識挖礦（專注）已下架，不要教。
  assert.doesNotMatch(PICO_GUIDE, /專注|知識挖礦/);
});

test('both AI prompts know how-to questions are answered from the guide', () => {
  assert.match(TOUR_INSTRUCTIONS, /guide \(when given\)/);
  assert.match(GUIDE_INSTRUCTIONS, /not from records/);
  assert.match(PICO_INSTRUCTIONS, /how to use you/);
});

const U = 'U' + 'b'.repeat(32);
function fixture(take: any[]) {
  const sent: any[] = [];
  const bodies: string[] = [];
  const db = {
    rpc: async (name: string) => ({ data: name === 'pico_take' ? take.shift() : null }),
    from: () => {
      const q: any = {
        select: () => q, eq: () => q, gte: () => q, lte: () => q, in: () => q, update: () => q, order: () => q, is: () => q,
        maybeSingle: async () => ({ data: null }),
        limit: (n: number) => (n === 1 ? q : Promise.resolve({ data: [] })),
        insert: async () => ({ error: null }),
      };
      return q;
    },
  };
  const fetcher = async (_u: any, init: any) => {
    bodies.push(String(init.body));
    return new Response(
      JSON.stringify({
        model: 'claude-sonnet-5-5', id: 'm', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 },
        content: [{ type: 'text', text: JSON.stringify({ kind: 'ask', events: [], todos: [], memos: [], remind: { time: '', text: '' }, reply: '在群組說「皮可 加入」就可以了。' }) }],
      }),
    );
  };
  const deps = { authenticated: true, db, aiKey: 'k', fetcher, now: () => Date.parse('2026-12-19T08:54:00Z'), reply: async (_t: string, m: any[]) => void sent.push(...m) };
  return { deps, sent, bodies };
}
const msg = (text: string) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', text } });
const member = () => [{ allowed: true, kind: 'member', day_pct: 90, month_pct: 95 }, { allowed: true, kind: 'member', day_pct: 89, month_pct: 95 }];

test('「在群組要啟動要說什麼？」: the guide goes to the AI and the answer comes back at once', async () => {
  const f = fixture(member());
  await secretaryGateway(msg('在群組要啟動要說什麼？'), f.deps);
  assert.equal(f.bodies.length, 1);
  const body = JSON.parse(f.bodies[0]);
  const all = JSON.stringify(body);
  assert.match(all, /皮可 加入/); // the guide is in the input
  assert.match(all, /not from records/); // and the rule to use it
  assert.match(JSON.stringify(f.sent), /秘書的回答/);
  assert.match(JSON.stringify(f.sent), /皮可 加入/);
});

test('a how-to question without 「？」 is answered too, not kept for 整理', async () => {
  const f = fixture(member());
  await secretaryGateway(msg('群組要怎麼啟動皮可'), f.deps);
  assert.equal(f.bodies.length, 1);
  assert.match(JSON.stringify(f.sent), /秘書的回答/);
});

test('an ordinary question does not carry the guide (no extra cost)', async () => {
  const f = fixture(member());
  await secretaryGateway(msg('我這週有什麼事？'), f.deps);
  assert.equal(f.bodies.length, 1);
  assert.doesNotMatch(f.bodies[0], /皮可 加入/);
});

test('questions about price, trial, reminders and other assistants are recognised; a to-do is not', () => {
  for (const t of ['我先詢問你一下，你免費試用是多久', '這個是免費的？', '那我先問一下你們現在是怎麼收費的', '時間到了你會提醒我嗎', '你知道LINE的boba，他是免費的，他一樣是AI助理'])
    assert.equal(isHowTo(t), true, t);
  for (const t of ['記得繳健身房會員費', '明天下午三點開會', '提醒我週五繳費']) assert.equal(isHowTo(t), false, t);
});

test('the facts are always given (price, trial, reminders, cancelling, other assistants) and match the product', async () => {
  const { PICO_FACTS, FACTS_INSTRUCTIONS } = await import('../supabase/functions/_shared/pico-guide.ts');
  const { TOUR_SUMMARY } = await import('../supabase/functions/_shared/aprico-tour.ts');
  for (const w of ['NT$180', '3 天免費試用', '每週有一點免費額度', '試用中和會員會推播', '不會在每個行程開始前', '確認刪除', '不批評']) assert.ok(PICO_FACTS.includes(w), w);
  assert.match(TOUR_SUMMARY, /3 天免費試用/);
  assert.match(TOUR_SUMMARY, /NT\$180/);
  assert.match(FACTS_INSTRUCTIONS, /never criticise/);
  const f = fixture(member());
  await secretaryGateway(msg('我這週有什麼事？'), f.deps);
  assert.match(f.bodies[0], /NT\$180/); // even an ordinary question has the facts
  assert.doesNotMatch(f.bodies[0], /皮可 加入/); // but not the whole guide
});

test('the tour does not nag when someone asks a question or chats', async () => {
  const { tourNext } = await import('../supabase/functions/_shared/aprico-tour.ts');
  for (const k of ['ask', 'note'] as const) {
    const n = tourNext(2, k);
    assert.doesNotMatch(n.text, /原本想讓你試試|也可以試試|問秘書/);
    assert.match(n.text, /下一步（3\/5）/);
  }
  assert.match(tourNext(5, 'ask').text, /這是「問秘書」功能/);
  assert.match(tourNext(2, 'event').text, /也可以試試「記待辦」/);
});

test('費用分兩次：the first time someone asks about cost there is no price; the second time there is', async () => {
  const { hasPrice, isPriceAsk, noPrice, PICO_FACTS, PRICE_FIRST_REPLY } = await import('../supabase/functions/_shared/pico-guide.ts');
  for (const t of ['這個是免費的？', '那我先問一下你們現在是怎麼收費的', '你免費試用是多久', '會員費多少？']) assert.equal(isPriceAsk(t), true, t);
  for (const t of ['記得繳健身房會員費', '明天下午三點開會', '我這週有什麼事？']) assert.equal(isPriceAsk(t), false, t);
  assert.equal(hasPrice(noPrice(PICO_FACTS)), false);
  assert.equal(hasPrice(noPrice(PICO_GUIDE)), false);
  assert.match(noPrice(PICO_FACTS), /3 天免費試用/); // the trial itself can still be told
  // First time: no price reaches the AI, a price in the answer is replaced, the time is kept.
  const f = fixture(member());
  const updates: any[] = [];
  const from0 = f.deps.db.from;
  (f.deps.db as any).from = () => {
    const q: any = from0();
    q.update = (v: any) => (updates.push(v), q);
    return q;
  };
  (f.deps as any).fetcher = async (_u: any, init: any) => (
    f.bodies.push(String(init.body)),
    new Response(JSON.stringify({ model: 'm', id: 'm', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ kind: 'ask', events: [], todos: [], memos: [], remind: { time: '', text: '' }, reply: '每月 NT$180。' }) }] }))
  );
  await secretaryGateway(msg('這個是免費的？'), f.deps);
  assert.equal(hasPrice(f.bodies[0]), false);
  assert.ok(JSON.stringify(f.sent).includes(PRICE_FIRST_REPLY));
  assert.doesNotMatch(JSON.stringify(f.sent), /NT\$180。/);
  assert.ok(updates.some((u) => u.price_asked_at));
  // Second time: the price is there.
  const g = fixture(member());
  const from1 = g.deps.db.from;
  (g.deps.db as any).from = () => {
    const q: any = from1();
    let cols = '';
    const sel = q.select;
    q.select = (c: string) => ((cols = c), sel(c));
    q.maybeSingle = async () => ({ data: cols === 'price_asked_at' ? { price_asked_at: '2026-12-21T16:00:00Z' } : null });
    return q;
  };
  await secretaryGateway(msg('那你們怎麼收費？'), g.deps);
  assert.match(g.bodies[0], /NT\$180/);
});

test('自己的方案：「我現在到期日到幾號？」 gets this user\'s own plan, with the date', async () => {
  const { accountFacts, isAccountAsk } = await import('../supabase/functions/_shared/pico-guide.ts');
  for (const t of ['我現在到期日到幾號？', '我的試用到什麼時候', '我還剩多少額度', '我是會員嗎？']) assert.equal(isAccountAsk(t), true, t);
  for (const t of ['明天下午三點開會', '記得續費健身房', '週五到期的報告要交', '我的報告週五到期']) assert.equal(isAccountAsk(t), false, t);
  const now = Date.parse('2026-12-21T16:00:00Z');
  assert.match(accountFacts({ paid: true, paidUntil: '2027-01-20', monthPct: 80, dayPct: 90, now }), /會員到期：2027\/01\/20/);
  assert.match(accountFacts({ kind: 'trial', trialUntil: '2026-12-24T16:00:00Z', dayPct: 70, now }), /試用到期：2026\/12\/25（週五）00:00/);
  assert.match(accountFacts({ kind: 'free', left: 4, now }), /本週免費額度還剩約 4%/);
  // Through the gateway: the plan is read for this user and goes to the AI; the answer comes at once.
  const f = fixture(member());
  const rpcs: any[] = [];
  const rpc0 = f.deps.db.rpc;
  (f.deps.db as any).rpc = async (name: string, a: any) => {
    rpcs.push([name, a]);
    if (name === 'line_oa_kit_quota_status') return { data: { paid: true, paidUntil: '2027-01-20', percentLeft: 77 } };
    if (name === 'pico_user') return { data: { trial_until: null } };
    return rpc0(name);
  };
  await secretaryGateway(msg('我現在到期日到幾號'), f.deps);
  assert.ok(rpcs.some(([n, a]) => n === 'line_oa_kit_quota_status' && a.p_subject === U));
  assert.match(f.bodies[0], /會員到期：2027\/01\/20/);
  assert.match(f.bodies[0], /本月 AI 額度還剩約 77%/);
  assert.match(JSON.stringify(f.sent), /秘書的回答/);
  // An ordinary question does not read the plan.
  const g = fixture(member());
  await secretaryGateway(msg('我這週有什麼事？'), g.deps);
  assert.doesNotMatch(g.bodies[0], /會員到期/);
});

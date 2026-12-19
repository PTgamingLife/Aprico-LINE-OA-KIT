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

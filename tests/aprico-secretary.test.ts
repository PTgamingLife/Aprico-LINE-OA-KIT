import { test } from 'node:test';
import assert from 'node:assert/strict';
// 這兩支測試涵蓋「有自建 OA」的行為：以建置中心開放模式執行（關閉模式見 aprico-closed.test.ts）。
process.env.APRICO_BUILD_CENTER_OPEN = 'true';
import {
  cleanEvents,
  eventLine,
  refCode,
  secretaryGateway,
} from '../supabase/functions/_shared/aprico-secretary.ts';

const U = 'U' + 'a'.repeat(32);
const ai = (payload: unknown) => async () =>
  new Response(
    JSON.stringify({
      model: 'claude-sonnet-5-5',
      id: 'm',
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 10 },
      content: [{ type: 'text', text: JSON.stringify(payload) }],
    }),
  );
// Several AI calls in a row (皮可 sorts first, then the usual answer); the last payload repeats.
const aiSeq = (...payloads: unknown[]) => async () => ai(payloads.length > 1 ? payloads.shift() : payloads[0])();
function fixture(take: any[], refer: any = { ok: false, error: 'unknown' }, ownOa = false, here = false) {
  const sent: any[] = [],
    pushed: any[] = [],
    saved: any[] = [],
    calls: any[] = [];
  const db = {
    rpc: async (name: string, args: any) => {
      calls.push([name, args]);
      if (name === 'pico_take') return { data: take.shift() };
      if (name === 'pico_refer') return { data: refer };
      return { data: null };
    },
    from: (table?: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        gte: () => q,
        lte: () => q,
        in: () => q,
        update: () => q,
        order: () => q,
        is: () => q,
        maybeSingle: async () => ({ data: ownOa ? { project_id: 'p', settings: { here } } : null }),
        limit: (n: number) => (n === 1 ? q : Promise.resolve({ data: saved })),
        insert: async (rows: any) => (table === 'pico_ai_usage' || saved.push(...[rows].flat()), { error: null }),
      };
      return q;
    },
  };
  const deps = (fetcher?: any) => ({
    authenticated: true,
    db,
    aiKey: 'k',
    fetcher,
    now: () => Date.parse('2026-11-24T04:00:00Z'), // Tuesday noon in Taipei
    reply: async (_t: string, m: any[]) => void sent.push(...m),
    push: async (to: string, m: any[]) => void pushed.push([to, ...m]),
  });
  return { db, deps, sent, pushed, saved, calls };
}
const msg = (text: string) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', text } });

test('referral codes: 4 characters, optional APR- prefix, no look-alikes', () => {
  assert.equal(refCode('apr-7k2m'), '7K2M');
  assert.equal(refCode('APR 7K2M'), '7K2M');
  assert.equal(refCode('APR-7K1M'), '');
  assert.equal(refCode('7K2M'), ''); // a bare word is a normal message
});

test('events from the AI are validated before they are saved', () => {
  const e = cleanEvents({
    events: [
      { date: '2026-11-27', time: '15:00', title: ' 開會 ' },
      { date: 'friday', time: '', title: 'x' },
      { date: '2026-11-28', time: '25:00', title: '看牙醫' },
    ],
  });
  assert.deepEqual(e, [
    { day: '2026-11-27', time: '15:00', title: '開會' },
    { day: '2026-11-28', time: '', title: '看牙醫' },
  ]);
  assert.equal(eventLine(e[0]), '11/27（五） 15:00 開會');
});

const turn = (over: object) => ({ kind: 'note', events: [], todos: [], memos: [], remind: { time: '', text: '' }, reply: '好的', ...over });

test('a message is answered, saved and only then counted; the tour says which step is next', async () => {
  const f = fixture([{ allowed: true, kind: 'free', left: 5 }, { allowed: true, kind: 'free', left: 4 }]);
  const ok = await secretaryGateway(
    msg('週五下午三點開會'),
    f.deps(ai(turn({ kind: 'event', events: [{ date: '2026-11-27', time: '15:00', title: '開會' }] }))),
  );
  assert.equal(ok, true);
  assert.deepEqual(f.saved, [{ line_user_id: U, kind: 'event', day: '2026-11-27', time: '15:00', title: '開會', amount: null }]);
  assert.deepEqual(f.calls.map((c) => [c[0], c[1].p_commit]), [
    ['pico_take', false],
    ['pico_take', true],
  ]);
  const sent = JSON.stringify(f.sent);
  assert.match(sent, /已記下行程/);
  assert.match(sent, /這是「記行程」功能/);
  assert.match(sent, /下一步（2\/5）：待辦事項交給我/);
  assert.match(sent, /記得繳停車費/); // the chip for step 2
  assert.equal(f.sent.length, 1);
});

test('the five steps: each kind is saved for what it is, and the fifth ends with a summary', async () => {
  // Step 2, todo; step 3, memo (with the new SQL `used` says which step it is).
  const e = fixture([{ allowed: true, kind: 'free', left: 14, used: 1 }, { allowed: true, kind: 'free', left: 13, used: 2 }]);
  await secretaryGateway(msg('記得繳停車費'), e.deps(ai(turn({ todos: ['繳停車費'] }))));
  assert.deepEqual(e.saved.map((r) => [r.kind, r.title]), [['todo', '繳停車費']]);
  assert.match(JSON.stringify(e.sent), /已加入待辦/);
  assert.match(JSON.stringify(e.sent), /下一步（3\/5）：想記住的事/);
  const n = fixture([{ allowed: true, kind: 'free', left: 13, used: 2 }, { allowed: true, kind: 'free', left: 12, used: 3 }]);
  await secretaryGateway(msg('老婆的鞋子穿 24 號'), n.deps(ai(turn({ memos: ['老婆的鞋子 24 號'] }))));
  assert.deepEqual(n.saved.map((r) => [r.kind, r.title]), [['memo', '老婆的鞋子 24 號']]);
  assert.match(JSON.stringify(n.sent), /已記下備忘/);
  assert.match(JSON.stringify(n.sent), /下一步（4\/5）/);
  // Step 4, reminder: shown as a demonstration and said to be one.
  const r = fixture([{ allowed: true, kind: 'free', left: 2 }, { allowed: true, kind: 'free', left: 1 }]);
  await secretaryGateway(msg('每天早上八點提醒我喝水'), r.deps(ai(turn({ remind: { time: '08:00', text: '喝水' } }))));
  assert.deepEqual([r.saved[0].kind, r.saved[0].time, r.saved[0].title], ['remind', '08:00', '喝水']);
  assert.match(JSON.stringify(r.sent), /不會真的傳提醒/);
  // Off script: step 3 expects a todo but a calendar entry arrives; it is still kept.
  const o = fixture([{ allowed: true, kind: 'free', left: 3 }, { allowed: true, kind: 'free', left: 2 }]);
  await secretaryGateway(msg('明天九點看牙醫'), o.deps(ai(turn({ events: [{ date: '2026-11-25', time: '09:00', title: '看牙醫' }] }))));
  assert.equal(o.saved[0].kind, 'event');
  assert.match(JSON.stringify(o.sent), /這一步原本想讓你試試「記備忘」/);
  // Step 5, a question: answered from records, nothing saved, then the summary card.
  const q = fixture([{ allowed: true, kind: 'free', left: 1 }, { allowed: true, kind: 'free', left: 0 }]);
  let seen = '';
  await secretaryGateway(
    msg('我這週有什麼事？'),
    q.deps(async (_u: any, init: any) => ((seen = String(init.body)), ai(turn({ kind: 'ask', reply: '週五 15:00 開會。' }))())),
  );
  assert.match(seen, /records/);
  assert.equal(q.saved.length, 0);
  assert.equal(q.sent.length, 3);
  assert.match(JSON.stringify(q.sent[0]), /秘書的回答/);
  assert.match(JSON.stringify(q.sent[1]), /五項功能都試過了/);
  assert.match(JSON.stringify(q.sent[1]), /member\.html/);
  assert.match(JSON.stringify(q.sent[2]), /之後直接跟皮可說話就好/);
  assert.equal(q.sent[2].quickReply.items[0].action.text, '皮可'); // one tap shows the commands
  // Members are not on the tour.
  const m = fixture([{ allowed: true, kind: 'member', left: 19 }, { allowed: true, kind: 'member', left: 18 }]);
  await secretaryGateway(msg('我明天有什麼事？'), m.deps(aiSeq({ type: 'question' }, turn({ kind: 'ask', reply: '明天沒有行程。' }))));
  assert.doesNotMatch(JSON.stringify(m.sent), /下一步|這是「/);
});

test('the AI reply is validated: bad amounts, times and kinds never reach the database', async () => {
  const { cleanTurn, rowsOf } = await import('../supabase/functions/_shared/aprico-tour.ts');
  const t = cleanTurn({ kind: 'event', events: [], todos: [], memos: ['', ' 晚餐 200 ', 5], remind: { time: '25:00', text: 'x' }, reply: 'ok' });
  assert.equal(t.kind, 'memo'); // what was found decides, not what the AI claims
  assert.deepEqual(t.memos, ['晚餐 200', '5']);
  assert.equal(t.remind, null);
  assert.equal(cleanTurn({ kind: 'drop tables', reply: 'x' }).kind, 'note');
  assert.deepEqual(rowsOf(cleanTurn({ kind: 'ask', reply: 'x' }), U, '2026-11-24'), []);
});

test('when the AI fails nothing is counted; when the allowance is used up the AI is not called', async () => {
  const f = fixture([{ allowed: true, kind: 'free', left: 5 }]);
  await secretaryGateway(msg('明天開會'), f.deps(async () => new Response('{}', { status: 500 })));
  assert.equal(f.calls.length, 1);
  assert.match(JSON.stringify(f.sent[0]), /不會扣/);
  const g = fixture([{ allowed: false, kind: 'free', left: 0 }]);
  let called = false;
  await secretaryGateway(msg('再一則'), g.deps(async () => ((called = true), new Response('{}'))));
  assert.equal(called, false);
  assert.match(JSON.stringify(g.sent[0]), /這週的免費額度用完了/);
  assert.match(JSON.stringify(g.sent[0]), /member\.html/);
});

test('「專注」: 專注訓練 is off for now, says so; free, no AI', async () => {
  const f = fixture([]);
  assert.equal(await secretaryGateway(msg('專注'), f.deps()), true);
  assert.equal(f.calls.length, 0);
  assert.match(JSON.stringify(f.sent[0]), /專注訓練目前暫停開放/);
  assert.doesNotMatch(JSON.stringify(f.sent[0]), /tab=focus/);
});

test('「小遊戲」 opens 小遊戲專區 (not on the menu); free, no AI', async () => {
  const f = fixture([]);
  assert.equal(await secretaryGateway(msg('小遊戲'), f.deps()), true);
  assert.equal(f.calls.length, 0);
  assert.match(JSON.stringify(f.sent[0]), /小遊戲專區.*打開小遊戲.*games\.html/);
});

test('行事曆 is free; a referral code credits the friend and tells them', async () => {
  const f = fixture([], { ok: true, referrer: 'U' + 'b'.repeat(32), refs: 1 });
  await secretaryGateway(msg('行事曆'), f.deps());
  assert.equal(f.calls.length, 0);
  // Like 行事曆 in their own OA: the next 7 days and a button to the 行事曆 page.
  assert.match(JSON.stringify(f.sent[0]), /接下來 7 天沒有行程/);
  assert.match(JSON.stringify(f.sent[0]), /打開行事曆.*tab=records&view=calendar/);
  await secretaryGateway(msg('待辦'), f.deps());
  assert.equal(f.calls.length, 0);
  assert.match(JSON.stringify(f.sent[1]), /待辦備忘.*打開待辦備忘.*view=notes/);
  await secretaryGateway(msg('APR-7K2M'), f.deps());
  assert.deepEqual(f.calls[0], ['pico_refer', { p_user: U, p_code: '7K2M' }]);
  assert.equal(f.pushed[0][0], 'U' + 'b'.repeat(32));
  assert.match(JSON.stringify(f.pushed[0][1]), /禮物光球/);
});

test('groups, unsigned requests and non-text messages are left to other handlers', async () => {
  const f = fixture([]);
  assert.equal(await secretaryGateway({ ...msg('hi'), source: { type: 'group', groupId: 'C1', userId: U } }, f.deps()), false);
  assert.equal(await secretaryGateway(msg('hi'), { ...f.deps(), authenticated: false }), false);
  assert.equal(await secretaryGateway({ ...msg(''), message: { type: 'sticker' } }, f.deps()), false);
});

test('a member whose own OA is connected is sent there instead of using the shared secretary', async () => {
  const f = fixture([], undefined, true);
  let called = false;
  await secretaryGateway(msg('明天開會'), f.deps(async () => ((called = true), new Response('{}'))));
  assert.equal(called, false);
  assert.equal(f.calls.length, 0);
  assert.match(JSON.stringify(f.sent[0]), /你自己的官方帳號/);
});

test('with 「在 Aprico 使用秘書」 on, a member with their own OA uses the shared secretary here', async () => {
  const f = fixture([{ allowed: true, kind: 'member', left: 19, used: 20 }], undefined, true, true);
  await secretaryGateway(msg('明天開會'), f.deps());
  assert.doesNotMatch(JSON.stringify(f.sent), /你的秘書在你自己的官方帳號/);
  assert.ok(f.calls.some((c) => c[0] === 'pico_take'));
});

test('the operator tries everything as a new friend with 「測試導覽」: 15 simulated messages, own OA not in the way', async () => {
  // A member with their own OA connected, like the operator's main account.
  const f = fixture([], undefined, true);
  let tour = 0;
  const from = f.db.from;
  (f.db as any).from = (table: string) => {
    const q: any = from(table);
    if (table !== 'pico_users') return q;
    q.maybeSingle = async () => ({ data: { tour_test: tour, settings: {} } });
    q.update = (v: any) => ((tour = v.tour_test), q);
    return q;
  };
  const deps = (fetcher?: any) => ({ ...f.deps(fetcher), operator: U });
  await secretaryGateway(msg('測試導覽'), deps());
  assert.equal(tour, 15);
  assert.match(JSON.stringify(f.sent), /測試模式/);
  assert.match(JSON.stringify(f.sent), /第一步（1\/5）/);
  f.sent.length = 0;
  await secretaryGateway(msg('週五下午三點開會'), deps(ai(turn({ events: [{ date: '2026-11-27', time: '15:00', title: '開會' }] }))));
  assert.equal(tour, 14);
  assert.match(JSON.stringify(f.sent), /下一步（2\/5）/);
  assert.equal(f.calls.filter((c) => c[0] === 'pico_take').length, 0);
  // The fifth tour message ends the tour; the test goes on with the 10 free messages.
  tour = 11;
  f.sent.length = 0;
  await secretaryGateway(msg('我這週有什麼事？'), deps(ai(turn({ kind: 'ask', reply: '週五開會。' }))));
  assert.equal(tour, 10);
  assert.match(JSON.stringify(f.sent), /五項功能都試過了/);
  f.sent.length = 0;
  f.saved.length = 0;
  await secretaryGateway(msg('明天九點看牙醫'), deps(ai({ type: 'record' })));
  assert.equal(tour, 9);
  assert.deepEqual(f.saved, [{ line_user_id: U, text: '明天九點看牙醫' }]); // kept for 整理時間
  assert.match(JSON.stringify(f.sent), /免費額度還剩 9%/);
  // 「結束測試」 stops it; afterwards the account is itself again.
  await secretaryGateway(msg('結束測試'), deps());
  assert.equal(tour, 0);
  f.sent.length = 0;
  await secretaryGateway(msg('明天開會'), deps());
  assert.match(JSON.stringify(f.sent), /你自己的官方帳號/);
  // Anyone else typing the words is an ordinary message.
  const g = fixture([{ allowed: false, kind: 'free', left: 0 }]);
  await secretaryGateway(msg('測試導覽'), { ...g.deps(), operator: 'U' + 'c'.repeat(32) });
  assert.match(JSON.stringify(g.sent), /這週的免費額度用完了/);
});

test('on a course day the free five messages are paused: a hint card, nothing counted, no AI', async () => {
  const day = () => Date.parse('2026-11-29T02:00:00Z'); // 10:00 in Taipei on the course day
  let called = false;
  const spy = async () => ((called = true), new Response('{}'));
  // A free friend, with messages left or already used up: the same card either way.
  for (const peek of [{ allowed: true, kind: 'free', left: 5 }, { allowed: false, kind: 'free', left: 0 }]) {
    const f = fixture([peek]);
    assert.equal(await secretaryGateway(msg('週五下午三點開會'), { ...f.deps(spy), now: day }), true);
    assert.match(JSON.stringify(f.sent[0]), /今天是課程日/);
    assert.match(JSON.stringify(f.sent[0]), /課程開始/);
    assert.deepEqual(f.calls.map((c) => c[1].p_commit), [false]); // looked up, never counted
    assert.equal(f.saved.length, 0);
  }
  assert.equal(called, false);
  // A new friend that day is greeted with the class, not the tour.
  const n = fixture([]);
  await secretaryGateway({ type: 'follow', replyToken: 'r', source: { type: 'user', userId: U } }, { ...n.deps(), now: day });
  assert.match(JSON.stringify(n.sent), /今天是課程日/);
  assert.doesNotMatch(JSON.stringify(n.sent), /五種功能/);
  // Members are not paused.
  const m = fixture([{ allowed: true, kind: 'member', left: 19 }, { allowed: true, kind: 'member', left: 18 }]);
  await secretaryGateway(msg('記得繳停車費'), { ...m.deps(ai({ type: 'record' })), now: day });
  assert.doesNotMatch(JSON.stringify(m.sent), /今天是課程日/);
  assert.equal(m.saved.length, 1);
  // The day after, the tour is back.
  const t = fixture([{ allowed: true, kind: 'free', left: 5 }, { allowed: true, kind: 'free', left: 4 }]);
  await secretaryGateway(msg('週五下午三點開會'), { ...t.deps(ai(turn({ events: [{ date: '2026-12-04', time: '15:00', title: '開會' }] }))), now: () => Date.parse('2026-11-30T02:00:00Z') });
  assert.match(JSON.stringify(t.sent), /下一步（2\/5）/);
});

test('after the tour: every message goes to 皮可 first (no 「皮可」 needed); a record is kept for 整理時間, a question answered at once', async () => {
  // A free friend who finished the five tour messages (left = this week's % of the NT$1 allowance).
  const f = fixture([{ allowed: true, kind: 'free', left: 100, used: 5 }, { allowed: true, kind: 'free', left: 90, used: 6 }]);
  let asked = 0;
  await secretaryGateway(msg('明天九點看牙醫'), f.deps(async (...a: any[]) => (asked++, ai({ type: 'record' })(...a))));
  assert.equal(asked, 1); // 皮可 sorted it, and it is organised later
  assert.deepEqual(f.saved, [{ line_user_id: U, text: '明天九點看牙醫' }]);
  assert.deepEqual(f.calls.filter((c) => c[0] === 'pico_take').map((c) => c[1].p_commit), [false, true]);
  assert.match(JSON.stringify(f.sent), /22:00 會幫你整理/);
  assert.match(JSON.stringify(f.sent), /這週的免費額度還剩 90%/);
  assert.doesNotMatch(JSON.stringify(f.sent), /句尾加/);
  // Small talk with no 「皮可」 first: answered right away, counted once.
  const c = fixture([{ allowed: true, kind: 'free', left: 90, used: 6 }, { allowed: true, kind: 'free', left: 80, used: 7 }]);
  await secretaryGateway(msg('今天好累喔'), c.deps(ai({ type: 'chat', reply: '辛苦了，早點休息 🌙', memories: [] })));
  assert.deepEqual(c.sent, [{ type: 'text', text: '辛苦了，早點休息 🌙' }]);
  assert.deepEqual(c.calls.filter((x) => x[0] === 'pico_take').map((x) => x[1].p_commit), [false, true]);
  // A question, even without 「？」, is answered now from what was saved, without the tour.
  const q = fixture([{ allowed: true, kind: 'free', left: 80, used: 7 }, { allowed: true, kind: 'free', left: 70, used: 8 }]);
  await secretaryGateway(msg('我明天有什麼事'), q.deps(aiSeq({ type: 'question' }, turn({ kind: 'ask', reply: '明天 09:00 看牙醫。' }))));
  assert.match(JSON.stringify(q.sent), /明天 09:00 看牙醫/);
  assert.doesNotMatch(JSON.stringify(q.sent), /下一步|五項功能/);
  // The tour's fifth message ends with the summary that explains what comes next.
  const t = fixture([{ allowed: true, kind: 'free', left: 100, used: 4 }, { allowed: true, kind: 'free', left: 100, used: 5 }]);
  await secretaryGateway(msg('我這週有什麼事？'), t.deps(ai(turn({ kind: 'ask', reply: '週五開會。' }))));
  assert.match(JSON.stringify(t.sent), /五項功能都試過了/);
  assert.match(JSON.stringify(t.sent), /3 天免費試用.*每週還有一點免費額度.*直接跟我說話/);
  assert.doesNotMatch(JSON.stringify(t.sent), /10 則免費訊息|句尾加/);
});

test('free friend: this week\'s NT$1 allowance used up — no AI, a card saying it refills on Monday', async () => {
  const g = fixture([{ allowed: false, kind: 'free', left: 0, used: 30, reason: 'week' }]);
  let called = false;
  await secretaryGateway(msg('哈囉'), g.deps(async () => ((called = true), new Response('{}'))));
  assert.equal(called, false);
  assert.match(JSON.stringify(g.sent[0]), /這週的免費額度用完了.*下週一會再補滿/);
  assert.deepEqual(g.calls.filter((c) => c[0] === 'pico_take').map((c) => c[1].p_commit), [false]);
});

const pic = { type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'image', id: '123456' } };

test('a picture after the tour is read at once, saved and counted; during the tour it waits', async () => {
  // During the tour: a hint, nothing counted, no AI.
  const t = fixture([{ allowed: true, kind: 'free', left: 13, used: 2 }]);
  let called = false;
  await secretaryGateway(pic, { ...t.deps(async () => ((called = true), new Response('{}'))), content: async () => ({ type: 'image/png', data: 'AA==' }) });
  assert.equal(called, false);
  assert.match(JSON.stringify(t.sent), /教學中先用文字/);
  assert.deepEqual(t.calls.map((c) => c[1].p_commit), [false]);
  // After the tour: answered now, the result pushed when it is ready.
  const f = fixture([{ allowed: true, kind: 'free', left: 8, used: 7 }, { allowed: true, kind: 'free', left: 7, used: 8 }]);
  let seen: any = null;
  await secretaryGateway(pic, {
    ...f.deps(async (_u: any, init: any) => ((seen = JSON.parse(init.body)), ai({ events: [{ date: '2026-12-09', time: '19:00', title: '價值共識', place: '', note: '示範：世華', sure: true }], todos: [], summary: '12 月課表' })())),
    content: async (id: string) => (id === '123456' ? { type: 'image/png', data: 'AA==' } : null),
  });
  assert.match(JSON.stringify(seen.messages), /image/); // the picture went to the AI
  assert.match(JSON.stringify(f.sent), /皮可看一下/);
  assert.deepEqual(f.saved.map((r) => [r.kind, r.day, r.time, r.title]), [['event', '2026-12-09', '19:00', '價值共識 （示範：世華）']]);
  assert.deepEqual(f.calls.map((c) => c[1].p_commit), [false, true]);
  assert.match(JSON.stringify(f.pushed), /12 月課表[\s\S]*價值共識[\s\S]*免費還剩 7 則/);
  // Unreadable: not counted.
  const g = fixture([{ allowed: true, kind: 'member', left: 19, used: 0 }]);
  await secretaryGateway(pic, { ...g.deps(async () => new Response('{}', { status: 500 })), content: async () => ({ type: 'image/png', data: 'AA==' }) });
  assert.deepEqual(g.calls.map((c) => c[1].p_commit), [false]);
  assert.match(JSON.stringify(g.pushed), /沒讀出來/);
});

test('an ordinary photo: 皮可 chats about it, counts one message, and keeps its description 10 minutes for follow-ups', async () => {
  const f = fixture([{ allowed: true, kind: 'free', left: 8, used: 7 }, { allowed: true, kind: 'free', left: 7, used: 8 }]);
  const updates: any[] = [];
  const from = f.db.from;
  (f.db as any).from = (table: string) => {
    const q: any = from(table);
    q.update = (v: any) => (updates.push([table, v]), q);
    return q;
  };
  let seen: any = null;
  await secretaryGateway(pic, {
    ...f.deps(async (_u: any, init: any) => ((seen = JSON.parse(init.body)), ai({ events: [], todos: [], summary: '一盆多肉', about: '白色陶盆裡的一盆綠色多肉植物，放在窗邊。', reply: '好療癒的多肉！記得土乾了再澆水喔。' })())),
    content: async () => ({ type: 'image/jpeg', data: 'AA==' }),
  });
  assert.match(JSON.stringify(seen), /ordinary photo/); // the AI is told it may be a photo
  assert.deepEqual(f.saved, []); // nothing saved to the calendar
  assert.deepEqual(f.calls.map((c) => c[1].p_commit), [false, true]); // one message
  assert.match(JSON.stringify(f.pushed), /好療癒的多肉[\s\S]*10 分鐘內可以接著問[\s\S]*免費還剩 7 則/);
  const u = updates.find(([t, v]) => t === 'pico_users' && v.pico_photo);
  assert.equal(u[1].pico_photo, '白色陶盆裡的一盆綠色多肉植物，放在窗邊。');
  assert.equal(u[1].pico_units, 1);
  assert.equal(Date.parse(u[1].pico_photo_until) - Date.parse('2026-11-24T04:00:00Z'), 10 * 60000);
  assert.equal(u[1].pico_until, u[1].pico_photo_until); // follow-ups go to 皮可聊天
});

test('「整理」 organises the kept messages now, without counting a message', async () => {
  const f = fixture([]);
  const waiting = [{ id: 7, line_user_id: U, text: '明天九點看牙醫', created_at: '2026-11-24T03:00:00Z' }];
  const from = f.db.from;
  (f.db as any).from = (table: string) => {
    const q: any = from(table);
    if (table === 'pico_messages') {
      q.limit = () => Promise.resolve({ data: waiting });
      q.update = () => ({ in: async () => ({ error: null }) });
    }
    return q;
  };
  await secretaryGateway(msg('整理'), f.deps(ai({ events: [{ date: '2026-11-25', time: '09:00', title: '看牙醫' }], todos: ['繳停車費'], memos: [], reminds: [] })));
  assert.equal(f.calls.length, 0); // no allowance used
  assert.deepEqual(f.saved.map((r) => [r.kind, r.title]), [['event', '看牙醫'], ['todo', '繳停車費']]);
  assert.match(JSON.stringify(f.sent), /整理好了[\s\S]*看牙醫/);
  // Nothing waiting: said so, no AI.
  const g = fixture([]);
  const gf = g.db.from;
  (g.db as any).from = (table: string) => {
    const q: any = gf(table);
    if (table === 'pico_messages') q.limit = () => Promise.resolve({ data: [] });
    return q;
  };
  let called = false;
  await secretaryGateway(msg('整理'), g.deps(async () => ((called = true), new Response('{}'))));
  assert.equal(called, false);
  assert.match(JSON.stringify(g.sent), /沒有要整理的訊息/);
});

test('「皮可」 lists the commands as buttons; the operator also gets theirs', async () => {
  const f = fixture([]);
  await secretaryGateway(msg('皮可'), f.deps());
  assert.ok(!f.calls.some((c) => c[0] === 'pico_take')); // free
  const items = f.sent[0].quickReply.items.map((i: any) => i.action);
  assert.deepEqual(items.slice(0, 3).map((a: any) => a.text), ['行事曆', '整理', '我這週有什麼事？']);
  assert.equal(items[3].text, '待辦');
  assert.match(items[4].uri, /member\.html\?tab=member$/);
  assert.ok(!items.some((a: any) => a.text === '測試導覽'));
  assert.ok(items.every((a: any) => a.label.length <= 20));
  const o = fixture([]);
  await secretaryGateway(msg('皮可'), { ...o.deps(), operator: U });
  const mine = o.sent[0].quickReply.items.map((i: any) => i.action.text);
  assert.ok(['測試導覽', '結束測試', '通知更新', '加值碼'].every((w) => mine.includes(w)));
  assert.ok(o.sent[0].quickReply.items.length <= 13);
});

test('the 行事曆 and 待辦 cards: long lists end with how many more', async () => {
  const { calendarCard, todoCard } = await import('../supabase/functions/_shared/aprico-secretary.ts');
  const many = Array.from({ length: 15 }, (_, i) => ({ day: '2026-12-05', time: '', title: `事${i}` }));
  const c = JSON.stringify(calendarCard(many));
  assert.match(c, /事11/);
  assert.doesNotMatch(c, /事12/);
  assert.match(c, /還有 3 筆/);
  assert.match(JSON.stringify(todoCard([{ kind: 'memo', title: '鞋子 24 號' }, { kind: 'todo', title: '繳費' }])), /📝鞋子 24 號\\n・繳費/);
});

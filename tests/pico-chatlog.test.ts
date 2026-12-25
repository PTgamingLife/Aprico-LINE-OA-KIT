import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pclAdminAction, pclEnabled, pclFlag, pclHeard, pclInbound, pclOutbound, pclWriter } from '../supabase/functions/_shared/pico-chatlog.ts';
import { isPicoUserTable } from '../supabase/functions/_shared/pico-jwt.ts';
import { tgGreeting } from '../supabase/functions/_shared/aprico-tg-model.ts';

const U = 'U' + 'a'.repeat(32);

test('pcl: only 1:1 user events are logged', () => {
  assert.equal(pclInbound({ type: 'message', source: { type: 'group', groupId: 'C1', userId: U }, message: { type: 'text', text: 'hi' } }), null);
  assert.equal(pclInbound({ type: 'message', source: { type: 'room', userId: U }, message: { type: 'text', text: 'hi' } }), null);
  assert.equal(pclInbound({ type: 'message', source: { type: 'user', userId: 'bad' }, message: { type: 'text', text: 'hi' } }), null);
  const r = pclInbound({ type: 'message', source: { type: 'user', userId: U }, message: { type: 'text', text: '明天提醒我' } });
  assert.deepEqual(r, { line_user_id: U, dir: 'in', kind: 'text', text: '明天提醒我', flag: null });
});

test('pcl: follow, unfollow, picture, voice, postback', () => {
  const ev = (e: any) => pclInbound({ source: { type: 'user', userId: U }, ...e });
  assert.equal(ev({ type: 'unfollow' })?.flag, 'unfollow');
  assert.equal(ev({ type: 'unfollow' })?.dir, 'event');
  assert.equal(ev({ type: 'follow' })?.text, '[加好友]');
  assert.equal(ev({ type: 'message', message: { type: 'image' } })?.text, '[image]');
  assert.equal(ev({ type: 'message', message: { type: 'audio', duration: 4200 } })?.text, '[語音 4 秒]');
  assert.equal(ev({ type: 'postback', postback: { data: 'rm1=done:123' } })?.text, '[按鈕] rm1');
  assert.equal(ev({ type: 'beacon' }), null);
});

test('pcl: text is cut to 1000 characters', () => {
  const r = pclInbound({ type: 'message', source: { type: 'user', userId: U }, message: { type: 'text', text: '字'.repeat(3000) } });
  assert.equal(r?.text.length, 1000);
});

test('pcl: outbound joins messages and flags failures', () => {
  const r = pclOutbound(U, [{ type: 'text', text: '好的' }, { type: 'flex', altText: '秘書暫時整理不了：請稍後' }]);
  assert.equal(r?.text, '好的\n\n[卡片] 秘書暫時整理不了：請稍後');
  assert.equal(r?.flag, 'fail');
  assert.equal(pclOutbound('C' + 'a'.repeat(32), [{ type: 'text', text: 'x' }]), null);
  assert.equal(pclOutbound(U, []), null);
  assert.equal(pclOutbound(U, [{ type: 'text', text: '這個我不知道耶' }])?.flag, 'unsure');
});

test('pcl: complaint and heard voice', () => {
  assert.equal(pclFlag('in', '你又搞錯了'), 'complain');
  assert.equal(pclFlag('in', '謝謝'), null);
  assert.deepEqual(pclHeard(U, '提醒我買牛奶'), { line_user_id: U, dir: 'in', kind: 'voice_text', text: '🎙️ 提醒我買牛奶', flag: null });
  assert.equal(pclHeard('x', 'a'), null);
});

function fakeDb(enabled: boolean | 'error') {
  const rows: any[] = [];
  const db: any = {
    rows,
    from(t: string) {
      const q: any = {
        select: () => q,
        eq: () => q,
        gte: () => Promise.resolve({ count: rows.length }),
        maybeSingle: () => Promise.resolve(enabled === 'error' ? { error: { message: 'x' } } : { data: { enabled, updated_at: null } }),
        insert: (r: any[]) => (rows.push(...r.map((x) => ({ t, ...x }))), Promise.resolve({})),
        upsert: (r: any[]) => (rows.push(...r.map((x) => ({ t, ...x }))), Promise.resolve({})),
      };
      return q;
    },
  };
  return db;
}

test('pcl: switch off or unreadable means nothing is written', async () => {
  for (const s of [false, 'error'] as const) {
    const db = fakeDb(s);
    await pclWriter(db, pclEnabled(db))(pclHeard(U, 'x'));
    assert.equal(db.rows.length, 0);
  }
  const db = fakeDb(true);
  await pclWriter(db, pclEnabled(db))(pclHeard(U, 'x'));
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].t, 'pico_chat_log');
});

test('pcl: writer never throws', async () => {
  const db: any = { from: () => ({ insert: () => Promise.reject(Error('down')) }) };
  await pclWriter(db, true)(pclHeard(U, 'x'));
});

test('pcl: admin switch is owner only', async () => {
  assert.equal((await pclAdminAction({ action: 'chatlog_set', enabled: true }, fakeDb(false), false, U)).status, 403);
  assert.equal((await pclAdminAction({ action: 'chatlog_set', enabled: 'yes' }, fakeDb(false), true, U)).status, 400);
  const db = fakeDb(false);
  const r = await pclAdminAction({ action: 'chatlog_set', enabled: true }, db, true, U);
  assert.equal(r.status, 200);
  assert.equal(db.rows[0].t, 'pico_chatlog_control');
  assert.equal(db.rows[0].enabled, true);
  const st = await pclAdminAction({ action: 'chatlog_status' }, fakeDb(true), true, U);
  assert.deepEqual(st.body, { enabled: true, updatedAt: null, kept: 0 });
});

test('pcl: log tables are system tables (never through a user JWT)', () => {
  assert.equal(isPicoUserTable('pico_chat_log'), false);
  assert.equal(isPicoUserTable('pico_chatlog_control'), false);
});

test('pcl: greeting tells new friends about the 3-day log', () => {
  assert.match(tgGreeting(null, Date.now())[0].text, /私訊對話會另外記一份紀錄，3 天後自動刪除/);
});

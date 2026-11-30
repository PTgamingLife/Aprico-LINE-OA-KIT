import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateNoticeGateway, updateCard, NOTICE_WORD } from '../supabase/functions/_shared/aprico-update-notice.ts';

const OP = 'U' + 'a'.repeat(32);
const M1 = 'U' + 'b'.repeat(32);
const M2 = 'U' + 'c'.repeat(32);
const msg = (text: string, userId = OP) => ({ type: 'message', replyToken: 'r', message: { type: 'text', text }, source: { type: 'user', userId } });

function fixture(blocked: string[] = []) {
  const marks = new Set<string>();
  const pushed: string[] = [];
  const replies: any[] = [];
  const db = {
    from: (table: string) => ({
      select: (cols: string) =>
        cols === 'line_subject'
          ? Promise.resolve({ data: [{ line_subject: M1 }, { line_subject: M2 }, { line_subject: M1 }, { line_subject: 'bad' }], error: null })
          : { in: async (_c: string, ids: string[]) => ({ data: ids.filter((i) => marks.has(i)).map((event_id) => ({ event_id })), error: null }) },
      insert: async (row: any) => {
        assert.equal(table, 'line_oa_kit_trial_events');
        marks.add(row.event_id);
        return { error: null };
      },
    }),
  };
  const deps = {
    authenticated: true,
    db,
    operator: OP,
    version: '2026.12.27',
    reply: async (_t: string, m: any[]) => void replies.push(m[0].text),
    push: async (to: string, m: any[]) => {
      if (blocked.includes(to)) throw Error('blocked');
      assert.equal(m[0].contents.footer.contents[0].action.uri, 'https://ptgaminglife.github.io/Aprico-LINE-OA-KIT/build.html?update=1');
      pushed.push(to);
    },
  };
  return { deps, pushed, replies, marks };
}

test('通知更新: only the operator; each member once per version; a failed send can be retried', async () => {
  const f = fixture([M2]);
  // Someone else typing the word is passed on as an ordinary message.
  assert.equal(await updateNoticeGateway(msg(NOTICE_WORD, M1), f.deps), false);
  assert.equal(await updateNoticeGateway(msg('你好'), f.deps), false);
  assert.equal(f.pushed.length, 0);
  assert.equal(await updateNoticeGateway(msg(NOTICE_WORD), f.deps), true);
  assert.deepEqual(f.pushed, [M1]); // the duplicate row and the malformed id are dropped
  assert.match(f.replies[0], /已發送：1 人\n這個版本已通知過：0 人\n沒有送達：1 人/);
  // Again: the one who got it is skipped, the one who did not is tried again.
  const g = { ...f.deps, push: async (to: string) => void f.pushed.push(to) };
  assert.equal(await updateNoticeGateway(msg(NOTICE_WORD), g), true);
  assert.deepEqual(f.pushed, [M1, M2]);
  assert.match(f.replies[1], /已發送：1 人\n這個版本已通知過：1 人\n沒有送達：0 人/);
  assert.match(JSON.stringify(updateCard('2026.12.27')), /版本 2026.12.27/);
});

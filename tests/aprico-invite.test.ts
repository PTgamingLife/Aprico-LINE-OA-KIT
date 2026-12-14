// 串接連結: 5 minutes, any number of friends, stoppable; members on both sides; agreeing links
// both ways at once; a non-member is told to join first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inviteAction, INVITE_MS } from '../supabase/functions/_shared/aprico-sec-invite.ts';
import { picoShareRpc } from './pico-share-fake.ts';

const A = 'U' + 'a'.repeat(32), B = 'U' + 'b'.repeat(32), C = 'U' + 'c'.repeat(32), D = 'U' + 'd'.repeat(32);
const NOW = Date.parse('2026-12-10T12:00:00Z');
const respond = (data: unknown, status = 200) => ({ data, status }) as any;

function fakeDb(tables: Record<string, any[]>, me: string, clock: { now: number }) {
  let nextId = 1;
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select';
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const q: any = {
      select: () => q,
      delete: () => ((mode = 'delete'), q),
      insert: async (v: any[]) => (tables[table].push(...v.map((r) => ({ id: nextId++, ...r }))), { error: null }),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok: any) => {
        const hit = rows();
        if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
        return ok({ data: hit, error: null });
      },
    };
    return q;
  };
  return { from, rpc: picoShareRpc(tables, me, clock) };
}

test('a 串接連結: shared, opened by two friends, a non-member asked to join, stopped, expired', async () => {
  const sub = (s: string) => ({ line_subject: s, status: 'active', paid_until: '2027-12-31' });
  const tables: any = { line_oa_kit_subscriptions: [sub(A), sub(B), sub(C)], pico_links: [] };
  const clock = { now: NOW };
  const act = (who: string, b: any, name = '', now = NOW) => ((clock.now = now), inviteAction(b, fakeDb(tables, who, clock), who, name, respond, now));
  assert.equal((await act(D, { action: 'sec_invite_make' })).status, 403); // members only
  const made = (await act(A, { action: 'sec_invite_make' }, '阿安')).data.invite;
  assert.match(made.token, /^[0-9a-f]{32}$/);
  assert.equal(Date.parse(made.expiresAt) - NOW, INVITE_MS);
  // B opens it: who it is from; agreeing links both ways at once.
  const view = (await act(B, { action: 'sec_invite_view', token: made.token })).data;
  assert.deepEqual([view.from, view.paid, view.linked], ['阿安', true, false]);
  assert.equal((await act(B, { action: 'sec_invite_accept', token: made.token, nickname: '安安' }, '小白')).data.linked, true);
  const link = (o: string, f: string) => tables.pico_links.find((l: any) => l.owner === o && l.friend === f);
  assert.deepEqual([link(B, A).status, link(B, A).nickname, link(A, B).status, link(A, B).their_name], ['active', '安安', 'active', '小白']);
  // Again: nothing doubles.
  await act(B, { action: 'sec_invite_accept', token: made.token, nickname: '安安' }, '小白');
  assert.equal(tables.pico_links.length, 2);
  // The same link works for C too (any number of friends within 5 minutes).
  assert.equal((await act(C, { action: 'sec_invite_accept', token: made.token }, '小陳', NOW + 60_000)).data.linked, true);
  assert.equal(link(C, A).nickname, '阿安'); // no name given: their LINE name
  // Not a member: shown, but agreeing asks to join first.
  assert.equal((await act(D, { action: 'sec_invite_view', token: made.token })).data.paid, false);
  assert.equal((await act(D, { action: 'sec_invite_accept', token: made.token })).data.code, 'NOT_MEMBER');
  // Your own link; a stopped link; an expired link.
  assert.equal((await act(A, { action: 'sec_invite_view', token: made.token })).data.code, 'SELF');
  const second = (await act(A, { action: 'sec_invite_make' }, '阿安')).data.invite;
  assert.equal((await act(B, { action: 'sec_invite_view', token: made.token })).status, 410); // replaced
  assert.equal((await act(A, { action: 'sec_invite_stop' })).data.invite, null);
  assert.equal((await act(B, { action: 'sec_invite_view', token: second.token })).status, 410);
  const third = (await act(A, { action: 'sec_invite_make' }, '阿安')).data.invite;
  assert.equal((await act(B, { action: 'sec_invite_view', token: third.token }, '', NOW + INVITE_MS + 1)).status, 410);
  assert.equal((await act(B, { action: 'sec_invite_view', token: 'nope' })).status, 410);
});

// 串接連結: a member shares a link to LINE (5 minutes, any number of friends); a member who opens
// it and agrees is linked both ways at once — opening and agreeing is the consent. The inviter can
// stop the link early. Someone who is not a member sees the membership page first. Every query
// is scoped to the verified LINE user; the token is the only key, and only the database functions
// pico_invite_view / pico_invite_accept may look it up (as the opening member).
import { isPaidMember } from './aprico-sec-ics.ts';
import { picoCall, SHARE_ERRORS } from './aprico-sec-share.ts';

type Respond = (data: unknown, status?: number) => Response;
export const INVITE_ACTIONS = ['sec_invite_make', 'sec_invite_stop', 'sec_invite_view', 'sec_invite_accept'];
export const INVITE_MS = 5 * 60 * 1000;
const TOKEN = /^[0-9a-f]{32}$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const EXPIRED = { error: '這個串接連結已經過期或停用了，請朋友重新分享一次。', code: 'EXPIRED' };
const ERRORS: Record<string, [string, number]> = {
  ...SHARE_ERRORS,
  expired: [EXPIRED.error, 410],
  self: ['這是你自己分享的連結。', 400],
  not_member: ['串接是會員功能，加入會員後再點一次連結。', 403],
  friend_not_member: ['對方目前不是會員，暫時不能串接。', 403],
};
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export async function inviteAction(b: any, db: any, subject: string, name: string, respond: Respond, now = Date.now()) {
  const invites = () => db.from('pico_invites');
  if (b.action === 'sec_invite_stop') {
    const { error } = await invites().delete().eq('owner', subject);
    return error ? respond({ error: '暫時無法停用，請稍後再試' }, 503) : respond({ invite: null });
  }
  if (b.action === 'sec_invite_make') {
    if (!(await isPaidMember(db, subject, now))) return respond({ error: '串接是會員功能。' }, 403);
    await invites().delete().eq('owner', subject); // one link at a time: a new one replaces the old
    const row = { token: newToken(), owner: subject, name: clip(name, 40) || 'Aprico 會員', expires_at: new Date(now + INVITE_MS).toISOString() };
    const { error } = await invites().insert([row]);
    if (error) return respond({ error: '暫時無法產生連結，請稍後再試' }, 503);
    return respond({ invite: { token: row.token, expiresAt: row.expires_at } });
  }
  // View / accept: the invite belongs to someone else, so only the database functions can read it.
  if (typeof b.token !== 'string' || !TOKEN.test(b.token)) return respond(EXPIRED, 410);
  if (b.action === 'sec_invite_view') {
    const { res, data } = await picoCall(db, 'pico_invite_view', { p_token: b.token }, respond, ERRORS);
    return res ?? respond({ from: data.from, expiresAt: data.expiresAt, paid: data.paid, linked: data.linked });
  }
  const { res, data } = await picoCall(db, 'pico_invite_accept', { p_token: b.token, p_nickname: clip(b.nickname, 12), p_my_name: clip(name, 40) }, respond, ERRORS);
  return res ?? respond({ ok: true, linked: true, ...(data.name ? { name: data.name } : {}) });
}

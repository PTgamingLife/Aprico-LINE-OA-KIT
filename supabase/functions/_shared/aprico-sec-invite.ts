// 串接連結: a member shares a link to LINE (5 minutes, any number of friends); a member who opens
// it and agrees is linked both ways at once — opening and agreeing is the consent. The inviter can
// stop the link early. Someone who is not a member sees the membership page first. Every query
// is scoped to the verified LINE user; the token is the only key.
import { isPaidMember } from './aprico-sec-ics.ts';
import { MAX_LINKS } from './aprico-sec-share.ts';

type Respond = (data: unknown, status?: number) => Response;
export const INVITE_ACTIONS = ['sec_invite_make', 'sec_invite_stop', 'sec_invite_view', 'sec_invite_accept'];
export const INVITE_MS = 5 * 60 * 1000;
const TOKEN = /^[0-9a-f]{32}$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

async function liveInvite(db: any, token: unknown, now: number) {
  if (typeof token !== 'string' || !TOKEN.test(token)) return null;
  const { data } = await db.from('line_oa_kit_sec_invites').select('token,owner,name,expires_at').eq('token', token).limit(1).maybeSingle();
  return data && Date.parse(data.expires_at) > now ? data : null;
}

export async function inviteAction(b: any, db: any, subject: string, name: string, respond: Respond, now = Date.now()) {
  const invites = () => db.from('line_oa_kit_sec_invites');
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
  const inv = await liveInvite(db, b.token, now);
  if (!inv) return respond({ error: '這個串接連結已經過期或停用了，請朋友重新分享一次。', code: 'EXPIRED' }, 410);
  if (inv.owner === subject) return respond({ error: '這是你自己分享的連結。', code: 'SELF' }, 400);
  const paid = await isPaidMember(db, subject, now);
  const { data: had } = await db.from('line_oa_kit_sec_links').select('id,status').eq('owner', subject).eq('friend', inv.owner).limit(1).maybeSingle();
  if (b.action === 'sec_invite_view') return respond({ from: inv.name, expiresAt: inv.expires_at, paid, linked: had?.status === 'active' });
  // sec_invite_accept: members on both sides.
  if (!paid) return respond({ error: '串接是會員功能，加入會員後再點一次連結。', code: 'NOT_MEMBER' }, 403);
  if (had?.status === 'active') return respond({ ok: true, linked: true });
  if (!(await isPaidMember(db, inv.owner, now))) return respond({ error: '對方目前不是會員，暫時不能串接。' }, 403);
  const nick = clip(b.nickname, 12) || clip(inv.name, 12);
  const [{ data: mine }, { data: theirs }] = await Promise.all([
    db.from('line_oa_kit_sec_links').select('id,friend,nickname').eq('owner', subject).limit(100),
    db.from('line_oa_kit_sec_links').select('id,friend').eq('owner', inv.owner).limit(100),
  ]);
  if (((mine ?? []) as any[]).some((l) => l.friend !== inv.owner && l.nickname === nick)) return respond({ error: '已經有人叫這個名字了，換一個吧' }, 409);
  const fresh = (rows: any[] | null, other: string) => ((rows ?? []) as any[]).filter((l) => l.friend !== other).length >= MAX_LINKS;
  if (fresh(mine, inv.owner) || fresh(theirs, subject)) return respond({ error: `串接最多 ${MAX_LINKS} 位，請先解除一位。` }, 409);
  // A half-done 會員碼 invitation between the two is replaced by the linked pair.
  await db.from('line_oa_kit_sec_links').delete().eq('owner', subject).eq('friend', inv.owner);
  await db.from('line_oa_kit_sec_links').delete().eq('owner', inv.owner).eq('friend', subject);
  const { error } = await db.from('line_oa_kit_sec_links').insert([
    { owner: subject, friend: inv.owner, status: 'active', nickname: nick, their_name: clip(inv.name, 40) || 'Aprico 會員' },
    { owner: inv.owner, friend: subject, status: 'active', nickname: null, their_name: clip(name, 40) || 'Aprico 會員' },
  ]);
  if (error) return respond({ error: '暫時無法串接，請稍後再試' }, 503);
  return respond({ ok: true, linked: true, name: nick });
}

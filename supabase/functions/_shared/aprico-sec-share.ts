// 串接 and 收到的訊息 (members only): two members link with each other's 會員碼 — one asks, the
// other agrees, then it works both ways and each names the other (小明, 小張…). In 皮可聊天模式
// a member can send a 行程・待辦・備忘 (or a whole day of 行程) to a linked friend by name; it
// waits in the friend's 收到的訊息 until they agree (then it is theirs) or decline. The sender
// sees the answer on the same page, and the morning / evening reminders mention what is new.
// Linking is not a referral. Every query is scoped to the verified LINE user.
import { isPaidMember } from './aprico-sec-ics.ts';

type Respond = (data: unknown, status?: number) => Response;
export const MAX_LINKS = 20;
export const INBOX_DAYS = 7; // a waiting item older than this can no longer be accepted
export const SHARE_ACTIONS = ['sec_links', 'sec_link_add', 'sec_link_accept', 'sec_link_rename', 'sec_link_remove', 'sec_inbox', 'sec_inbox_decide'];
const ID = /^U[0-9a-f]{32}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const nameOk = (v: unknown) => typeof v === 'string' && clip(v, 12).length > 0 && v.trim().length <= 12;
const shown = (l: any) => l.nickname || l.their_name || '朋友';
const fresh = (now: number) => new Date(now - INBOX_DAYS * 86400000).toISOString();

async function linksOf(db: any, owner: string) {
  const { data } = await db.from('line_oa_kit_sec_links').select('id,friend,status,nickname,their_name,created_at').eq('owner', owner).order('id', { ascending: true }).limit(100);
  return (data ?? []) as any[];
}
const linkView = (l: any) => ({ id: l.id, status: l.status, name: shown(l), nickname: l.nickname ?? '', theirName: l.their_name ?? '' });

/** 會員中心 actions for 串接 and 收到的訊息. `name` is the LINE name from the verified token. */
export async function shareAction(b: any, db: any, subject: string, name: string, respond: Respond, now = Date.now()) {
  const links = async () => respond({ links: (await linksOf(db, subject)).map(linkView) });
  if (b.action === 'sec_links') return links();
  if (b.action === 'sec_inbox') return inbox(db, subject, respond, now);
  if (b.action === 'sec_inbox_decide') return decide(b, db, subject, respond, now);
  const mine = await linksOf(db, subject);
  const row = Number.isSafeInteger(b.id) ? mine.find((l) => l.id === b.id) : null;
  if (b.action === 'sec_link_remove') {
    if (!row) return respond({ error: '找不到這個串接' }, 404);
    await db.from('line_oa_kit_sec_links').delete().eq('owner', subject).eq('friend', row.friend);
    await db.from('line_oa_kit_sec_links').delete().eq('owner', row.friend).eq('friend', subject);
    return links();
  }
  if (b.action === 'sec_link_rename') {
    if (!row || row.status === 'received') return respond({ error: '找不到這個串接' }, 404);
    if (!nameOk(b.nickname)) return respond({ error: '名字請填 1 到 12 個字' }, 400);
    const nick = clip(b.nickname, 12);
    if (mine.some((l) => l.id !== row.id && l.nickname === nick)) return respond({ error: '已經有人叫這個名字了，換一個吧' }, 409);
    await db.from('line_oa_kit_sec_links').update({ nickname: nick }).eq('id', row.id).eq('owner', subject);
    return links();
  }
  // Adding or agreeing to a 串接 is for members, on both sides.
  if (!(await isPaidMember(db, subject, now))) return respond({ error: '串接是會員功能。' }, 403);
  if (!nameOk(b.nickname)) return respond({ error: '請幫對方取一個 1 到 12 個字的名字' }, 400);
  const nick = clip(b.nickname, 12);
  if (mine.some((l) => l.nickname === nick && l.id !== row?.id)) return respond({ error: '已經有人叫這個名字了，換一個吧' }, 409);
  if (b.action === 'sec_link_accept') {
    if (!row || row.status !== 'received') return respond({ error: '找不到這個邀請' }, 404);
    await db.from('line_oa_kit_sec_links').update({ status: 'active', nickname: nick }).eq('id', row.id).eq('owner', subject);
    await db.from('line_oa_kit_sec_links').update({ status: 'active' }).eq('owner', row.friend).eq('friend', subject);
    return links();
  }
  if (b.action !== 'sec_link_add') return respond({ error: '不支援的操作' }, 400);
  const code = String(b.code ?? '').trim().toUpperCase().replace(/^APR-?/, '');
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return respond({ error: '會員碼的格式是 APR-XXXX' }, 400);
  if (mine.length >= MAX_LINKS) return respond({ error: `最多串接 ${MAX_LINKS} 位` }, 409);
  const { data: other } = await db.from('line_oa_kit_sec_users').select('line_user_id').eq('ref_code', code).limit(1).maybeSingle();
  const friend = other?.line_user_id;
  if (!friend || !ID.test(friend)) return respond({ error: '找不到這組會員碼，請再確認一次。' }, 404);
  if (friend === subject) return respond({ error: '不能串接自己。' }, 400);
  if (mine.some((l) => l.friend === friend)) return respond({ error: '已經串接過或在等對方同意了。' }, 409);
  if (!(await isPaidMember(db, friend, now))) return respond({ error: '對方目前不是會員，串接是會員之間的功能。' }, 403);
  const { error } = await db.from('line_oa_kit_sec_links').insert([
    { owner: subject, friend, status: 'sent', nickname: nick },
    { owner: friend, friend: subject, status: 'received', their_name: clip(name, 40) || 'Aprico 會員' },
  ]);
  if (error) return respond({ error: '暫時無法串接，請稍後再試' }, 503);
  return links();
}

/** 收到的訊息: what friends sent (waiting first) and the answers to what I sent. */
async function inbox(db: any, subject: string, respond: Respond, now: number) {
  const since = new Date(now - 30 * 86400000).toISOString();
  const cols = 'id,from_user,to_user,kind,day,time,end_time,location,title,status,created_at,decided_at';
  const [{ data: got }, { data: sent }, mine] = await Promise.all([
    db.from('line_oa_kit_sec_inbox').select(cols).eq('to_user', subject).gte('created_at', since).order('id', { ascending: false }).limit(200),
    db.from('line_oa_kit_sec_inbox').select(cols).eq('from_user', subject).gte('created_at', since).order('id', { ascending: false }).limit(200),
    linksOf(db, subject),
  ]);
  const groups = await groupNames(db, [...(got ?? []).map((r: any) => r.from_user)]);
  const who = (id: string) => {
    if (groups.has(id)) return groups.get(id)!;
    const l = mine.find((x) => x.friend === id);
    return l ? shown(l) : '已解除串接的朋友';
  };
  const old = fresh(now);
  const state = (r: any) => (r.status === 'pending' && r.created_at < old ? 'expired' : r.status);
  const item = (r: any, other: string) => ({ id: r.id, kind: r.kind, day: r.day ?? '', time: r.time ?? '', end: r.end_time ?? '', place: r.location ?? '', title: r.title, status: state(r), who: who(other), group: groups.has(other), at: r.created_at });
  // Opening the page counts as being told about the answers.
  const unseen = (sent ?? []).filter((r: any) => r.status !== 'pending' && !r.told_at).map((r: any) => r.id);
  if (unseen.length) await db.from('line_oa_kit_sec_inbox').update({ told_at: new Date(now).toISOString() }).in('id', unseen).eq('from_user', subject);
  return respond({
    received: (got ?? []).map((r: any) => item(r, r.from_user)),
    sent: (sent ?? []).map((r: any) => ({ ...item(r, r.to_user), news: unseen.includes(r.id) })),
    invites: mine.filter((l) => l.status === 'received').map(linkView),
  });
}

/** Agree or decline waiting items: agreed ones become the friend's own 行程・待辦・備忘. */
async function decide(b: any, db: any, subject: string, respond: Respond, now: number) {
  const ids = Array.isArray(b.ids) ? b.ids.filter((i: unknown) => Number.isSafeInteger(i)).slice(0, 100) : [];
  if (!ids.length || typeof b.accept !== 'boolean') return respond({ error: '資料格式不正確' }, 400);
  const { data: rows } = await db
    .from('line_oa_kit_sec_inbox')
    .select('id,from_user,kind,day,time,end_time,location,title,created_at')
    .eq('to_user', subject)
    .eq('status', 'pending')
    .in('id', ids)
    .gte('created_at', fresh(now));
  const list = (rows ?? []) as any[];
  if (b.accept && list.length) {
    const mine = await linksOf(db, subject);
    const today = new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const groups = await groupNames(db, list.map((r) => r.from_user));
    const name = (id: string) => groups.get(id) ?? shown(mine.find((l) => l.friend === id) ?? {});
    const { error } = await db.from('line_oa_kit_sec_events').insert(
      list.map((r) => ({
        line_user_id: subject,
        kind: r.kind,
        day: r.day ?? today,
        time: r.kind === 'event' ? (r.time ?? '') : '',
        // 行程 keep the friend as their source; 待辦・備忘 say who sent them in the title.
        title: clip(r.kind === 'event' ? r.title : `${name(r.from_user)}：${r.title}`, 80),
        // One bulk insert: every row carries every column (a missing one would be sent as null).
        end_time: r.kind === 'event' ? (r.end_time ?? '') : '',
        location: r.kind === 'event' ? (r.location ?? '') : '',
        source_kind: r.kind === 'event' ? (groups.has(r.from_user) ? 'group' : 'friend') : 'self',
        source_name: r.kind === 'event' ? clip(name(r.from_user).replace(/^👥 /, ''), 40) : '',
      })),
    );
    if (error) return respond({ error: '暫時無法加入，請稍後再試' }, 503);
  }
  if (list.length)
    await db
      .from('line_oa_kit_sec_inbox')
      .update({ status: b.accept ? 'accepted' : 'declined', decided_at: new Date(now).toISOString() })
      .in('id', list.map((r) => r.id))
      .eq('to_user', subject);
  return inbox(db, subject, respond, now);
}

/** The friends 皮可 may send to: active links, by the name this member gave them. */
export async function shareFriends(db: any, subject: string) {
  return (await linksOf(db, subject)).filter((l) => l.status === 'active').map((l) => ({ friend: l.friend as string, name: shown(l) as string }));
}

export type ShareAsk = { to: string; what: string; day: string; time: string; title: string };

/**
 * 皮可 was asked to send something to a friend: find them by name, check both are members,
 * and leave it in their 收到的訊息. Returns 皮可's reply.
 */
export async function sendShare(db: any, subject: string, ask: ShareAsk, now = Date.now()) {
  const friends = await shareFriends(db, subject);
  if (!friends.length) return '你還沒有串接任何朋友。到選單的「訊息通知」輸入朋友的會員碼，對方同意後就能傳給他囉！';
  const to = clip(ask.to, 12);
  const hits = friends.filter((f) => f.name === to);
  const match = hits.length ? hits : friends.filter((f) => to && (f.name.includes(to) || to.includes(f.name)));
  if (match.length !== 1)
    return `要傳給誰呢？你串接的朋友有：${friends.map((f) => f.name).join('、')}。`;
  const f = match[0];
  if (!(await isPaidMember(db, subject, now))) return '傳給朋友是會員功能喔。';
  if (!(await isPaidMember(db, f.friend, now))) return `${f.name}目前不是會員，暫時收不到。`;
  let rows: any[] = [];
  if (ask.what === 'copy_day') {
    if (!DAY.test(ask.day)) return '要傳哪一天的行程呢？';
    const { data } = await db
      .from('line_oa_kit_sec_events')
      .select('day,time,title')
      .eq('line_user_id', subject)
      .eq('kind', 'event')
      .eq('day', ask.day)
      .eq('archived', false)
      .order('time', { ascending: true })
      .limit(20);
    rows = (data ?? []).map((e: any) => ({ kind: 'event', day: e.day, time: e.time ?? '', title: e.title }));
    if (!rows.length) return `${ask.day.slice(5).replace('-', '/')} 你沒有行程，沒有東西可以傳。`;
  } else if (['event', 'todo', 'memo'].includes(ask.what) && clip(ask.title, 80)) {
    if (ask.what === 'event' && !DAY.test(ask.day)) return '是哪一天呢？說清楚日期我再幫你傳。';
    rows = [{ kind: ask.what, day: DAY.test(ask.day) ? ask.day : null, time: ask.what === 'event' && HHMM.test(ask.time) ? ask.time : '', title: clip(ask.title, 80) }];
  } else return '要傳什麼給對方呢？再說一次內容吧。';
  const { error } = await db.from('line_oa_kit_sec_inbox').insert(rows.map((r) => ({ ...r, status: 'pending', from_user: subject, to_user: f.friend })));
  if (error) return '暫時傳不出去，請稍後再試。';
  const label = rows[0].kind === 'event' ? '行程' : rows[0].kind === 'todo' ? '待辦' : '備忘';
  return `📨 已把 ${rows.length} 筆${label}傳給${f.name}，等他同意後就會加進他的秘書。`;
}

/** For the morning / evening reminder: waiting items and new answers, as extra lines. */
export async function inboxNews(db: any, ids: string[], now = Date.now()) {
  const news = new Map<string, string>();
  if (!ids.length) return news;
  const [{ data: waiting }, { data: answered }] = await Promise.all([
    db.from('line_oa_kit_sec_inbox').select('to_user').in('to_user', ids).eq('status', 'pending').gte('created_at', fresh(now)).limit(2000),
    db.from('line_oa_kit_sec_inbox').select('id,from_user,status').in('from_user', ids).neq('status', 'pending').is('told_at', null).limit(2000),
  ]);
  for (const id of ids) {
    const w = (waiting ?? []).filter((r: any) => r.to_user === id).length;
    const a = (answered ?? []).filter((r: any) => r.from_user === id);
    const yes = a.filter((r: any) => r.status === 'accepted').length;
    const lines = [w ? `📥 有 ${w} 則朋友或群組傳來的訊息等你同意` : '', a.length ? `📨 你傳出的有 ${a.length} 則已回覆（${yes} 則同意）` : ''].filter(Boolean);
    if (lines.length) news.set(id, lines.join('\n') + '\n到選單的「訊息通知」查看。');
  }
  const told = (answered ?? []).map((r: any) => r.id);
  if (told.length) await db.from('line_oa_kit_sec_inbox').update({ told_at: new Date(now).toISOString() }).in('id', told);
  return news;
}

/** 群組 that brought items (from_user is a group id): their names. */
async function groupNames(db: any, ids: string[]) {
  const gids = [...new Set(ids.filter((id) => /^[CR]/.test(id)))];
  const map = new Map<string, string>();
  if (!gids.length) return map;
  const { data } = await db.from('line_oa_kit_sec_groups').select('group_id,name').in('group_id', gids);
  for (const g of data ?? []) map.set(g.group_id, `👥 ${g.name || '群組'}`);
  for (const id of gids) if (!map.has(id)) map.set(id, '👥 群組');
  return map;
}

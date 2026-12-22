// 串接 and 收到的訊息 (members only): two members link with each other's 會員碼 — one asks, the
// other agrees, then it works both ways and each names the other (小明, 小張…). In 皮可聊天模式
// a member can send a 行程・待辦・備忘 (or a whole day of 行程) to a linked friend by name; it
// waits in the friend's 收到的訊息 until they agree (then it is theirs) or decline. The sender
// sees the answer on the same page, and the morning / evening reminders mention what is new.
// Linking is not a referral. Every query is scoped to the verified LINE user; anything that writes
// a friend's rows is a database function (pico_link_*, pico_share_send) acting only as that user.

import { evdCheck, evdFill } from './aprico-evd.ts';

type Respond = (data: unknown, status?: number) => Response;
export const MAX_LINKS = 20;
export const INBOX_DAYS = 7; // a waiting item older than this can no longer be accepted
export const SHARE_ACTIONS = ['sec_links', 'sec_link_add', 'sec_link_accept', 'sec_link_rename', 'sec_link_remove', 'sec_inbox', 'sec_inbox_decide'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const nameOk = (v: unknown) => typeof v === 'string' && clip(v, 12).length > 0 && v.trim().length <= 12;
const shown = (l: any) => l.nickname || l.their_name || '朋友';
const fresh = (now: number) => new Date(now - INBOX_DAYS * 86400000).toISOString();

async function linksOf(db: any, owner: string) {
  const { data } = await db.from('pico_links').select('id,friend,status,nickname,their_name,created_at').eq('owner', owner).order('id', { ascending: true }).limit(100);
  return (data ?? []) as any[];
}
const linkView = (l: any) => ({ id: l.id, status: l.status, name: shown(l), nickname: l.nickname ?? '', theirName: l.their_name ?? '' });

/** Database answers (pico_* functions) as the member sees them. */
export const SHARE_ERRORS: Record<string, [string, number]> = {
  bad_code: ['會員碼的格式是 APR-XXXX', 400],
  bad_name: ['請幫對方取一個 1 到 12 個字的名字', 400],
  not_member: ['串接是會員功能。', 403],
  name_taken: ['已經有人叫這個名字了，換一個吧', 409],
  max: [`最多串接 ${MAX_LINKS} 位，請先解除一位。`, 409],
  unknown: ['找不到這組會員碼，請再確認一次。', 404],
  self: ['不能串接自己。', 400],
  exists: ['已經串接過或在等對方同意了。', 409],
  friend_not_member: ['對方目前不是會員，串接是會員之間的功能。', 403],
  not_found: ['找不到這個串接', 404],
};
/** Run a pico_* function; null when it worked, else the Response to send. */
export async function picoCall(db: any, fn: string, args: Record<string, unknown>, respond: Respond, errors = SHARE_ERRORS) {
  const { data, error } = await db.rpc(fn, args);
  if (error || !data) return { res: respond({ error: '暫時無法處理，請稍後再試' }, 503), data: null };
  if (data.error) {
    const [msg, status] = errors[data.error] ?? ['暫時無法處理，請稍後再試', 503];
    return { res: respond({ error: msg, code: String(data.error).toUpperCase() }, status), data };
  }
  return { res: null, data };
}

/**
 * 會員中心 actions for 串接 and 收到的訊息. `db` is the member's own handle (pico_app): anything
 * that touches the friend's rows goes through a database function that only acts as this member.
 * `name` is the LINE name from the verified token.
 */
export async function shareAction(b: any, db: any, subject: string, name: string, respond: Respond, now = Date.now()) {
  const links = async () => respond({ links: (await linksOf(db, subject)).map(linkView) });
  if (b.action === 'sec_links') return links();
  if (b.action === 'sec_inbox') return inbox(db, subject, respond, now);
  if (b.action === 'sec_inbox_decide') return decide(b, db, subject, respond, now);
  const id = Number.isSafeInteger(b.id) ? b.id : 0;
  if (b.action === 'sec_link_remove') {
    const { res } = await picoCall(db, 'pico_link_remove', { p_id: id }, respond);
    return res ?? links();
  }
  if (b.action === 'sec_link_rename') {
    const mine = await linksOf(db, subject);
    const row = mine.find((l) => l.id === id);
    if (!row || row.status === 'received') return respond({ error: '找不到這個串接' }, 404);
    if (!nameOk(b.nickname)) return respond({ error: '名字請填 1 到 12 個字' }, 400);
    const nick = clip(b.nickname, 12);
    if (mine.some((l) => l.id !== row.id && l.nickname === nick)) return respond({ error: '已經有人叫這個名字了，換一個吧' }, 409);
    await db.from('pico_links').update({ nickname: nick }).eq('id', row.id).eq('owner', subject);
    return links();
  }
  if (!nameOk(b.nickname)) return respond({ error: '請幫對方取一個 1 到 12 個字的名字' }, 400);
  const nick = clip(b.nickname, 12);
  if (b.action === 'sec_link_accept') {
    const { res } = await picoCall(db, 'pico_link_accept', { p_id: id, p_nickname: nick }, respond, { ...SHARE_ERRORS, not_found: ['找不到這個邀請', 404] });
    return res ?? links();
  }
  if (b.action !== 'sec_link_add') return respond({ error: '不支援的操作' }, 400);
  const { res } = await picoCall(db, 'pico_link_request', { p_code: String(b.code ?? ''), p_nickname: nick, p_my_name: clip(name, 40) }, respond);
  return res ?? links();
}

/** 收到的訊息: what friends sent (waiting first) and the answers to what I sent. */
async function inbox(db: any, subject: string, respond: Respond, now: number) {
  const since = new Date(now - 30 * 86400000).toISOString();
  const cols = 'id,from_user,to_user,kind,day,time,end_time,location,title,status,created_at,decided_at';
  const [{ data: got }, { data: sent }, mine] = await Promise.all([
    db.from('pico_inbox').select(cols).eq('to_user', subject).gte('created_at', since).order('id', { ascending: false }).limit(200),
    db.from('pico_inbox').select(cols).eq('from_user', subject).gte('created_at', since).order('id', { ascending: false }).limit(200),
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
  if (unseen.length) await db.rpc('pico_inbox_mark_told', { p_ids: unseen });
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
    .from('pico_inbox')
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
    const made = list.map((r) => ({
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
      }));
    // 已經有的行程不再加一筆（aprico-evd.ts），只把舊的缺的地點補上。
    const { keep, dup } = await evdCheck(db, subject, made);
    const { error } = keep.length ? await db.from('pico_events').insert(keep) : { error: null };
    if (error) return respond({ error: '暫時無法加入，請稍後再試' }, 503);
    await evdFill(db, subject, dup);
  }
  if (list.length)
    await db
      .from('pico_inbox')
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

type Friend = { friend: string; name: string };
type ShareRow = { kind: string; day: string | null; time: string; title: string };
export const SHARE_PREFIX = 'sec_share:';
const SHARE_MINUTES = 30;

/**
 * What 皮可 would send and to whom: the friend found by name (or, from a confirmation card, by
 * their id among the member's active links) and the member's own rows. `say` when it cannot.
 */
async function planShare(db: any, subject: string, ask: ShareAsk, friendId = ''): Promise<{ say: string } | { f: Friend; rows: ShareRow[] }> {
  const friends = await shareFriends(db, subject);
  if (!friends.length) return { say: '你還沒有串接任何朋友。到選單的「訊息通知」輸入朋友的會員碼，對方同意後就能傳給他囉！' };
  let match: Friend[];
  if (friendId) {
    match = friends.filter((f) => f.friend === friendId);
    if (match.length !== 1) return { say: '你和這位朋友已經沒有串接了，沒有傳出去。' };
  } else {
    const to = clip(ask.to, 12);
    const hits = friends.filter((f) => f.name === to);
    match = hits.length ? hits : friends.filter((f) => to && (f.name.includes(to) || to.includes(f.name)));
    if (match.length !== 1) return { say: `要傳給誰呢？你串接的朋友有：${friends.map((f) => f.name).join('、')}。` };
  }
  const f = match[0];
  let rows: ShareRow[] = [];
  if (ask.what === 'copy_day') {
    if (!DAY.test(ask.day)) return { say: '要傳哪一天的行程呢？' };
    const { data } = await db
      .from('pico_events')
      .select('day,time,title')
      .eq('line_user_id', subject)
      .eq('kind', 'event')
      .eq('day', ask.day)
      .eq('archived', false)
      .order('time', { ascending: true })
      .limit(20);
    rows = (data ?? []).map((e: any) => ({ kind: 'event', day: e.day, time: e.time ?? '', title: e.title }));
    if (!rows.length) return { say: `${ask.day.slice(5).replace('-', '/')} 你沒有行程，沒有東西可以傳。` };
  } else if (['event', 'todo', 'memo'].includes(ask.what) && clip(ask.title, 80)) {
    if (ask.what === 'event' && !DAY.test(ask.day)) return { say: '是哪一天呢？說清楚日期我再幫你傳。' };
    rows = [{ kind: ask.what, day: DAY.test(ask.day) ? ask.day : null, time: ask.what === 'event' && HHMM.test(ask.time) ? ask.time : '', title: clip(ask.title, 80) }];
  } else return { say: '要傳什麼給對方呢？再說一次內容吧。' };
  return { f, rows };
}

const kindLabel = (k: string) => (k === 'event' ? '行程' : k === 'todo' ? '待辦' : '備忘');

async function sendRows(db: any, f: Friend, rows: ShareRow[]) {
  // The database checks both sides agreed and are members, and only writes into the friend's inbox.
  const { data, error } = await db.rpc('pico_share_send', { p_friend: f.friend, p_rows: rows });
  if (data?.error === 'not_member') return '傳給朋友是會員功能喔。';
  if (data?.error === 'friend_not_member') return `${f.name}目前不是會員，暫時收不到。`;
  if (data?.error === 'not_linked') return `你和${f.name}還沒完成串接，等對方同意後就能傳囉。`;
  if (error || !data?.ok) return '暫時傳不出去，請稍後再試。';
  return `📨 已把 ${rows.length} 筆${kindLabel(rows[0].kind)}傳給${f.name}，等他同意後就會加進他的秘書。`;
}

/** Send straight away (used once the member has tapped 確認傳送). Returns 皮可's reply. */
export async function sendShare(db: any, subject: string, ask: ShareAsk, now = Date.now(), friendId = '') {
  const p = await planShare(db, subject, ask, friendId);
  return 'say' in p ? p.say : sendRows(db, p.f, p.rows);
}

/** Postback data of 確認傳送: who and what, valid for 30 minutes. The rows are read again on tap. */
export function shareData(ask: ShareAsk, friend: string, now: number) {
  const pack = (n: number) => SHARE_PREFIX + JSON.stringify({ f: friend, w: ask.what, d: ask.day, t: ask.time, n: clip(ask.title, n), x: Math.floor(now / 60000) + SHARE_MINUTES });
  let n = 80;
  while (n > 1 && pack(n).length > 300) n--;
  return pack(n);
}

const INK = '#2B2A4A',
  MUTE = '#8A8DB0',
  ACCENT = '#5866D6',
  SKY = '#E4E8FF';
const line = (t: string, o: Record<string, unknown> = {}) => ({ type: 'text', text: t || ' ', size: 'sm', color: INK, wrap: true, ...o });

/**
 * 皮可 understood "send this to a friend": nothing is sent yet. The member sees who and what on a
 * card and only 確認傳送 sends it, so a misheard name or an instruction hidden in a message cannot
 * send their 行程 to someone on its own. Returns the LINE message (a text when it cannot).
 */
export async function askShare(db: any, subject: string, ask: ShareAsk, now = Date.now()) {
  const p = await planShare(db, subject, ask);
  if ('say' in p) return { type: 'text', text: p.say };
  const { f, rows } = p;
  const when = (r: ShareRow) => (r.day ? `${r.day.slice(5).replace('-', '/')}${r.time ? ` ${r.time}` : ''}` : '');
  const shown = rows.slice(0, 10);
  return {
    type: 'flex',
    altText: `要把 ${rows.length} 筆${kindLabel(rows[0].kind)}傳給${f.name}嗎？`,
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: SKY,
        paddingAll: '12px',
        contents: [line(`📨 要傳給${f.name}嗎？`, { weight: 'bold', size: 'md' }), line(`${rows.length} 筆${kindLabel(rows[0].kind)}`, { size: 'xs', color: MUTE, margin: 'xs' })],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          ...shown.map((r) => ({
            type: 'box',
            layout: 'horizontal',
            spacing: 'md',
            contents: [line(when(r), { size: 'xs', color: MUTE, flex: 3 }), line(r.title, { flex: 7 })],
          })),
          rows.length > shown.length ? line(`還有 ${rows.length - shown.length} 筆一起傳。`, { size: 'xs', color: MUTE }) : null,
          line('按「確認傳送」才會傳出去；對方同意後才會加進他的秘書。', { size: 'xs', color: MUTE, margin: 'md' }),
        ].filter(Boolean),
      },
      footer: {
        type: 'box',
        layout: 'horizontal',
        spacing: 'md',
        contents: [
          { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '取消', data: SHARE_PREFIX + 'cancel', displayText: '取消' } },
          { type: 'button', style: 'primary', height: 'sm', color: ACCENT, action: { type: 'postback', label: '確認傳送', data: shareData(ask, f.friend, now), displayText: '確認傳送' } },
        ],
      },
    },
  };
}

/** 確認傳送 / 取消 tapped on the card. The friend must still be linked; rows are read again. */
export async function applyShare(db: any, subject: string, data: string, now = Date.now()) {
  const raw = data.slice(SHARE_PREFIX.length);
  if (raw === 'cancel') return '好，不傳了 👌';
  let p: any = null;
  try {
    p = JSON.parse(raw);
  } catch {
    p = null;
  }
  if (!p || typeof p.f !== 'string' || !p.f) return '這張確認卡看不懂，請再跟皮可說一次。';
  if (!(Number(p.x) * 60000 > now)) return '這張確認卡已經過期了，請再跟皮可說一次要傳什麼。';
  const ask: ShareAsk = { to: '', what: String(p.w ?? ''), day: clip(p.d, 10), time: clip(p.t, 5), title: clip(p.n, 80) };
  return sendShare(db, subject, ask, now, p.f);
}

/** For the morning / evening reminder: waiting items and new answers, as extra lines. */
export async function inboxNews(db: any, ids: string[], now = Date.now()) {
  const news = new Map<string, string>();
  if (!ids.length) return news;
  const [{ data: waiting }, { data: answered }] = await Promise.all([
    db.from('pico_inbox').select('to_user').in('to_user', ids).eq('status', 'pending').gte('created_at', fresh(now)).limit(2000),
    db.from('pico_inbox').select('id,from_user,status').in('from_user', ids).neq('status', 'pending').is('told_at', null).limit(2000),
  ]);
  for (const id of ids) {
    const w = (waiting ?? []).filter((r: any) => r.to_user === id).length;
    const a = (answered ?? []).filter((r: any) => r.from_user === id);
    const yes = a.filter((r: any) => r.status === 'accepted').length;
    const lines = [w ? `📥 有 ${w} 則朋友或群組傳來的訊息等你同意` : '', a.length ? `📨 你傳出的有 ${a.length} 則已回覆（${yes} 則同意）` : ''].filter(Boolean);
    if (lines.length) news.set(id, lines.join('\n') + '\n到選單的「訊息通知」查看。');
  }
  const told = (answered ?? []).map((r: any) => r.id);
  if (told.length) await db.from('pico_inbox').update({ told_at: new Date(now).toISOString() }).in('id', told);
  return news;
}

/** 群組 that brought items (from_user is a group id): their names. */
async function groupNames(db: any, ids: string[]) {
  const gids = [...new Set(ids.filter((id) => /^[CR]/.test(id)))];
  const map = new Map<string, string>();
  if (!gids.length) return map;
  const { data } = await db.from('pico_groups').select('group_id,name').in('group_id', gids);
  for (const g of data ?? []) map.set(g.group_id, `👥 ${g.name || '群組'}`);
  for (const id of gids) if (!map.has(id)) map.set(id, '👥 群組');
  return map;
}

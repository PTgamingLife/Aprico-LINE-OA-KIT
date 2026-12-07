// 專注訓練第三步: 外部內容、審核員、分享想法.
//   * 週六 10:00 kmFetch: the 白名單 feeds → AI keeps what fits next week's theme (正／反), viewpoints only.
//   * 週日 23:30 kmAutoPick: nobody picked → the best 正 and 反 (or the one best) by quality.
//   * 審核員 (the owner, and members who used a reward on it) pick in the 審核 tab.
//   * 分享想法: AI masks and reviews it; passed → queued, replaces 想法 2 on the next 三個想法.
import { claudeText } from './metered-text.ts';
import { kmAddDays, kmThemeOf } from './aprico-km-model.ts';
import { weekOf } from './aprico-km-synth-model.ts';
import {
  canPick, capOutside, cleanScreen, cleanShare, KM_SHARE_MAX, KM_SOURCES, parseFeed, SCREEN_INSTRUCTIONS, SCREEN_SCHEMA,
  SHARE_INSTRUCTIONS, SHARE_SCHEMA,
} from './aprico-km-ext-model.ts';

type Respond = (data: unknown, status?: number) => Response;
const EXT_COLS = 'id,week,source,title,url,stance,side,units,quality,status';

async function ask(aiKey: string, instructions: string, input: unknown, schema: any, max: number, fetcher: typeof fetch) {
  const r: any = await claudeText(aiKey, { instructions, input: JSON.stringify(input), schema }, max, fetcher).catch(() => null);
  try {
    return r?.text ? JSON.parse(r.text) : null;
  } catch {
    return null;
  }
}

/** Members who finished a conversation in the 7 days before `day` (at least 1). */
export async function activePeople(db: any, day: string) {
  const { data } = await db.from('line_oa_kit_km_dialogues').select('line_user_id').eq('status', 'done').gte('day', kmAddDays(day, -7)).limit(2000);
  return Math.max(1, new Set(((data ?? []) as any[]).map((r) => r.line_user_id)).size);
}

/** The week a reviewer works on: on 週六・週日 the coming one, otherwise this one. */
export const reviewWeek = (day: string) => {
  const dow = new Date(day + 'T00:00:00Z').getUTCDay();
  return dow === 6 || dow === 0 ? kmAddDays(weekOf(day), 7) : weekOf(day);
};

export async function isReviewer(db: any, subject: string, owner: string, week: string) {
  if (owner && subject === owner) return true;
  const { data } = await db.from('line_oa_kit_km_reviewers').select('week').eq('week', week).eq('line_user_id', subject).limit(1).maybeSingle();
  return Boolean(data);
}

async function balanceOf(db: any, subject: string) {
  const { data } = await db.from('line_oa_kit_km_points').select('points').eq('line_user_id', subject).limit(5000);
  return ((data ?? []) as any[]).reduce((n, r) => n + Number(r.points || 0), 0);
}

/** 週六: next week's candidates. Returns how many were kept. */
export async function kmFetch(db: any, aiKey: string, day: string, fetcher: typeof fetch = fetch) {
  const week = kmAddDays(weekOf(day), 7);
  const { data: had } = await db.from('line_oa_kit_km_ext_items').select('id').eq('week', week).limit(1).maybeSingle();
  if (had) return 0;
  const all: { source: string; title: string; url: string; summary: string }[] = [];
  for (const s of KM_SOURCES) {
    const res = await fetcher(s.url, { headers: { accept: 'application/rss+xml, application/atom+xml, text/xml' }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) continue;
    const xml = await res.text().catch(() => '');
    all.push(...parseFeed(xml).map((x) => ({ ...x, source: s.name })));
  }
  if (!all.length) return 0;
  const theme = kmThemeOf(week);
  const out = cleanScreen(
    await ask(aiKey, SCREEN_INSTRUCTIONS, { theme: theme.name, why: theme.why, articles: all.map((a, i) => ({ item: i, source: a.source, title: a.title, summary: a.summary })) }, SCREEN_SCHEMA, 2500, fetcher),
    all.length,
  );
  if (!out.items.length) return 0;
  const rows = out.items.map((x: any) => ({
    week,
    theme: theme.key,
    source: all[x.item].source,
    title: all[x.item].title,
    url: all[x.item].url,
    stance: out.stance,
    side: x.side,
    quality: x.quality,
    units: x.units,
  }));
  const { error } = await db.from('line_oa_kit_km_ext_items').upsert(rows, { onConflict: 'week,url', ignoreDuplicates: true });
  return error ? 0 : rows.length;
}

/** 週日晚上: nobody picked for next week → the best by quality within the quota. */
export async function kmAutoPick(db: any, day: string) {
  const week = kmAddDays(weekOf(day), 7);
  const { data } = await db.from('line_oa_kit_km_ext_items').select(EXT_COLS).eq('week', week).order('quality', { ascending: false }).limit(20);
  const list = (data ?? []) as any[];
  if (!list.length || list.some((x) => x.status === 'picked')) return 0;
  const people = await activePeople(db, day);
  const picked: any[] = [];
  for (const x of list) if (canPick(picked, x.side, people)) picked.push(x);
  if (!picked.length) return 0;
  await db.from('line_oa_kit_km_ext_items').update({ status: 'picked', picked_by: 'AI' }).in('id', picked.map((x) => x.id));
  return picked.length;
}

/** The outside viewpoints for a 合成 of `week`'s theme: units of the picked articles, capped at 30%. */
export async function outsideUnits(db: any, week: string, members: number) {
  const { data: items } = await db.from('line_oa_kit_km_ext_items').select('id,units,quality,week').eq('week', week).eq('status', 'picked').limit(4);
  const list = (items ?? []) as any[];
  if (!list.length) return [];
  const { data: have } = await db.from('line_oa_kit_km_units').select('id,line_user_id,cluster_id,quality,text,ext_id').in('ext_id', list.map((x) => x.id)).limit(40);
  const known = new Set(((have ?? []) as any[]).map((u) => u.ext_id));
  const add = list
    .filter((x) => !known.has(x.id))
    .flatMap((x) => ((x.units ?? []) as string[]).map((text) => ({ ext_id: x.id, line_user_id: null, day: x.week, text, quality: x.quality })));
  let made: any[] = [];
  if (add.length) made = (await db.from('line_oa_kit_km_units').insert(add).select('id,line_user_id,cluster_id,quality,text,ext_id')).data ?? [];
  return capOutside([...((have ?? []) as any[]), ...made], members);
}

/** The oldest queued 分享, as an idea for 想法 2 (null when the queue is empty). */
export async function nextShare(db: any) {
  const { data } = await db.from('line_oa_kit_km_shares').select('id,line_user_id,name,title,body,action').eq('status', 'queued').order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data
    ? { title: data.title, body: data.body, action: data.action, cluster: 0, from: {}, outside: 0, share: data.id as number, sharer: data.line_user_id as string, by: data.name as string }
    : null;
}

/** What the page needs for the 分享 and 審核 tabs. */
export async function extHome(db: any, subject: string, owner: string, day: string) {
  const week = reviewWeek(day);
  const [reviewer, balance, people, { data: mine }] = await Promise.all([
    isReviewer(db, subject, owner, week),
    balanceOf(db, subject),
    activePeople(db, day),
    db.from('line_oa_kit_km_shares').select('status,title,vote_day').eq('line_user_id', subject).order('created_at', { ascending: false }).limit(3),
  ]);
  let review = null;
  if (reviewer) {
    const { data } = await db.from('line_oa_kit_km_ext_items').select(EXT_COLS).eq('week', week).order('quality', { ascending: false }).limit(20);
    review = { week, people, items: ((data ?? []) as any[]).map((x) => ({ id: x.id, source: x.source, title: x.title, url: x.url, stance: x.stance, side: x.side, units: x.units, picked: x.status === 'picked' })) };
  }
  // Only open or not: the score itself is never shown.
  return { shareOpen: balance >= people, myShares: (mine ?? []) as any[], review };
}

async function spend(db: any, subject: string, day: string) {
  const need = await activePeople(db, day);
  if ((await balanceOf(db, subject)) < need) return '智慧點還不夠，繼續累積就會打開。';
  const { error } = await db.from('line_oa_kit_km_points').insert([{ line_user_id: subject, day, kind: 'spend', points: -need }]);
  return error ? '今天已經用過一次獎勵了，明天再來。' : '';
}

/** km_share / km_nominate / km_pick. */
export async function extAction(b: any, db: any, subject: string, respond: Respond, ctx: { aiKey: string; owner: string; name: string; day: string; fetcher: typeof fetch }) {
  const { day } = ctx;
  if (b.action === 'km_pick') {
    const week = reviewWeek(day);
    if (!(await isReviewer(db, subject, ctx.owner, week))) return respond({ error: '這週你不是審核員' }, 403);
    if (!Number.isInteger(b.id)) return respond({ error: '資料格式不正確' }, 400);
    const { data } = await db.from('line_oa_kit_km_ext_items').select(EXT_COLS).eq('week', week).limit(20);
    const list = (data ?? []) as any[];
    const it = list.find((x) => x.id === b.id);
    if (!it) return respond({ error: '找不到這篇' }, 404);
    if (b.pick && it.status !== 'picked') {
      if (!canPick(list.filter((x) => x.status === 'picked'), it.side, await activePeople(db, day)))
        return respond({ error: '這週的篇數已滿（正反各一篇），先取消另一篇。' }, 409);
    }
    const { error } = await db
      .from('line_oa_kit_km_ext_items')
      .update({ status: b.pick ? 'picked' : 'candidate', picked_by: b.pick ? (subject === ctx.owner ? '管理者' : '審核員') : '' })
      .eq('id', it.id);
    return error ? respond({ error: '暫時無法儲存' }, 503) : respond({ ok: true });
  }
  if (b.action === 'km_nominate') {
    const week = kmAddDays(weekOf(day), 7);
    if (await isReviewer(db, subject, ctx.owner, week)) return respond({ error: '你已經是下週的審核員了' }, 409);
    const no = await spend(db, subject, day);
    if (no) return respond({ error: no }, 409);
    const { error } = await db.from('line_oa_kit_km_reviewers').insert([{ week, line_user_id: subject }]);
    return error ? respond({ error: '暫時無法登記' }, 503) : respond({ ok: true, week });
  }
  // km_share
  const text = typeof b.text === 'string' ? b.text.replace(/\s+/g, ' ').trim().slice(0, KM_SHARE_MAX) : '';
  if (text.length < 10) return respond({ error: '多寫一點，至少 10 個字。' }, 400);
  const need = await activePeople(db, day);
  if ((await balanceOf(db, subject)) < need) return respond({ error: '智慧點還不夠，繼續累積就會打開。' }, 409);
  const review = cleanShare(await ask(ctx.aiKey, SHARE_INSTRUCTIONS, { text }, SHARE_SCHEMA, 600, ctx.fetcher));
  if (!review) return respond({ error: '暫時審不了，等一下再送一次。' }, 503);
  if (!review.ok) return respond({ rejected: review.reason }); // returned, nothing spent
  const no = await spend(db, subject, day);
  if (no) return respond({ error: no }, 409);
  const { error } = await db.from('line_oa_kit_km_shares').insert([
    { line_user_id: subject, name: b.named ? String(ctx.name || '').slice(0, 40) : '', title: review.title, body: review.body, action: review.action },
  ]);
  return error ? respond({ error: '暫時無法儲存' }, 503) : respond({ ok: true, title: review.title });
}

// 專注訓練第二步, run by the secretary tick (no member waits on it):
//   * 00:30 kmSettle: yesterday's votes → 投票分 and the 獎金池 (smart points, never shown).
//   * 00:30 kmSynth: finished conversations not used yet (once 6 people have one) → masked
//     viewpoint units → categories → today's 三個想法. 對話分 is booked here.
//   * 週日 09:00 kmCheers: one encouraging note to each member who talked this week (the only push).
import { claudeText } from './metered-text.ts';
import { kmTalk, kmThemeOf, type KmTurn } from './aprico-km-model.ts';
import {
  CHEER_INSTRUCTIONS, CLASSIFY_INSTRUCTIONS, CLASSIFY_SCHEMA, cleanUnits, contributors, IDEAS_INSTRUCTIONS, IDEAS_SCHEMA,
  type KmIdea, KM_MIN_PEOPLE, type KmUnit, pickClusters, poolShares, UNITS_INSTRUCTIONS, UNITS_SCHEMA, weekOf,
} from './aprico-km-synth-model.ts';
import { nextShare, outsideUnits } from './aprico-km-ext.ts';

type Push = (to: string, messages: any[]) => Promise<unknown>;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

async function ask(aiKey: string, instructions: string, input: unknown, schema: any, max: number, fetcher: typeof fetch) {
  const r: any = await claudeText(aiKey, { instructions, input: JSON.stringify(input), schema }, max, fetcher).catch(() => null);
  try {
    return r?.text ? JSON.parse(r.text) : null;
  } catch {
    return null;
  }
}

/** Book points once per (member, day, kind); a repeat run changes nothing. */
async function book(db: any, rows: { line_user_id: string; day: string; kind: string; points: number }[]) {
  if (rows.length) await db.from('line_oa_kit_km_points').upsert(rows, { onConflict: 'line_user_id,day,kind', ignoreDuplicates: true });
}

/** The ideas members vote on today, from conversations not used yet. */
export async function kmSynth(db: any, aiKey: string, today: string, fetcher: typeof fetch = fetch) {
  const { data: done } = await db.from('line_oa_kit_km_syntheses').select('vote_day').eq('vote_day', today).limit(1).maybeSingle();
  if (done) return 0;
  const { data: rows } = await db
    .from('line_oa_kit_km_dialogues')
    .select('id,line_user_id,day,theme,item,turns,summary')
    .eq('status', 'done')
    .is('synth_day', null)
    .lt('day', today)
    .order('day', { ascending: true })
    .limit(300);
  const list = (rows ?? []) as any[];
  const people = new Set(list.map((d) => d.line_user_id)).size;
  if (people < KM_MIN_PEOPLE) return 0;
  const theme = kmThemeOf(list[list.length - 1].day);

  // 1. Mask and split each conversation (4 at a time).
  const fresh: KmUnit[] = [];
  for (let i = 0; i < list.length; i += 4)
    await Promise.all(
      list.slice(i, i + 4).map(async (d) => {
        const out = await ask(aiKey, UNITS_INSTRUCTIONS, { item: d.item, conversation: kmTalk((d.turns ?? []) as KmTurn[]), summary: d.summary }, UNITS_SCHEMA, 600, fetcher);
        const units = cleanUnits(out);
        if (!units.length) return;
        const { data } = await db
          .from('line_oa_kit_km_units')
          .insert(units.map((u: any) => ({ dialogue_id: d.id, line_user_id: d.line_user_id, day: d.day, text: u.text, quality: u.quality })))
          .select('id,line_user_id,cluster_id,quality,text');
        fresh.push(...((data ?? []) as KmUnit[]));
      }),
    );
  if (!fresh.length) return 0;
  // 外部觀點 picked for this week (at most 30%; they carry no owner, their pool share is void).
  const outside = (await outsideUnits(db, weekOf(list[list.length - 1].day), fresh.length).catch(() => [])) as KmUnit[];
  const pool = [...fresh, ...outside];
  const todo = pool.filter((u) => !u.cluster_id);

  // 2. Sort them into categories (new names become new categories).
  const { data: known } = await db.from('line_oa_kit_km_clusters').select('id,name,summary').eq('theme', theme.key).order('id', { ascending: false }).limit(80);
  const out = await ask(
    aiKey,
    CLASSIFY_INSTRUCTIONS,
    { theme: theme.name, categories: known ?? [], units: todo.map((u, i) => ({ unit: i, text: u.text })) },
    CLASSIFY_SCHEMA,
    2000,
    fetcher,
  );
  if (!out) return 0;
  const ids = new Set(((known ?? []) as any[]).map((c) => c.id));
  const made = new Map<string, number>();
  for (const a of Array.isArray(out.assign) ? out.assign : []) {
    const u = todo[a?.unit];
    if (!u) continue;
    let cluster = ids.has(a.cluster) ? (a.cluster as number) : 0;
    const name = clip(a.name, 40);
    if (!cluster && name) {
      if (!made.has(name)) {
        const { data: c } = await db.from('line_oa_kit_km_clusters').insert([{ theme: theme.key, name, summary: clip(u.text, 200) }]).select('id').maybeSingle();
        if (c?.id) made.set(name, c.id);
      }
      cluster = made.get(name) ?? 0;
    }
    if (!cluster) continue;
    u.cluster_id = cluster;
    await db.from('line_oa_kit_km_units').update({ cluster_id: cluster }).eq('id', u.id);
  }

  // 3. The three ideas.
  const picked = pickClusters(pool);
  if (!picked.length) return 0;
  const names = new Map<number, string>([...((known ?? []) as any[]).map((c) => [c.id, c.name] as [number, string]), ...[...made].map(([n, id]) => [id, n] as [number, string])]);
  const written = await ask(
    aiKey,
    IDEAS_INSTRUCTIONS,
    { theme: theme.name, categories: picked.map((c) => ({ name: names.get(c.id) ?? '', units: pool.filter((u) => u.cluster_id === c.id).map((u) => u.text) })) },
    IDEAS_SCHEMA,
    1500,
    fetcher,
  );
  const ideas: KmIdea[] = picked
    .map((c, i) => {
      const w = written?.ideas?.[i];
      return { title: clip(w?.title, 24), body: clip(w?.body, 220), action: clip(w?.action, 60), cluster: c.id, ...contributors(pool, c.id) };
    })
    .filter((x) => x.title && x.body);
  if (!ideas.length) return 0;
  // 💌 成員分享: the oldest waiting one takes 想法 2's place.
  const share = await nextShare(db).catch(() => null);
  if (share) ideas.splice(1, ideas.length > 1 ? 1 : 0, share as KmIdea);
  const { error } = await db.from('line_oa_kit_km_syntheses').insert([{ vote_day: today, theme: theme.key, people, ideas }]);
  if (error) return 0;
  if (share) await db.from('line_oa_kit_km_shares').update({ status: 'used', vote_day: today }).eq('id', share.share);
  await db.from('line_oa_kit_km_dialogues').update({ synth_day: today }).in('id', list.map((d) => d.id));
  // 對話分: 1 for each finished conversation, on its own day.
  await book(db, list.map((d) => ({ line_user_id: d.line_user_id, day: d.day, kind: 'dialogue', points: 1 })));
  return ideas.length;
}

/** Days whose voting is over: 投票分 and the 獎金池. */
export async function kmSettle(db: any, today: string) {
  const { data: open } = await db.from('line_oa_kit_km_syntheses').select('vote_day,people,ideas').eq('settled', false).lt('vote_day', today).limit(14);
  let n = 0;
  for (const s of (open ?? []) as any[]) {
    const { data: votes } = await db.from('line_oa_kit_km_votes').select('line_user_id,idea').eq('vote_day', s.vote_day).limit(1000);
    const vs = (votes ?? []) as { line_user_id: string; idea: number }[];
    const ideas = (s.ideas ?? []) as KmIdea[];
    // 審核員's votes that week do not count toward the result (they still get 投票分).
    const { data: rev } = await db.from('line_oa_kit_km_reviewers').select('line_user_id').eq('week', weekOf(s.vote_day)).limit(20);
    const off = new Set(((rev ?? []) as any[]).map((r) => r.line_user_id));
    const counts = ideas.map((_, i) => vs.filter((v) => v.idea === i && !off.has(v.line_user_id)).length);
    await book(db, vs.map((v) => ({ line_user_id: v.line_user_id, day: s.vote_day, kind: 'vote', points: 1 })));
    const pool = poolShares(ideas, counts, s.people);
    await book(db, Object.entries(pool).filter(([, p]) => p > 0).map(([uid, p]) => ({ line_user_id: uid, day: s.vote_day, kind: 'pool', points: p })));
    // 分享者: votes ÷ 2, whatever the rank.
    await book(db, ideas.flatMap((x, i) => (x.sharer && counts[i] ? [{ line_user_id: x.sharer, day: s.vote_day, kind: 'bonus', points: counts[i] / 2 }] : [])));
    await db.from('line_oa_kit_km_syntheses').update({ settled: true }).eq('vote_day', s.vote_day);
    n++;
  }
  return n;
}

/** 週日上午: a note to each member who finished a conversation this week (once a week). */
export async function kmCheers(db: any, aiKey: string, today: string, push: Push, fetcher: typeof fetch = fetch) {
  const week = weekOf(today);
  const { data: rows } = await db
    .from('line_oa_kit_km_dialogues')
    .select('line_user_id,day,item,summary')
    .eq('status', 'done')
    .gte('day', week)
    .lt('day', today)
    .order('day', { ascending: true })
    .limit(2000);
  const by = new Map<string, any[]>();
  for (const d of (rows ?? []) as any[]) by.set(d.line_user_id, [...(by.get(d.line_user_id) ?? []), d]);
  if (!by.size) return 0;
  const { data: sent } = await db.from('line_oa_kit_km_cheers').select('line_user_id').eq('week', week).limit(2000);
  const skip = new Set(((sent ?? []) as any[]).map((r) => r.line_user_id));
  const [{ data: votes }, { data: syn }] = await Promise.all([
    db.from('line_oa_kit_km_votes').select('line_user_id,vote_day,idea').in('line_user_id', [...by.keys()]).gte('vote_day', week).limit(5000),
    db.from('line_oa_kit_km_syntheses').select('vote_day,ideas').gte('vote_day', week).limit(7),
  ]);
  const ideaOf = (day: string, i: number) => ((syn ?? []) as any[]).find((s) => s.vote_day === day)?.ideas?.[i]?.title ?? '';
  const theme = kmThemeOf(week).name;
  let n = 0;
  for (const [uid, days] of by) {
    if (skip.has(uid)) continue;
    const chose = ((votes ?? []) as any[]).filter((v) => v.line_user_id === uid).map((v) => ideaOf(v.vote_day, v.idea)).filter(Boolean);
    const r: any = await claudeText(aiKey, { instructions: CHEER_INSTRUCTIONS, input: JSON.stringify({ theme, days: days.map((d) => ({ day: d.day, item: d.item, summary: d.summary })), chose }) }, 400, fetcher).catch(() => null);
    const text = clip(r?.text, 400);
    if (!text) continue;
    const { error } = await db.from('line_oa_kit_km_cheers').insert([{ week, line_user_id: uid, text }]);
    if (error) continue;
    await push(uid, [{ type: 'text', text: `🌱 這週的你\n\n${text}` }]).catch(() => {});
    n++;
  }
  return n;
}

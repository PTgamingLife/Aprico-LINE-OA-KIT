// 單次提醒（rm1_）：讀一句話設提醒、按鈕（做完了／30 分鐘後再提醒／取消）、排程送出。規則見 aprico-rm1-model.ts。
import { claudeText, FAST_MODEL } from './metered-text.ts';
import { logUsage } from './pico-brain.ts';
import { tgLog } from './aprico-tg.ts';
import { askBack } from './aprico-sec-pico-act.ts';
import { remindOn, secSettings } from './aprico-sec-model.ts';
import {
  RM1_INSTRUCTIONS, RM1_KIND, RM1_LATE_MS, RM1_PREFIX, RM1_SCHEMA, rm1Clean, rm1DayWord, rm1DueMessage, type Rm1Item, rm1Later, rm1Line, rm1Ms, rm1Promise, rm1Slot, rm1Tap,
} from './aprico-rm1-model.ts';

const WEEK = '日一二三四五六';
const label = (day: string) => `${day}（週${WEEK[new Date(day + 'T00:00:00Z').getUTCDay()]}）`;

/** 沒設成（沒說時間、時間已過）：回這句，下一句短回答會接上前一句。 */
export type Rm1Ask = { ask: string };
/** 設好了：確認卡的內容；join = 附會員中心按鈕，event = 同一句還講了行程，take = 這一則算完的額度。 */
export type Rm1Set = { title: string; body: string; join: boolean; cancel: string; event: boolean; take?: any };

/**
 * 把這句話設成提醒。回 null = 不是要設提醒（照平常處理）或 AI 沒回。`commit` 在真的設好時才算一則，
 * 回傳值的 kind 用來判斷現在是不是試用（舊好友在這一則才開始試用）。
 */
export async function rm1Set(
  c: { db: any; aiKey: string; userId: string; now: number; fetcher: typeof fetch; peek: any; testing: boolean; commit: () => Promise<any> },
  text: string,
): Promise<Rm1Ask | Rm1Set | null> {
  const local = new Date(c.now + 8 * 3600000).toISOString();
  const today = local.slice(0, 10);
  const calendar = Array.from({ length: 35 }, (_, i) => label(new Date(Date.parse(today + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10)));
  const r: any = await claudeText(
    c.aiKey,
    { instructions: RM1_INSTRUCTIONS, input: JSON.stringify({ now: `${label(today)} ${local.slice(11, 16)}`, calendar, message: text.slice(0, 500) }), schema: RM1_SCHEMA, model: FAST_MODEL },
    500,
    c.fetcher,
  ).catch(() => null);
  await logUsage(c.db, c.userId, 'record', r).catch(() => {});
  let out: any = null;
  try {
    out = r?.text ? JSON.parse(r.text) : null;
  } catch {
    out = null;
  }
  const items = rm1Clean(out);
  if (!items.length) return null;

  const set: { kind: string; day: string; time: string; title: string; said: string; weekly: boolean }[] = [];
  const noTime: Rm1Item[] = [];
  const past: Rm1Item[] = [];
  for (const i of items) {
    if (!i.time) {
      noTime.push(i);
      continue;
    }
    if (i.repeat === 'daily') {
      // 定時提醒照原本的規則：08:15 在 08:00 那一格送。
      set.push({ kind: 'remind', day: today, time: i.time.slice(0, 3) + (Number(i.time.slice(3)) < 30 ? '00' : '30'), title: i.text, said: i.time, weekly: false });
      continue;
    }
    // 只說幾點沒說哪天：今天還沒到就今天，過了就明天。
    const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
    const slot = rm1Slot(i.date || today, i.time, c.now) ?? (i.date ? null : rm1Slot(tomorrow, i.time, c.now));
    if (slot) set.push({ kind: RM1_KIND, ...slot, title: i.text, said: i.time, weekly: i.repeat === 'other' });
    else past.push(i);
  }
  if (!set.length) {
    await askBack(c.db, c.userId, text, c.now).catch(() => {});
    if (noTime.length) return { ask: `⏰ ${noTime[0].date ? `${rm1DayWord(noTime[0].date, today)}` : ''}幾點提醒你「${noTime[0].text}」呢？例如「早上9點」。` };
    return { ask: `⏰ ${past[0].date ? `${rm1DayWord(past[0].date, today)} ` : ''}${past[0].time} 已經過了，要改成什麼時候提醒你「${past[0].text}」呢？例如「明天早上9點」。` };
  }

  // 同一件事說兩次不重複記。
  const { data: old } = await c.db.from('pico_events').select('id,kind,day,time,title').eq('line_user_id', c.userId).in('kind', [RM1_KIND, 'remind']).eq('archived', false).limit(200);
  const same = (s: (typeof set)[number]) => (old ?? []).find((o: any) => o.kind === s.kind && o.title === s.title && o.time === s.time && (s.kind === 'remind' || o.day === s.day));
  const fresh = set.filter((s) => !same(s));
  let ids: number[] = set.map((s) => same(s)?.id).filter(Boolean);
  if (fresh.length) {
    const { data, error } = await c.db
      .from('pico_events')
      .insert(fresh.map((s) => ({ line_user_id: c.userId, kind: s.kind, day: s.day, time: s.time, end_time: '', location: '', amount: null, title: s.title })))
      .select('id');
    if (error) return { ask: '⏰ 提醒暫時設不了，請再傳一次。這一則不會扣次數。' };
    ids = [...ids, ...(data ?? []).map((d: any) => d.id)];
  }
  const take = await c.commit();

  const { data: me } = await c.db.from('pico_users').select('settings,trial_until').eq('line_user_id', c.userId).limit(1).maybeSingle();
  const k = ['member', 'trial', 'free'].includes(take?.kind) ? take.kind : c.peek?.kind;
  const who = {
    kind: (c.testing ? 'trial' : k === 'member' || k === 'trial' ? k : 'free') as 'member' | 'trial' | 'free',
    trialUntil: c.testing ? 0 : Date.parse(me?.trial_until ?? '') || 0,
    on: remindOn(secSettings(me?.settings), false),
  };
  const once = set.filter((s) => s.kind === RM1_KIND);
  const promise = rm1Promise(who, Math.max(0, ...once.map((s) => rm1Ms(s.day, s.time))), set.some((s) => s.kind === 'remind'));
  const first = set[0];
  const title =
    set.length > 1 ? `⏰ 好，${set.length} 件事都記下了` : first.kind === 'remind' ? `⏰ 好，每天 ${first.time} 叫你` : `⏰ 好，${rm1DayWord(first.day, today)} ${first.time} 叫你`;
  const moved = set.filter((s) => s.said !== s.time);
  const notes = [
    moved.length ? `我每半小時送一次提醒，所以 ${moved.map((s) => `${s.said} 的會在 ${s.time} 傳`).join('、')}。` : '',
    set.some((s) => s.weekly) ? '每週、每月重複的提醒還不支援，我先設最近這一次。' : '',
    noTime.length ? `「${noTime[0].text}」沒說幾點，請再跟我說一次時間。` : '',
    past.length ? `「${past[0].text}」的時間已經過了，沒有設。` : '',
  ].filter(Boolean);
  const body = [set.map((s) => (s.kind === 'remind' ? `每天 ${s.time}　${s.title}` : rm1Line(s))).join('\n'), notes.join('\n'), promise.text].filter(Boolean).join('\n\n');
  return {
    title: promise.join && who.kind === 'free' ? '⏰ 記下了' : title,
    body,
    join: promise.join,
    cancel: ids.length ? `${RM1_PREFIX}off:${ids.slice(0, 20).join(',')}` : '',
    event: out?.event === true,
    take,
  };
}

/** 做完了／30 分鐘後再提醒／取消這個提醒：只動本人的提醒。回傳要回的文字。 */
export async function rm1Apply(db: any, userId: string, data: string, now: number) {
  const tap = rm1Tap(data);
  if (!tap) return '這個按鈕看不懂，請再跟我說一次要提醒什麼。';
  const mine = (q: any, kinds: string[]) => q.eq('line_user_id', userId).in('kind', kinds).in('id', tap.ids);
  if (tap.act === 'off') {
    const { data: rows, error } = await mine(db.from('pico_events').delete(), [RM1_KIND, 'remind']).eq('archived', false).select('title');
    if (error) return '暫時取消不了，請稍後再按一次。';
    return rows?.length ? `🗑️ 已取消提醒：${rows.map((r: any) => r.title).join('、')}` : '這個提醒已經送出或不在了。';
  }
  if (tap.act === 'done') {
    const { data: rows, error } = await mine(db.from('pico_events').update({ archived: true, note: '做完了' }), [RM1_KIND]).select('title');
    if (error) return '暫時記不了，請稍後再按一次。';
    return rows?.length ? `👍 ${rows.map((r: any) => `「${r.title}」`).join('')}做完了，辛苦了！` : '這個提醒已經不在了。';
  }
  const slot = rm1Later(now);
  const { data: rows, error } = await mine(db.from('pico_events').update({ archived: false, note: '', ...slot }), [RM1_KIND]).select('title');
  if (error) return '暫時改不了，請稍後再按一次。';
  return rows?.length ? `好，${slot.time} 再提醒你一次：${rows.map((r: any) => r.title).join('、')}` : '這個提醒已經不在了。';
}

/**
 * 排程：這一格到期的單次提醒，只送給 `who`（會員、試用中而且開著提醒的人），一人一次推播。
 * 先標成已送再推，才不會重複；推播失敗就放回去，下一格再試（最多晚 2 小時）。回傳推了幾次。
 */
export async function rm1Tick(db: any, push: (to: string, messages: any[]) => Promise<unknown>, who: Set<string>, slot: { day: string; time: string }) {
  if (!who.size) return 0;
  const at = rm1Ms(slot.day, slot.time);
  const from = new Date(at - RM1_LATE_MS + 8 * 3600000).toISOString().slice(0, 10);
  const { data } = await db
    .from('pico_events')
    .select('id,line_user_id,day,time,title,created_at')
    .in('line_user_id', [...who])
    .eq('kind', RM1_KIND)
    .eq('archived', false)
    .gte('day', from)
    .lte('day', slot.day)
    .order('id', { ascending: true })
    .limit(2000);
  const due = new Map<string, any[]>();
  for (const r of data ?? []) {
    const ms = rm1Ms(r.day, r.time);
    if (ms <= at && ms > at - RM1_LATE_MS) due.set(r.line_user_id, [...(due.get(r.line_user_id) ?? []), r]);
  }
  let pushed = 0;
  for (const [id, all] of due) {
    const rows = all.slice(0, 20);
    const ids = rows.map((r) => r.id);
    const mark = (archived: boolean) => db.from('pico_events').update({ archived }).eq('line_user_id', id).eq('kind', RM1_KIND).in('id', ids);
    const { error } = await mark(true);
    if (error) continue;
    const ok = await Promise.resolve(push(id, [rm1DueMessage(rows, slot.day)])).then((r: any) => !(r instanceof Response) || r.ok, () => false);
    if (!ok) {
      await mark(false);
      continue;
    }
    pushed++;
    await tgLog(db, id, 'remind_sent', 'once', rows.length);
  }
  return pushed;
}

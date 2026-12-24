// POST /sec-tick (pg_cron every half hour, one-use tick): the Aprico OA secretary's clock.
//   * 整理: whoever's 整理時間 it is gets the day's kept messages organised into 行事曆 and
//     待辦備忘 (everyone; members are also sent the summary).
//   * 提醒 (members and friends on trial): 行事曆 早上/晚上, 待辦備忘 早上 (each with its own switch and
//     time), each 定時提醒 at its time and each 單次提醒 (rm1_) once.
//   * 推播佇列 (ob_, everyone): what waits in ob_queue (外部 AI 提議、整理結果、挑戰通知、續費提醒) goes out with
//     the morning or evening message, at each person's own two times: at most two pushes a day.
// Once a member's own OA is connected, Aprico's reminders are off unless they turn them back on.
import { evdCheck, evdFill, evdNote, evdRemember } from './aprico-evd.ts';
import { claudeText } from './metered-text.ts';
import { useTick } from './aprico-member.ts';
import { inboxNews } from './aprico-sec-share.ts';
import { groupCleanup, groupTick } from './aprico-sec-group-digest.ts';
import { kmCheers, kmSettle, kmSynth } from './aprico-km-synth.ts';
import { KM_CHEER_TIME, KM_SYNTH_TIME } from './aprico-km-synth-model.ts';
import { kmAutoPick, kmFetch } from './aprico-km-ext.ts';
import { KM_AUTOPICK_TIME, KM_FETCH_TIME } from './aprico-km-ext-model.ts';
import { KM_OFF, kmIsSunday } from './aprico-km-model.ts';
import { gcalTick } from './aprico-sec-gcal.ts';
import { DIGEST_INSTRUCTIONS, DIGEST_SCHEMA, digestRows, digestText, grounded, morningAt, morningText, nightText, remindOn, remindSlot, secSettings, secSlot } from './aprico-sec-model.ts';
import { apricoBuildCenterOpen } from './aprico-closed.ts';
import { brainAfter, brainAsk, knownFor } from './aprico-sec-brain.ts';
import type { Brain } from './pico-brain.ts';
import { obCleanup, obFlush, obQueue, obWaiting } from './aprico-ob.ts';
import { obDueAt } from './aprico-ob-model.ts';
import { rm1Tick } from './aprico-rm1.ts';
import { RM1_DAY_KINDS } from './aprico-rm1-model.ts';

type Push = (to: string, messages: any[]) => Promise<unknown>;
export type PushLog = { line_user_id: string; kind: 'morning' | 'night' | 'remind' | 'queue'; slot_at: string; sent_at: string; ok: boolean };
/** 這輪的推播紀錄一次寫進 pico.pico_push_log；寫不進去也不影響推播。 */
export async function savePushLog(db: any, rows: PushLog[]) {
  if (!rows.length || typeof db?.rpc !== 'function') return;
  try {
    await db.rpc('pico_push_log_add', { p_rows: rows.slice(0, 2000) });
  } catch {
    /* 紀錄失敗不擋推播 */
  }
}
const WEEK = '日一二三四五六';
const MAX_USERS = 24; // organised per tick (each one AI call)

/** Paid members, and which of them have their own OA connected. */
async function paidMembers(db: any, today: string) {
  const { data: subs } = await db
    .from('line_oa_kit_subscriptions')
    .select('line_subject')
    .eq('status', 'active')
    .gte('paid_until', today)
    .limit(2000);
  const ids: string[] = (subs ?? []).map((s: any) => s.line_subject).filter((id: string) => /^U[0-9a-f]{32}$/.test(id));
  if (!ids.length || !apricoBuildCenterOpen()) return { ids, own: new Set<string>() }; // 建置中心關閉：沒有自建 OA
  const { data: own } = await db.from('line_oa_kit_runtime_keys').select('line_subject').in('line_subject', ids).is('revoked_at', null);
  return { ids, own: new Set<string>((own ?? []).map((k: any) => k.line_subject)) };
}

/** 免費試用中的人（trial_until 還沒到）：和會員一樣收得到提醒推播；群組整理仍只給會員。 */
async function trialUsers(db: any, now: number) {
  const { data } = await db.from('pico_users').select('line_user_id,trial_until').gte('trial_until', new Date(now).toISOString()).limit(2000);
  return (data ?? []).map((u: any) => u.line_user_id as string).filter((id: string) => /^U[0-9a-f]{32}$/.test(id));
}

/** Their own OA was just connected: Aprico's reminders go off once, and they are told so. */
export async function muteForOwnOa(db: any, subject: string) {
  const { data: u } = await db.from('pico_users').select('settings').eq('line_user_id', subject).limit(1).maybeSingle();
  if (!u) return false; // never used the Aprico secretary: nothing to turn off
  const s = secSettings(u.settings);
  if (s.moved) return false;
  const { error } = await db.from('pico_users').update({ settings: { ...s, remind: false, moved: true } }).eq('line_user_id', subject);
  return !error;
}

async function settingsOf(db: any, ids: string[]) {
  if (!ids.length) return new Map<string, ReturnType<typeof secSettings>>();
  const { data } = await db.from('pico_users').select('line_user_id,settings').in('line_user_id', ids);
  const map = new Map(ids.map((id) => [id, secSettings(null)]));
  for (const u of data ?? []) map.set(u.line_user_id, secSettings(u.settings));
  return map;
}

const taipei = (iso: string) => new Date(Date.parse(iso) + 8 * 3600 * 1000).toISOString().slice(5, 16).replace('T', ' ');

/**
 * Organise one friend's kept messages now: rows saved, messages marked. Returns the rows,
 * or null when the AI could not do it (the messages wait for the next try).
 */
export async function organizeUser(db: any, aiKey: string, id: string, list: any[], now = Date.now(), fetcher: typeof fetch = fetch, brain?: Brain) {
  const slot = secSlot(now);
  const today = `${slot.day}（週${WEEK[new Date(slot.day + 'T00:00:00Z').getUTCDay()]}）`;
  // A week back to three weeks ahead, spelled out, so 禮拜三・下週三 land on the right date.
  const calendar = Array.from({ length: 28 }, (_, i) => {
    const d = new Date(Date.parse(slot.day + 'T00:00:00Z') + (i - 7) * 86400000);
    return `${d.toISOString().slice(0, 10)}（週${WEEK[d.getUTCDay()]}）`;
  });
  const input = { today, calendar, messages: list.slice(-60).map((m) => ({ sent: taipei(m.created_at), text: m.text })) };
  const ask = brainAsk({ instructions: DIGEST_INSTRUCTIONS, input, schema: DIGEST_SCHEMA }, !!brain, null, await knownFor(db, brain, id));
  const r: any = await claudeText(aiKey, ask, brain ? 2500 : 1500, fetcher).catch(() => null);
  let out: any = null;
  try {
    out = r?.text ? JSON.parse(r.text) : null;
  } catch {
    out = null;
  }
  if (!out) return null;
  // 已經有的行程不再存一次（aprico-evd.ts）：舊的缺地點就補上，24 小時內說「還是要新增」可以另外存。
  // 訊息裡沒講到的不存（grounded）。
  const said = list.slice(-60).map((m) => String(m.text ?? ''));
  const { keep, dup } = await evdCheck(db, id, digestRows(out, id, new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10)).filter((r) => grounded(r.title, said)));
  const rows = Object.assign(keep, { dup });
  if (rows.length) {
    const { error } = await db.from('pico_events').insert(rows);
    if (error) return null;
  }
  await evdFill(db, id, dup);
  await evdRemember(db, id, dup, now);
  await db
    .from('pico_messages')
    .update({ digested_at: new Date(now).toISOString() })
    .in('id', list.map((m) => m.id));
  // 皮可大腦：整理出的行程連上實體；整理過的訊息也算抽過（實體名稱出現在訊息裡就連上）。
  await brainAfter(db, brain, id, 'organize', r, out, null, [{ kind: 'event', titles: rows.map((x) => x.title) }], now,
    list.slice(-60).map((m) => ({ kind: 'message' as const, id: m.id, title: m.text })));
  return rows;
}

export async function secTick(req: Request, db: any, aiKey: string, push: Push, now = Date.now(), fetcher: typeof fetch = fetch, brain?: Brain) {
  if (!(await useTick(req, db))) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const slot = secSlot(now);
  const [paid, trial] = await Promise.all([paidMembers(db, slot.day), trialUsers(db, now).catch(() => [] as string[])]);
  let organised = 0,
    pushed = 0;
  // 推播紀錄（pico_push_log）：每次推播記誰、哪種、這輪的時段、成功與否，不存內容。用來算「準時送達」。
  const slotAt = `${slot.day}T${slot.time}:00+08:00`;
  const sentLog: PushLog[] = [];
  const logged = (kind: PushLog['kind']): Push => async (to, messages) => {
    let ok = false;
    try {
      const r: any = await push(to, messages);
      ok = !(r && typeof r === 'object' && 'ok' in r && r.ok === false);
      return r;
    } finally {
      sentLog.push({ line_user_id: to, kind, slot_at: slotAt, sent_at: new Date(Date.now()).toISOString(), ok });
    }
  };

  // 整理: kept messages of the people whose 整理時間 is now.
  const { data: waiting } = await db
    .from('pico_messages')
    .select('id,line_user_id,text,created_at')
    .eq('kind', 'chat')
    .is('digested_at', null)
    .order('created_at', { ascending: true })
    .limit(3000);
  const byUser = new Map<string, any[]>();
  for (const m of waiting ?? []) byUser.set(m.line_user_id, [...(byUser.get(m.line_user_id) ?? []), m]);
  const queued = await obWaiting(db).catch(() => [] as string[]);
  const settings = await settingsOf(db, [...new Set([...byUser.keys(), ...paid.ids, ...trial, ...queued])]);
  // Who gets pushes: paid members and friends on trial, with reminders on.
  const pushTo = new Set([...paid.ids, ...trial].filter((id) => remindOn(settings.get(id)!, paid.own.has(id))));
  const due = [...byUser.keys()].filter((id) => settings.get(id)?.organize === slot.time).slice(0, MAX_USERS);
  for (let i = 0; i < due.length; i += 4) {
    await Promise.all(
      due.slice(i, i + 4).map(async (id) => {
        const rows = await organizeUser(db, aiKey, id, byUser.get(id)!, now, fetcher, brain);
        if (!rows) return;
        organised++;
        // 整理結果排進佇列：跟早上或晚上那一則一起送（整理時間剛好是早晚時間就這次一起送）。
        if (pushTo.has(id) && (rows.length || rows.dup.length))
          await obQueue(db, 'organize')(id, [{ type: 'text', text: `🗂️ 秘書幫你整理好了\n\n${[digestText(rows), evdNote(rows.dup)].filter(Boolean).join('\n\n')}`.slice(0, 4900) }]).then(() => queued.push(id), () => {});
      }),
    );
  }

  // 群組整理: the groups bound by members whose 整理時間 is now (not counted); old messages go.
  organised += await groupTick(db, aiKey, paid.ids.filter((id) => settings.get(id)?.organize === slot.time), now, fetcher).catch(() => 0);
  await groupCleanup(db).catch(() => {});

  // 專注訓練: 00:30 votes settled and today's 三個想法; 週日上午 the week's encouragement (its only push).
  // 已下架（KM_OFF）：全部不跑。
  if (!KM_OFF) {
    if (slot.time === KM_SYNTH_TIME) {
      await kmSettle(db, slot.day).catch(() => 0);
      await kmSynth(db, aiKey, slot.day, fetcher).catch(() => 0);
    }
    const dow = new Date(slot.day + 'T00:00:00Z').getUTCDay();
    if (slot.time === KM_FETCH_TIME && dow === 6) await kmFetch(db, aiKey, slot.day, fetcher).catch(() => 0);
    if (slot.time === KM_AUTOPICK_TIME && dow === 0) await kmAutoPick(db, slot.day).catch(() => 0);
    if (slot.time === KM_CHEER_TIME && kmIsSunday(slot.day)) pushed += await kmCheers(db, aiKey, slot.day, push, fetcher).catch(() => 0);
  }

  // Google 行事曆: the links not read for an hour, a few each tick (before the reminders read 行程).
  await gcalTick(db, now, fetcher).catch(() => 0);

  // 提醒: members and friends on trial — 行事曆 早上 (today) / 晚上 (tomorrow), 待辦備忘 早上, and each 定時提醒.
  // 早上、晚上的內容先放進 lead，最後和佇列一起，每人送一次。
  const lead = new Map<string, string[]>();
  const morningIds = new Set<string>();
  const nightIds = new Set<string>();
  const addLead = (id: string, text: string) => text && lead.set(id, [...(lead.get(id) ?? []), text]);
  if (pushTo.size) {
    const ids = [...pushTo];
    const at = (t: { on: boolean; time: string }) => t.on && t.time === slot.time;
    // 早上: one 早安 at the earlier of the two morning times, with both pieces that are on.
    const morningNow = ids.filter((id) => morningAt(settings.get(id)!) === slot.time);
    const calMorning = morningNow.filter((id) => settings.get(id)!.cal.morning.on);
    const calNight = ids.filter((id) => at(settings.get(id)!.cal.night));
    const todoMorning = morningNow.filter((id) => settings.get(id)!.todo.morning.on);
    const tomorrow = new Date(Date.parse(slot.day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
    const cols = 'line_user_id,kind,day,time,end_time,title,location';
    const eventsOn = (who: string[], day: string) =>
      who.length
        ? db.from('pico_events').select(cols).in('line_user_id', who).in('kind', RM1_DAY_KINDS).eq('day', day).eq('archived', false).order('time', { ascending: true })
        : { data: [] };
    const [{ data: today }, { data: next }, { data: todos }, { data: reminds }] = await Promise.all([
      eventsOn(calMorning, slot.day),
      eventsOn(calNight, tomorrow),
      todoMorning.length
        ? db.from('pico_events').select(cols).in('line_user_id', todoMorning).eq('kind', 'todo').eq('archived', false).order('id', { ascending: true }).limit(2000)
        : { data: [] },
      db.from('pico_events').select(cols).in('line_user_id', ids).eq('kind', 'remind').eq('archived', false).limit(2000),
    ]);
    const of = (rows: any[] | null, id: string) => (rows ?? []).filter((r) => r.line_user_id === id);
    const morning = [...new Set([...calMorning, ...todoMorning])];
    for (const id of morning) morningIds.add(id);
    for (const id of calNight) nightIds.add(id);
    // 收到的訊息: waiting items and answers ride along with the morning / evening reminder.
    const news = await inboxNews(db, [...new Set([...morning, ...calNight])], now).catch(() => new Map<string, string>());
    const withNews = (text: string, id: string) => [text, news.get(id) ?? ''].filter(Boolean).join('\n\n');
    // Morning: one message with both pieces.
    for (const id of morning) {
      addLead(id, withNews(morningText(calMorning.includes(id) ? of(today, id) : null, todoMorning.includes(id) ? of(todos, id) : null), id));
      news.delete(id);
    }
    for (const id of calNight) addLead(id, withNews(nightText(of(next, id)), id));
    // 定時提醒: the time the person chose themselves — sent at that time, not counted in the two.
    for (const r of (reminds ?? []).filter((r: any) => remindSlot(r.time) === slot.time)) {
      await logged('remind')(r.line_user_id, [{ type: 'text', text: `⏰ 提醒你：${r.title}` }]).catch(() => {});
      pushed++;
    }
    // 單次提醒: sent once at its slot, then done (aprico-rm1.ts).
    pushed += await rm1Tick(db, push, pushTo, slot).catch(() => 0);
  }

  // 早上／晚上這一則：lead ＋ 佇列（排隊的人只在自己的早上或晚上時間送），每人一次推播。
  const dueQueue = [...new Set(queued)].filter((id) => obDueAt(settings.get(id) ?? secSettings(null), slot.time));
  for (const id of new Set([...lead.keys(), ...dueQueue]))
    pushed += await obFlush(db, logged(morningIds.has(id) ? 'morning' : nightIds.has(id) ? 'night' : 'queue'), id, (lead.get(id) ?? []).join('\n\n'), now).catch(() => 0);
  if (slot.time === '04:00') await obCleanup(db, now).catch(() => {});
  await savePushLog(db, sentLog);
  return Response.json({ slot: slot.time, organised, pushed });
}

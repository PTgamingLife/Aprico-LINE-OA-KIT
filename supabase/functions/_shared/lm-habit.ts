// 挑戰改版（日常管理 lm_）的指令、按鈕和早晚提醒；內容規則在 lm-habit-model.ts，發起流程在 lm-challenge-oa.ts。
// 只處理新規則（lm_challenges.lm_rules = 2）；改版前開始的挑戰照舊規則跑完。
//   * 指令（只在私訊）：今天的挑戰、復盤、補打卡 N、體重／體脂／內臟脂肪 N、挑戰提醒、暫停挑戰、繼續挑戰、
//     取消挑戰（有草稿先取消草稿，沒有就問要不要結束進行中的）、刪除健康資料、刪除復盤紀錄。
//   * 按鈕：lm_ch=hb:<動作>:<挑戰>:<第幾天>:…。「自己打」的按鈕會打開鍵盤並先填好開頭（人脈復盤：…）。
//   * 早上：併進早安；晚上：併進晚上那一則（明天行程），一人一次推播，最多 3 張卡左右滑。
//   * 復盤答案和身體數值只給本人：不進群組、圖表頁、皮可大腦，也不送 AI；全部用規則組句，沒有 AI 費用。
import { obQueue } from './aprico-ob.ts';
import {
  LM_CARE, LM_CIRCLES, LM_ED, LM_FILL, LM_HB, LM_HB_DAYS, LM_HB_GOAL, LM_HB_MAX, LM_METRIC, LM_PURPOSES, LM_REST_FIRST, LM_SLOW, LM_TOO_LITTLE,
  lmAns, lmBodyWeek, lmContactsAsk, lmContactsGoal, lmDoneOpts, lmDraw, lmDrawAll, lmEasy, lmKind, lmMorningText, lmMoreCard, lmN, lmNextMinutes, lmNightCard,
  lmNightDone, lmResting, lmScale, lmStreak, lmToday, lmTooLittle, lmTotalLine, lmWeekCard,
  type LmBody, type LmHabit, type LmOpt,
} from './lm-habit-model.ts';
import { LMV_MODE, lmvOwn } from './lm-vocab-model.ts';

export type LmHbDeps = {
  now: number;
  memberUrl: string;
  /** 打卡（lm-challenge 的 checkin，會通知隊友）。 */
  checkin: (ch: string, uid: string, value: number, day: number) => Promise<any>;
  /** 每 4 輪重問安全題：由發起流程接手。 */
  regate: (uid: string, ch: string, how: string) => Promise<any[]>;
  /** 「我的挑戰」：只有舊規則的挑戰在進行時，今天的挑戰、復盤都回這張。 */
  mine: () => Promise<any[]>;
};

const lmTw = (now: number, plus = 0) => new Date(now + 8 * 3600000 + plus * 86400000).toISOString().slice(0, 10);
const lmHour = (now: number) => new Date(now + 8 * 3600000).getUTCHours();
const lmGoal = (h: { goal: string }) => String(h.goal ?? '').slice(0, 40);
const LM_UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;

export const lmSay = (text: string, quick: LmOpt[] = []) => ({
  type: 'text', text,
  ...(quick.length
    ? {
        quickReply: {
          items: quick.slice(0, 13).map((q) => ({
            type: 'action',
            action: q.data
              ? { type: 'postback', label: q.label.slice(0, 20), data: 'lm_ch=' + q.data, ...(q.fill ? { inputOption: 'openKeyboard', fillInText: q.fill } : { displayText: (q.say ?? q.label).slice(0, 300) }) }
              : { type: 'message', label: q.label.slice(0, 20), text: q.say ?? q.label },
          })),
        },
      }
    : {}),
});
const lmWord = (label: string, say = label): LmOpt => ({ label, say });

// ---------- 職場英文（lm-vocab.ts）：答完自動打卡，開始和停止只看它自己的指令 ----------
const LM_ENGLISH = () => lmSay('英文每天早上五題都答完，就會自動打卡。想停就說「停止英文」，想繼續就說「開始英文」。', [lmWord('開始英文')]);
const lmNotOwn = (h: { mode?: string | null; setup?: any }) => !lmvOwn(h);

// ---------- 讀資料 ----------
export async function lmHabits(db: any, who: string[], now: number, ended = false): Promise<LmHabit[]> {
  const { data, error } = await db.rpc('lm_habit_load', { p_users: who, p_now: new Date(now).toISOString(), p_ended: ended });
  if (error) throw Error('lm_habit_load_failed');
  return (Array.isArray(data) ? data : []) as LmHabit[];
}
/** 這些人的減重資料（只用在本人的卡片）；讀不到就當沒有。 */
async function lmBodies(db: any, who: string[], now: number): Promise<Map<string, LmBody>> {
  const out = new Map<string, LmBody>();
  if (!who.length) return out;
  const [{ data: p }, { data: l }] = await Promise.all([
    db.from('lm_health_profiles').select('lm_user_id,lm_metric,lm_band').in('lm_user_id', who),
    db.from('lm_health_logs').select('lm_user_id,lm_day,lm_metric,lm_value').in('lm_user_id', who).gte('lm_day', lmTw(now, -21)).limit(1000),
  ]);
  for (const x of p ?? [])
    out.set(x.lm_user_id, {
      metric: x.lm_metric, band: x.lm_band,
      logs: (l ?? []).filter((y: any) => y.lm_user_id === x.lm_user_id && y.lm_metric === x.lm_metric).map((y: any) => ({ day: y.lm_day, value: Number(y.lm_value) })),
    });
  return out;
}
const lmBodyOf = async (db: any, hs: LmHabit[], now: number) => (hs.some((h) => h.mode === 'weight') ? ((await lmBodies(db, [hs[0].member], now)).get(hs[0].member) ?? null) : null);
/** 隔天中午前還在答昨天那張卡：用那一天的角度看。 */
const lmAt = (h: LmHabit, day: number): LmHabit => ({ ...h, day });

// ---------- 早晚提醒（aprico-sec-tick.ts） ----------
/** 早安要加的一段。 */
export async function lmHabitMornings(db: any, who: string[], now: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!who.length) return out;
  const hs = await lmHabits(db, who, now);
  const body = await lmBodies(db, [...new Set(hs.filter((h) => h.mode === 'weight').map((h) => h.member))], now);
  for (const id of new Set(hs.map((h) => h.member))) {
    const texts = hs.filter((h) => h.member === id).map((h) => lmMorningText(h, body.get(id) ?? null)).filter(Boolean);
    if (!texts.length) continue;
    out.set(id, [...texts.slice(0, LM_HB_MAX), ...(texts.length > LM_HB_MAX ? [`另外還有 ${texts.length - LM_HB_MAX} 個挑戰，打「我的挑戰」看全部。`] : [])].join('\n\n'));
  }
  return out;
}
/** 晚上要加的卡片（一則，好幾個挑戰就左右滑）。 */
export async function lmHabitNights(db: any, who: string[], now: number): Promise<Map<string, any[]>> {
  const out = new Map<string, any[]>();
  if (!who.length) return out;
  const hs = await lmHabits(db, who, now);
  const body = await lmBodies(db, [...new Set(hs.filter((h) => h.mode === 'weight').map((h) => h.member))], now);
  for (const id of new Set(hs.map((h) => h.member))) {
    const mine = hs.filter((h) => h.member === id).map((h) => ({ h, n: lmNightCard(h, body.get(id) ?? null) })).filter((x) => x.n).slice(0, LM_HB_MAX);
    if (!mine.length) continue;
    out.set(id, mine.map((x) => lmDraw(x.n!.card)));
    for (const x of mine.filter((y) => y.n!.ask))
      await db.from('lm_challenge_members').update({ lm_asked_at: new Date(now).toISOString() }).eq('challenge_id', x.h.id).eq('member_id', id);
  }
  return out;
}

// ---------- 打卡 ----------
export const LM_HB_ERR: Record<string, string> = {
  not_active: '這個挑戰目前不在進行中。', not_player: '這個挑戰不是你在做的。', bad_value: '數字要是 0 以上。', bad_day: '這天不在挑戰期間內。',
  day_closed: '這天已經不能補了，補打卡最晚到隔天中午 12 點。', already_confirmed: '這天朋友已經確認過了，不能再改。', paused: '這個挑戰暫停中，打「繼續挑戰」就能接著做。',
};
/** 打卡記好後那一句（新規則）：有做就算，不用等確認。 */
export function lmCheckedLine(r: any, day: number, before?: LmHabit | null) {
  const total = Number(r?.total) || 0;
  if (!r?.done) return `第 ${day} 天記下了，今天沒做到也沒關係，累積的 ${total} 天都還在。`;
  const was = before ? before.total - (before.days.find((x) => x.r === before.round && x.d === day)?.ok ? 1 : 0) : null;
  const full = was !== null && was < LM_HB_GOAL && total >= LM_HB_GOAL ? `\n🎉 累積滿 ${LM_HB_GOAL} 天了，這是你一天一天做出來的。` : '';
  const ask = Number(r?.confirmers_notified) > 0 ? '朋友按確認會再幫你加分。' : '';
  return `✅ 第 ${day} 天有做，${lmTotalLine({ total } as LmHabit)}。${ask}${full}`;
}

async function lmDoCheckin(h0: LmHabit, day: number, value: number, db: any, d: LmHbDeps): Promise<any[]> {
  const r = await d.checkin(h0.id, h0.member, value, day);
  if (r?.day_no == null) return [lmSay(LM_HB_ERR[r?.error] ?? '打卡暫時記不起來，請稍後再試一次。')];
  const line = lmCheckedLine(r, day, h0);
  const h = (await lmHabits(db, [h0.member], d.now, true).catch(() => [] as LmHabit[])).find((x) => x.id === h0.id);
  if (!h) return [lmSay(line)];
  const at = lmAt(h, day);
  if (h.category === 'contacts') {
    const next = lmContactsAsk(at) ?? (day === LM_HB_DAYS ? lmWeekCard(at) : null);
    return [lmSay(line), ...(next ? [lmDraw(next)] : [])];
  }
  if (h.mode === 'weight' || h.category === 'health') {
    const a = lmAns(at, day);
    const rest = day === LM_HB_DAYS ? '難度和感覺想填再填，下一輪要不要續也按一下就好。' : value > 0 ? '難度、感覺和明天計畫按一下就好，也可以不填。' : '難度可以跳過，明天計畫按一下就好。';
    return [lmSay(a.plan ? line : `${line}\n${rest}`)];
  }
  return [lmSay(line)];
}

/** 打字打卡之後，晚上就順便接著問人脈三題。 */
export async function lmAfterCheckin(uid: string, ch: string, day: number, db: any, now: number): Promise<any[]> {
  if (lmHour(now) < 18) return [];
  const h = (await lmHabits(db, [uid], now).catch(() => [] as LmHabit[])).find((x) => x.id === ch);
  if (!h || h.category !== 'contacts') return [];
  const c = lmContactsAsk(lmAt(h, day)) ?? (day === LM_HB_DAYS ? lmWeekCard(lmAt(h, day)) : null);
  return c ? [lmDraw(c)] : [];
}

// ---------- 復盤 ----------
const LM_RV_ERR = '這張卡已經過了可以填的時間（隔天中午 12 點），打「復盤」看這一輪的紀錄。';
async function lmReview(h: LmHabit, day: number, kind: string, patch: any, db: any, d: LmHbDeps) {
  const { data, error } = await db.rpc('lm_rv_set', { p_ch: h.id, p_member: h.member, p_day: day, p_kind: kind, p_patch: patch, p_now: new Date(d.now).toISOString() });
  if (error || !data?.ok) return { a: null as any, h };
  // 剛寫進去的答案直接併進手上這份，不用再讀一次。
  const rv = [...h.rv.filter((x) => !(x.r === h.round && x.d === day && x.k === kind)), { id: data.id, r: h.round, d: day, k: kind, a: data.answers }];
  return { a: data.answers, h: { ...h, rv } };
}
const lmCloseAsk = () => ({ ask: null, ask_at: null });

/** 復盤的一題答好了：回下一題、最後一句，或什麼都不回（還沒按完）。 */
async function lmAnswered(h0: LmHabit, day: number, kind: string, patch: any, db: any, d: LmHbDeps): Promise<any[]> {
  // 接下來會問能量：記下時間，10 分鐘內只打一個數字也算。
  const energy = kind === 'night' && ('circle' in patch || 'circles' in patch) && lmAns(h0, day).energy === undefined;
  const ask = energy ? { ask: 'energy', ask_at: new Date(d.now).toISOString() } : lmCloseAsk();
  const { a, h } = await lmReview(h0, day, kind, { ...patch, ...ask }, db, d);
  if (!a) return [lmSay(LM_RV_ERR)];
  const at = lmAt(h, day);
  if (kind === 'week') {
    const both = h.category === 'assets' ? ['worth', 'saved'] : ['learn', 'level'];
    if (!both.every((f) => a[f] !== undefined)) return [];
    const less = a.level === 'hard';
    const more = a.level === 'easy';
    return [lmSay(`記好了，只有你看得到。${less ? '下一輪減一點會比較做得下去。' : more ? '下一輪可以加一點。' : ''}要續下一輪的話按一下就好。`, [
      { label: '續下一輪', data: `${LM_HB}n:${h.id}:same` }, { label: '減一點續輪', data: `${LM_HB}n:${h.id}:less` }, { label: '加一點續輪', data: `${LM_HB}n:${h.id}:more` }, { label: '先暫停', data: `${LM_HB}n:${h.id}:stop` },
    ])];
  }
  if (h.category === 'contacts') {
    const next = lmContactsAsk(at);
    if (next) return [lmDraw(next)];
    const out: any[] = [];
    if (a.value && !a.todo && 'value' in patch)
      out.push(lmSay('記好了，只有你看得到。要排進待辦嗎？', [{ label: '存成待辦', data: `${LM_HB}t:${h.id}:${day}` }, { label: '不用', data: `${LM_HB}ok` }]));
    else out.push(lmSay('記好了，只有你看得到。'));
    // 按了「存成待辦」才看得到第 7 天的總結會太晚，所以總結放前面、待辦按鈕留在最後一則。
    return day === LM_HB_DAYS ? [lmDraw(lmWeekCard(at)), ...out] : out;
  }
  const v = Number(at.days.find((x) => x.r === h.round && x.d === day)?.v ?? NaN);
  const feel5 = Number(patch.feel) === 5 ? LM_REST_FIRST : '';
  const answered = day === LM_HB_DAYS ? a.hard !== undefined && a.feel !== undefined : a.plan !== undefined && (v === 0 || a.plan === 'rest' || (a.hard !== undefined && a.feel !== undefined));
  if (!answered) return feel5 ? [lmSay(feel5)] : [];
  if (day === LM_HB_DAYS) return [lmSay([feel5, '記好了，只有你看得到。要續下一輪就按卡片上的按鈕。'].filter(Boolean).join('\n'))];
  const miss = Number.isNaN(v) ? '\n最上面那排還沒按：今天有做的話按一下，才會算進累積天數。' : '';
  const out: any[] = [lmSay([feel5, lmNightDone(at, a)].filter(Boolean).join('\n') + miss)];
  // 連三晚都很輕鬆：只問，不自動加；減重不加。
  if (h.mode !== 'weight' && lmEasy(at, a)) out.push(lmDraw(lmMoreCard(at)));
  return out;
}

async function lmSaveTodo(h: LmHabit, day: number, db: any, d: LmHbDeps) {
  const a = lmAns(h, day);
  if (!a.value) return [lmSay('這一句找不到了。')];
  if (a.todo) return [lmSay('已經在待辦裡了。')];
  const { error } = await db.from('pico_events').insert([
    { line_user_id: h.member, day: lmTw(d.now), time: '', end_time: '', location: '', amount: null, kind: 'todo', title: String(a.value).slice(0, 80) },
  ]);
  if (error) return [lmSay('待辦暫時存不進去，請稍後再按一次。')];
  await lmReview(h, day, 'night', { todo: true }, db, d);
  return [lmSay('✅ 存進待辦了，打「待辦」看得到。')];
}

/** 「自己打」的那幾種：開頭是哪一題，就記到剛剛按過「寫一句」的那個挑戰（沒按過就最新的一個）。 */
const LM_TYPED: { re: RegExp; field: string; kind: string; cat: string }[] = [
  { re: /^人脈復盤\s*[:：]\s*/, field: 'value', kind: 'night', cat: 'contacts' },
  { re: /^各圈人數\s*[:：]\s*/, field: 'circles', kind: 'night', cat: 'contacts' },
  { re: /^能量\s*[:：]?\s*(?=[+＋\-－−]?\s*\d)/, field: 'energy', kind: 'night', cat: 'contacts' },
  { re: /^明天計畫\s*[:：]\s*/, field: 'plan', kind: 'night', cat: 'health' },
  { re: /^花得值得\s*[:：]\s*/, field: 'worth', kind: 'week', cat: 'assets' },
  { re: /^可以不花\s*[:：]\s*/, field: 'saved', kind: 'week', cat: 'assets' },
  { re: /^這週學會\s*[:：]\s*/, field: 'learn', kind: 'week', cat: 'skills' },
];
const LM_BARE = /^[+＋\-－−]?\s*(?:10|\d)$/;
const lmSigned = (s: string) => {
  const m = /^([+＋\-－−]?)\s*(\d{1,2})/.exec(s.trim());
  const n = m ? Number(m[2]) * (/[-－−]/.test(m[1]) ? -1 : 1) : NaN;
  return n >= -10 && n <= 10 ? n : NaN;
};

async function lmTyped(uid: string, text: string, db: any, d: LmHbDeps): Promise<any[] | null> {
  const hit = LM_TYPED.find((x) => x.re.test(text)) ?? (LM_BARE.test(text) ? { re: /^/, field: 'energy', kind: 'night', cat: 'contacts' } : null);
  if (!hit) return null;
  const bare = !LM_TYPED.some((x) => x.re.test(text));
  const hs = (await lmHabits(db, [uid], d.now, true)).filter((h) => h.category === hit.cat);
  // 最近一次按「寫一句」（或問到能量那題）的挑戰和那一天。
  const asked = hs
    .flatMap((h) => h.rv.filter((x) => x.r === h.round && x.k === hit.kind && x.a?.ask === hit.field).map((x) => ({ h, day: x.d, at: Date.parse(x.a.ask_at ?? '') || 0 })))
    .sort((a, b) => b.at - a.at)[0];
  // 只打一個數字：剛問到能量那題的 10 分鐘內才算，免得把別的數字吃掉。
  if (bare && !(asked && d.now - asked.at < 10 * 60000)) return null;
  // 「明天計畫：」平常也可能是在記事：剛按過「自己打一句」才算。
  if (hit.field === 'plan' && !asked) return null;
  const pick = asked ?? (hs.length ? { h: hs.at(-1)!, day: Math.min(hs.at(-1)!.day, LM_HB_DAYS), at: 0 } : null);
  if (!pick) return null;
  const said = text.replace(hit.re, '').trim();
  if (hit.field === 'energy') {
    const n = lmSigned(said);
    if (Number.isNaN(n)) return [lmSay('能量填 -10 到 +10 的數字，例如「能量 +6」。')];
    return lmAnswered(pick.h, pick.day, 'night', { energy: n }, db, d);
  }
  if (hit.field === 'circles') {
    const num = (re: RegExp) => Math.min(999, Number(re.exec(said)?.[1] ?? 0));
    const c = { core: num(/核心\D{0,4}(\d+)/), ally: num(/合作\D{0,4}(\d+)/), light: num(/淺交\D{0,4}(\d+)/) };
    if (!(c.core + c.ally + c.light)) return [lmSay('把各圈的人數改成你的數字，例如「各圈人數：核心 1、可合作 2、淺交 0」。')];
    return lmAnswered(pick.h, pick.day, 'night', { circles: c }, db, d);
  }
  if (!said) return [lmSay('後面接著打一句就好。')];
  const patch = hit.field === 'plan' ? { plan: 'text', plan_text: said.slice(0, 100) } : { [hit.field]: said.slice(0, 200) };
  const out = await lmAnswered(pick.h, pick.day, hit.kind, patch, db, d);
  // 打字的一定回一句，不像按鈕自己會出現在對話裡。
  return out.length ? out : [lmSay('記好了，只有你看得到。')];
}

// ---------- 續輪、暫停、結束 ----------
const lmDate = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
async function lmRenew(h: LmHabit, how: string, patch: any, db: any, d: LmHbDeps): Promise<any[]> {
  const p: any = { ...patch };
  if (how === 'less' || how === 'more') {
    if (h.mode === 'weight') p.setup = { ...(p.setup ?? {}), minutes: lmNextMinutes(h, how) };
    else p.target = lmScale(h, how);
  }
  const { data: r, error } = await db.rpc('lm_ch_renew', { p_ch: h.id, p_member: h.member, p, p_now: new Date(d.now).toISOString() });
  if (error) return [lmSay('暫時續不了，請稍後再按一次。')];
  if (r?.error === 'need_gate') return d.regate(h.member, h.id, how);
  if (r?.error === 'need_member')
    return [lmSay(`第 1 輪大家都能做，第 2 輪起要是會員或試用中。你累積的 ${h.total} 天會一直留著，之後打「繼續挑戰」就能接上。\n會員方案在這裡：${d.memberUrl}`)];
  if (r?.error === 'no_health') return [lmSay('健康資料已經刪掉了，要再做的話打「發起挑戰」重新開始。')];
  if (r?.error === 'not_yet') return [lmSay('這一輪還沒到最後一天，第 7 天再續就好。')];
  if (r?.error) return [lmSay('這一輪已經不能續了，打「發起挑戰」開新的。')];
  if (r.already) return [lmSay(`第 ${r.round} 輪已經排好了，${lmDate(r.start_date)} 開始。`)];
  const when = r.start_date <= lmTw(d.now) ? '今天開始' : `${lmDate(r.start_date)} 開始`;
  const what =
    h.mode === 'weight' ? (p.setup?.minutes ? `活動改成每天 ${p.setup.minutes} 分鐘。` : '')
    : p.target ? `每天改成 ${lmN(p.target)}${h.unit ? ` ${h.unit}` : ''}。`
    : p.setup?.purpose ? `目的改成${p.setup.purpose}。` : '';
  return [lmSay(`✅ 第 ${r.round} 輪 ${when}${r.joined ? '，跟隊友同一組' : ''}。${what}${lmTotalLine(h)}，接著算。`, [lmWord('我的挑戰')])];
}
async function lmPause(h: LmHabit, on: boolean, db: any, d: LmHbDeps): Promise<any[]> {
  const { data: r, error } = await db.rpc('lm_ch_pause', { p_ch: h.id, p_member: h.member, p_on: on, p_now: new Date(d.now).toISOString() });
  if (error || r?.error) return [lmSay(r?.error === 'last_day' ? '今天是這一輪的最後一天，做完再停就好，累積天數會留著。' : LM_HB_ERR[r?.error] ?? '暫時處理不了，請稍後再試。')];
  if (on)
    return [
      lmSay(
        r.frozen ? `「${lmGoal(h)}」先暫停，不會再提醒你，累積的 ${h.total} 天都留著。想回來就打「繼續挑戰」，會從同一天接著算。`
          : `「${lmGoal(h)}」不再提醒你了，隊友照常進行，你想打卡還是可以打。想恢復提醒就打「繼續挑戰」。`,
        [lmWord('繼續挑戰')],
      ),
    ];
  return [lmSay(`▶️ 「${lmGoal(h)}」接著做，今天是第 ${r.day_no} 天，累積 ${h.total} 天。`, [lmWord('今天的挑戰')])];
}
async function lmEnd(uid: string, ch: string, db: any, now: number): Promise<any[]> {
  const { data: r, error } = await db.rpc('lm_ch_leave', { p_ch: ch, p_member: uid, p_now: new Date(now).toISOString() });
  if (error || r?.error) return [lmSay('這個挑戰已經結束了。')];
  for (const n of r.notify ?? []) await obQueue(db, 'lm_note')(n.to, [{ type: 'text', text: String(n.text).slice(0, 1000) }]).catch(() => false);
  const total = r.total == null ? '' : `累積的 ${r.total} 天會留著，之後打「繼續挑戰」還能接回來。`;
  return [lmSay(`好，「${lmGoal(r)}」結束了。${total}`)];
}

// ---------- 按鈕 ----------
const lmOk = [lmSay('好。')];
/** lm_ch=hb:… 的按鈕。 */
export async function lmHabitTap(p: string, uid: string, db: any, d: LmHbDeps): Promise<any[]> {
  const [op, ch, ...rest] = p.slice(LM_HB.length).split(':');
  if (op === 'num') return [];
  if (op === 'ok') return lmOk;
  if (op === 'today') return lmTodayCards(uid, db, d);
  if (op === 'delh') return lmDeleteHealth(uid, db, d.now);
  if (op === 'delr') {
    const { error } = await db.from('lm_reviews').delete().eq('lm_member_id', uid);
    return [lmSay(error ? '暫時刪不掉，請稍後再試。' : '復盤紀錄都刪掉了，打卡和累積天數不受影響。')];
  }
  if (!LM_UUID.test(ch ?? '')) return [lmSay('這個按鈕已經過期了。打「我的挑戰」看進度。')];
  if (op === 'end') return lmEnd(uid, ch, db, d.now);
  const h = (await lmHabits(db, [uid], d.now, true)).find((x) => x.id === ch);
  if (!h) return [lmSay('這個挑戰已經結束或續到下一輪了，打「我的挑戰」看進度。')];
  const day = Number(rest[0]);
  const okDay = Number.isInteger(day) && day >= 1 && day <= LM_HB_DAYS;
  if (h.mode === LMV_MODE && (lmvOwn(h) || ['v', 'n', 'm', 'q', 'ask'].includes(op))) return [LM_ENGLISH()];
  if (op === 'v') {
    const v = Number(rest[1]);
    return okDay && Number.isFinite(v) ? lmDoCheckin(h, day, v, db, d) : lmOk;
  }
  if (op === 'ask' && okDay) {
    // 「寫一句」：先記下在問哪一題，等他打字。鍵盤已經打開，不用回話。
    const { a } = await lmReview(h, day, rest[1] === 'week' ? 'week' : 'night', { ask: rest[2] in LM_FILL ? rest[2] : 'value', ask_at: new Date(d.now).toISOString() }, db, d);
    return a ? [] : [lmSay(LM_RV_ERR)];
  }
  if (op === 'q' && okDay) return lmQTap(h, day, rest[1], rest[2], db, d);
  if (op === 't' && okDay) return lmSaveTodo(h, day, db, d);
  if (op === 'later') return [lmSay('好，明天中午 12 點前打「補打卡 數字」都算今天的。')];
  if (op === 'n') return lmNextTap(h, rest[0], rest.slice(1).join(':'), db, d);
  if (op === 'm') return lmMissTap(h, rest[0], db, d);
  if (op === 'p') return lmPause(h, true, db, d);
  if (op === 'g') return h.status === 'done' ? lmRenew(h, 'same', {}, db, d) : lmPause(h, false, db, d);
  if (op === 'rm') {
    if (!['both', 'morning', 'night', 'none'].includes(rest[0])) return lmOk;
    await db.from('lm_challenge_members').update({ lm_remind: rest[0], lm_muted: false }).eq('challenge_id', h.id).eq('member_id', uid);
    return [lmSay(`好，「${lmGoal(h)}」${{ both: '早上和晚上都提醒', morning: '只在早上提醒', night: '只在晚上提醒', none: '不再提醒' }[rest[0]]}。`)];
  }
  return [lmSay('這個按鈕已經過期了。打「我的挑戰」看進度。')];
}

async function lmQTap(h: LmHabit, day: number, field: string, v: string, db: any, d: LmHbDeps): Promise<any[]> {
  if (field.startsWith('w_')) {
    const f = field.slice(2);
    if (!['worth', 'saved', 'learn', 'level'].includes(f)) return lmOk;
    return lmAnswered(h, day, 'week', { [f]: v === 'skip' ? '' : ['hard', 'ok', 'easy'].includes(v) ? v : '' }, db, d);
  }
  let val: any = null;
  if (field === 'circle') val = v === 'skip' || LM_CIRCLES[v] ? v : null;
  else if (field === 'energy') val = v === 'skip' ? null : Number(v);
  else if (field === 'value') val = '';
  else if (field === 'hard' || field === 'feel') val = [1, 2, 3, 4, 5].includes(Number(v)) ? Number(v) : undefined;
  else if (field === 'plan') val = ['same', 'less', 'swap', 'rest'].includes(v) ? v : undefined;
  else return lmOk;
  if (val === undefined || (field === 'circle' && val === null) || (field === 'energy' && val !== null && !(val >= -10 && val <= 10))) return lmOk;
  return lmAnswered(h, day, 'night', { [field]: val }, db, d);
}

async function lmNextTap(h: LmHabit, how: string, v: string, db: any, d: LmHbDeps): Promise<any[]> {
  const n = (label: string, act: string, val: string, say = label): LmOpt => ({ label, data: `${LM_HB}n:${h.id}:${act}:${val}`, say });
  if (how === 'count') {
    if (!v) return [lmSay('下一輪每天想聯絡多少人？', [1, 2, 3, 5, 8].map((x) => n(`${x} 人`, 'count', String(x))))];
    const c = Number(v);
    if (!(Number.isInteger(c) && c >= 1 && c <= 100)) return lmOk;
    return lmRenew(h, 'set', { target: c, goal: lmContactsGoal(c), setup: { count: c } }, db, d);
  }
  if (how === 'purpose') {
    if (!v) return [lmSay('下一輪的目的是什麼？', LM_PURPOSES.map((x) => n(x, 'purpose', x)))];
    return lmRenew(h, 'set', { setup: { purpose: v.slice(0, 30) } }, db, d);
  }
  if (how === 'stop') {
    await lmReview(h, LM_HB_DAYS, 'week', { next: 'stop' }, db, d);
    return [lmSay(`好，先休息。累積的 ${h.total} 天會留著，想回來就打「繼續挑戰」。`)];
  }
  // 減得比較快的時候不加量。
  if (how === 'more' && h.mode === 'weight' && lmBodyWeek((await lmBodies(db, [h.member], d.now)).get(h.member) ?? null, h).fast)
    return [...(await lmRenew(h, 'same', {}, db, d)), lmSay(LM_SLOW)];
  return ['same', 'less', 'more'].includes(how) ? lmRenew(h, how, {}, db, d) : lmOk;
}

async function lmMissTap(h: LmHabit, how: string, db: any, d: LmHbDeps): Promise<any[]> {
  // 回答過就重新數漏了幾天，不要隔天晚上又問一次。
  if (h.status === 'active' && h.day <= LM_HB_DAYS) await lmReview(h, h.day, 'night', { miss: how }, db, d);
  const set = (patch: any) => db.from('lm_challenge_members').update({ lm_asked_at: null, ...patch }).eq('challenge_id', h.id).eq('member_id', h.member);
  if (how === 'pause') return lmPause(h, true, db, d);
  if (how === 'end') return lmEndAsk(h);
  if (how === 'keep') {
    await set({});
    return [lmSay('好，照現在的量繼續，今天做到一次就好。', [lmWord('今天的挑戰')])];
  }
  if (how !== 'half' && how !== 'more') return lmOk;
  if (h.mode === 'weight') {
    const minutes = lmNextMinutes(h, 'half');
    await db.from('lm_challenges').update({ lm_setup: { ...h.setup, minutes } }).eq('id', h.id);
    await set({});
    return [lmSay(`好，活動改成每天 ${minutes} 分鐘，做一項也算有做。`)];
  }
  const target = lmScale(h, how);
  await set({ lm_target: target });
  return [lmSay(`好，明天起你的目標改成每天 ${lmN(target)}${h.unit ? ` ${h.unit}` : ''}。`)];
}
const lmEndAsk = (h: { id: string; goal: string; total?: number }) => [
  lmDraw({
    title: '結束這個挑戰？', alt: '要結束挑戰嗎？',
    blocks: [
      { text: `「${lmGoal(h)}」結束後就不再提醒。${h.total ? `累積的 ${h.total} 天會留著。` : ''}只想休息幾天的話，用暫停就好。` },
      { opts: [{ label: '結束', data: `${LM_HB}end:${h.id}` }, ...(h.total !== undefined ? [{ label: '先暫停', data: `${LM_HB}p:${h.id}` }] : []), { label: '不結束', data: `${LM_HB}ok`, main: true }] },
    ],
  }),
];

// ---------- 指令 ----------
const LM_NONE = () => lmSay('你現在沒有進行中的挑戰。打「發起挑戰」開始一個，一個人也可以做。', [lmWord('發起挑戰')]);
const lmEndedCard = (hs: LmHabit[]) => {
  const h = hs.at(-1)!;
  if (h.mode === LMV_MODE) return LM_ENGLISH();
  return lmSay(`你有做過「${lmGoal(h)}」，累積 ${h.total} 天。要接著做第 ${h.round + 1} 輪嗎？`, [{ label: '續下一輪', data: `${LM_HB}n:${h.id}:same` }, lmWord('發起挑戰')]);
};

async function lmTodayCards(uid: string, db: any, d: LmHbDeps): Promise<any[]> {
  const all = await lmHabits(db, [uid], d.now, true);
  const hs = all.filter((h) => h.status === 'active');
  if (!hs.length) return [all.length ? lmEndedCard(all) : LM_NONE()];
  const body = await lmBodyOf(db, hs, d.now);
  const cards = hs.slice(0, LM_HB_MAX).map((h) => {
    const pick = (blocks: any[]) => lmDraw({ title: '🏁 今天的挑戰', alt: '今天的挑戰', blocks });
    if (h.paused) return pick([{ text: `「${lmGoal(h)}」暫停中，累積 ${h.total} 天。` }, { opts: [{ label: '繼續挑戰', data: `${LM_HB}g:${h.id}`, main: true }] }]);
    if (h.day > LM_HB_DAYS) return lmDraw(lmWeekCard(h, body));
    if (h.mode === LMV_MODE) return pick([{ text: `${lmGoal(h)}\n第 ${h.day}/7 天，${lmTotalLine(h)}。${lmToday(h)?.ok ? '\n今天的五題答完了，已經打卡。' : '\n今天的五題都答完就自動打卡，說「開始英文」可以接著答。'}` }]);
    const t = lmToday(h);
    const text = lmMorningText({ ...h, muted: false, remind: 'both' }, body);
    const done = t ? `${text}\n\n今天記了 ${lmN(t.v)}${h.unit ? ` ${h.unit}` : ''}，連續 ${lmStreak(h)} 天。` : text;
    return pick([
      { text: done },
      ...(lmResting(h) ? [] : [{ ask: t ? '要改今天的紀錄？' : '今天做了嗎？', opts: lmDoneOpts(h) }]),
      { opts: [{ label: '目標減半', data: `${LM_HB}m:${h.id}:half` }, { label: '暫停', data: `${LM_HB}p:${h.id}` }] },
    ]);
  });
  return [...lmDrawAll(cards), ...(hs.length > LM_HB_MAX ? [lmSay(`另外還有 ${hs.length - LM_HB_MAX} 個，打「我的挑戰」看全部。`)] : [])];
}

async function lmReviewCards(uid: string, db: any, d: LmHbDeps): Promise<any[]> {
  const all = await lmHabits(db, [uid], d.now, true);
  if (!all.length) return [LM_NONE()];
  const hs = all.filter((h) => h.status === 'active');
  const use = (hs.length ? hs : all.slice(-1)).slice(0, LM_HB_MAX);
  const body = await lmBodyOf(db, use, d.now);
  const cards = use.map((h) => {
    if (h.mode === LMV_MODE || h.status !== 'active' || h.paused || h.day > LM_HB_DAYS || lmResting(h)) return lmDraw(lmWeekCard(h, body));
    const k = lmKind(h);
    const a = lmAns(h, h.day);
    if (h.day === LM_HB_DAYS) return lmDraw(k.week(h, body) ?? lmWeekCard(h, body));
    const c = k.nightly && !(a.plan && lmToday(h)) ? k.night(h, body) : null;
    return lmDraw(c ?? lmWeekCard(h, body));
  });
  return lmDrawAll(cards);
}

/** 補昨天的：今天中午 12 點前，舊規則的挑戰也能用。 */
async function lmBackfill(uid: string, value: number, active: any[], db: any, d: LmHbDeps): Promise<any[]> {
  if (lmHour(d.now) >= 12) return [lmSay(LM_HB_ERR.day_closed)];
  const y = lmTw(d.now, -1);
  const open = active.filter((c) => c.lm_mode !== LMV_MODE).map((c) => ({ ...c, day: Math.round((Date.parse(y) - Date.parse(c.start_date)) / 86400000) + 1 })).filter((c) => c.day >= 1 && c.day <= LM_HB_DAYS && !c.lm_paused_on);
  if (!open.length) return [lmSay('昨天沒有進行中的挑戰可以補。')];
  if (open.length > 1)
    return [lmSay(`${lmN(value)} 要補在哪一個挑戰的昨天？`, open.slice(0, 12).map((c) => ({ label: String(c.goal).slice(0, 20), data: `${LM_HB}b:${c.id}:${c.day}:${value}` })))];
  return lmBackfillOne(uid, open[0].id, open[0].day, value, d);
}
async function lmBackfillOne(uid: string, ch: string, day: number, value: number, d: LmHbDeps) {
  const r = await d.checkin(ch, uid, value, day);
  if (r?.day_no == null) return [lmSay(LM_HB_ERR[r?.error] ?? '打卡暫時記不起來，請稍後再試一次。')];
  return [lmSay(r.rules === 2 ? lmCheckedLine(r, day).replace('今天沒做到', '沒做到') : `✅ 昨天（第 ${day} 天）補好了：${lmN(value)}。\n36 小時內有人按確認才算數。`)];
}
/** 補打卡選挑戰的按鈕（舊規則的挑戰也會用到，所以不查新規則的資料）。 */
export async function lmBackfillTap(p: string, uid: string, d: LmHbDeps): Promise<any[] | null> {
  const m = /^hb:b:([0-9a-f-]{36}):([1-7]):(\d+(?:\.\d+)?)$/.exec(p);
  return m ? lmBackfillOne(uid, m[1], Number(m[2]), Number(m[3]), d) : null;
}

// ---------- 健康數值 ----------
const LM_BODY_SAY = /^(體重|體脂|體脂肪|體脂率|內臟脂肪)\s*[:：]?\s*(\d{1,3}(?:\.\d+)?)\s*(?:公斤|kg|%|％)?$/i;
async function lmBodyLog(uid: string, text: string, db: any, d: LmHbDeps): Promise<any[] | null> {
  const m = LM_BODY_SAY.exec(text);
  if (!m) return null;
  const { data: p } = await db.from('lm_health_profiles').select('lm_metric,lm_height_cm,lm_band').eq('lm_user_id', uid).maybeSingle();
  // 沒有在做減重瘦身的人：照平常處理，不收身體數值。
  if (!p) return null;
  const key = m[1] === '體重' ? 'weight' : m[1] === '內臟脂肪' ? 'visceral' : 'bodyfat';
  const def = LM_METRIC[p.lm_metric];
  if (key !== p.lm_metric) return [lmSay(`你選的是記${def.name}，只記這一項就好。`)];
  const v = Number(m[2]);
  if (!(v >= def.min && v <= def.max)) return [lmSay(`${def.name} ${lmN(v)} 看起來不太對，再確認一次數字好嗎？`)];
  const { error } = await db.from('lm_health_logs').upsert([{ lm_user_id: uid, lm_day: lmTw(d.now), lm_metric: key, lm_value: v }], { onConflict: 'lm_user_id,lm_metric,lm_day' });
  if (error) return [lmSay('暫時記不起來，請稍後再試一次。')];
  const h = (await lmHabits(db, [uid], d.now)).find((x) => x.mode === 'weight');
  if (key === 'weight' && v / (Number(p.lm_height_cm) / 100) ** 2 < 18.5) {
    if (h && !h.paused) await lmPause(h, true, db, d);
    return [lmSay('記好了。這個數字換算起來已經低於健康範圍，減重的提醒先停在這裡，建議找醫師或營養師聊聊。數字打錯的話再打一次就會更新，要恢復打「繼續挑戰」。')];
  }
  const body = (await lmBodies(db, [uid], d.now)).get(uid) ?? null;
  const w = h ? lmBodyWeek(body, h) : null;
  const u = def.unit && def.unit !== '%' ? ` ${def.unit}` : def.unit;
  const avg = w?.now != null ? `這一輪平均 ${lmN(w.now)}${u}（${w.n} 次）${w.before != null ? `，上一輪 ${lmN(w.before)}${u}` : ''}。` : '';
  return [lmSay(`記好了，只有你看得到。${avg}一兩天的上下很正常，看平均就好。${w?.fast ? `\n${LM_SLOW}` : ''}`)];
}
async function lmDeleteHealth(uid: string, db: any, now: number) {
  const { data: r, error } = await db.rpc('lm_health_delete', { p_user: uid, p_now: new Date(now).toISOString() });
  return [lmSay(error || !r?.ok ? '暫時刪不掉，請稍後再試。' : `健康資料都刪掉了${r.ended ? '，減重瘦身的挑戰也一起結束' : ''}。LINE 聊天室裡你自己打過的數字，要自己刪。`)];
}
const lmSure = (title: string, text: string, label: string, data: string) => [lmDraw({ title, alt: title, blocks: [{ text }, { opts: [{ label, data }, { label: '不要刪', data: `${LM_HB}ok`, main: true }] }] })];

/** 正在做減重的人提到不吃、催吐這類的話：停下減重，先關心。別人說同樣的話照平常處理。 */
async function lmCare(uid: string, text: string, db: any, d: LmHbDeps): Promise<any[] | null> {
  const ed = LM_ED.test(text);
  const little = !ed && lmTooLittle(text);
  if (!ed && !little) return null;
  const h = (await lmHabits(db, [uid], d.now)).find((x) => x.mode === 'weight' && !x.paused);
  if (!h) return null;
  if (little) return [lmSay(LM_TOO_LITTLE)];
  await db.rpc('lm_ch_pause', { p_ch: h.id, p_member: uid, p_on: true, p_now: new Date(d.now).toISOString() });
  return [lmSay(LM_CARE)];
}

/** 私訊的指令；不是就回 null。active 是進行中的挑戰（新舊規則都有，含 lm_rules）。 */
export async function lmHabitSay(text: string, uid: string, db: any, d: LmHbDeps, active: () => Promise<any[]>): Promise<any[] | null> {
  if (text === '今天的挑戰' || text === '復盤') {
    if (!(await lmHabits(db, [uid], d.now)).length && (await active()).length) return d.mine();
    return text === '復盤' ? lmReviewCards(uid, db, d) : lmTodayCards(uid, db, d);
  }
  const back = /^補打卡\s*[:：]?\s*(\d+(?:\.\d+)?)\s*\S{0,10}$/.exec(text);
  if (back) return lmBackfill(uid, Number(back[1]), await active(), db, d);
  if (text === '補打卡') return [lmSay('補打卡要加上昨天的數字，例如「補打卡 3」，今天中午 12 點前都可以補。')];
  if (text === '挑戰提醒') {
    const all = await lmHabits(db, [uid], d.now);
    const hs = all.filter(lmNotOwn).slice(0, LM_HB_MAX);
    if (!hs.length) return [all.length ? LM_ENGLISH() : LM_NONE()];
    return lmDrawAll(hs.map((h) => lmDraw({
      title: '🔔 挑戰提醒', alt: '挑戰提醒', blocks: [
        { text: `「${lmGoal(h)}」什麼時候提醒？\n時間照你在會員中心設定的早上和晚上。` },
        { opts: [['both', '都要'], ['morning', '早上'], ['night', '晚上'], ['none', '不要']].map(([k, label]) => ({ label, data: `${LM_HB}rm:${h.id}:${k}`, main: (h.muted ? 'none' : h.remind) === k })), per: 2 },
      ],
    })));
  }
  if (text === '暫停挑戰' || text === '繼續挑戰') {
    const on = text === '暫停挑戰';
    const every = await lmHabits(db, [uid], d.now, true);
    const all = every.filter((h) => (h.status === 'done' ? h.mode !== LMV_MODE : lmNotOwn(h)));
    if (!all.length && every.length) return [LM_ENGLISH()];
    const hs = all.filter((h) => h.status === 'active' && (on ? !h.paused && !h.muted : h.paused || h.muted));
    const ended = on ? [] : all.filter((h) => h.status === 'done');
    const pick = [...hs, ...ended];
    if (!pick.length) return [on ? LM_NONE() : lmSay('沒有暫停中的挑戰。', [lmWord('今天的挑戰'), lmWord('發起挑戰')])];
    if (pick.length === 1) return on ? lmPause(pick[0], true, db, d) : pick[0].status === 'done' ? lmRenew(pick[0], 'same', {}, db, d) : lmPause(pick[0], false, db, d);
    return [lmSay(on ? '要暫停哪一個？' : '要接著做哪一個？', pick.slice(0, 12).map((h) => ({ label: lmGoal(h).slice(0, 20), data: `${LM_HB}${on ? 'p' : 'g'}:${h.id}` })))];
  }
  if (text === '刪除健康資料') return lmSure('刪除健康資料？', '會刪掉你的身高、體重、體脂或內臟脂肪紀錄，進行中的減重瘦身也會一起結束。刪了就救不回來。', '確定刪除', `${LM_HB}delh`);
  if (text === '刪除復盤紀錄') return lmSure('刪除復盤紀錄？', '會刪掉你每晚復盤和每輪總結的答案，打卡和累積天數不受影響。刪了就救不回來。', '確定刪除', `${LM_HB}delr`);
  return (await lmBodyLog(uid, text, db, d)) ?? (await lmTyped(uid, text, db, d)) ?? (await lmCare(uid, text, db, d));
}

/** 沒有草稿時的「取消挑戰」：問要不要結束進行中的（新舊規則都可以）。 */
export function lmEndPick(list: any[]): any[] {
  const active = list.filter((c) => lmNotOwn({ mode: c.lm_mode, setup: c.lm_setup }));
  if (!active.length && list.length) return [LM_ENGLISH()];
  if (!active.length) return [lmSay('沒有正在發起或進行中的挑戰。')];
  if (active.length === 1) return lmEndAsk({ id: active[0].id, goal: active[0].goal });
  return [lmSay('要結束哪一個？', active.slice(0, 12).map((c) => ({ label: String(c.goal).slice(0, 20), data: `${LM_HB}ea:${c.id}` })))];
}
export const lmEndAskById = (c: any) => lmEndAsk({ id: c.id, goal: c.goal });

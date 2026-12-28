// 挑戰改版（日常管理 lm_）的內容規則：純函式，不連資料庫、不呼叫 AI，可在 Node 測試。
// 一輪 7 天、可以續輪、累積「有做的天數」到 66 天；每一類有自己的早上提醒、晚上復盤和第 7 天總結。
// 資料來自 public.lm_habit_load（只有 lm_rules = 2 的新規則挑戰）；流程和按鈕在 lm-habit.ts。
//
// 職場英文（lm_mode = english）的卡片和題目在 lm-vocab.ts，這裡只在群組一起做時早上提一句。
// 要加新的做法：在 LM_KINDS 加一個名字，寫好 morning、night、week 三個函式，
// 發起時把 lm_challenges.lm_mode 設成那個名字就會接上；沒登記的 lm_mode 會用同類別的預設做法。
import { lmCheerStep } from './lm-cheer.ts';
import { LMV_MODE, lmvOwn } from './lm-vocab-model.ts';

export const LM_HB_DAYS = 7;
export const LM_HB_GOAL = 66;
/** 一次最多幾個挑戰的提醒或卡片。 */
export const LM_HB_MAX = 3;
const LM_SKY = '#E4E8FF';
const LM_INK = '#2B2A4A';
const LM_BLUE = '#5B6CFF';
const LM_SOFT = '#7A7994';

export type LmHabit = {
  id: string; member: string; role: string; goal: string; category: string; mode: string | null; setup: any;
  process: string | null; metric: string; unit: string; base: number; target: number; direction: string; status: string;
  round: number; start: string; end: string; day: number; joined: number; paused: boolean; muted: boolean; remind: string; asked: boolean;
  players: number; total: number;
  rounds: { r: number; s: string; e: string }[] | null;
  days: { r: number; d: number; v: number; ok: boolean }[];
  rv: { id: string; r: number; d: number; k: string; a: any }[];
};
/** 減重瘦身的本人資料（只給本人看的卡片用）。 */
export type LmBody = { metric: string; band: string; logs: { day: string; value: number }[] } | null;

export type LmOpt = { label: string; data?: string; fill?: string; say?: string; main?: boolean };
export type LmBlock = { text?: string; ask?: string; opts?: LmOpt[]; per?: number; small?: boolean };
export type LmCardSpec = { title: string; alt: string; blocks: LmBlock[]; size?: 'kilo' | 'mega' | 'giga' };

export const lmN = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
};
const lmAdd = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const LM_DOW = '日一二三四五六';
const lmDow = (iso: string) => `週${LM_DOW[new Date(iso + 'T00:00:00Z').getUTCDay()]}`;
const lmAvg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const lmSign = (n: number) => `${n > 0 ? '+' : ''}${lmN(n)}`;

// ---------- 數字 ----------
const lmRow = (h: LmHabit, day: number, r = h.round) => h.days.find((x) => x.r === r && x.d === day);
export const lmAns = (h: LmHabit, day: number, kind = 'night', r = h.round): any => h.rv.find((x) => x.r === r && x.d === day && x.k === kind)?.a ?? {};
export const lmToday = (h: LmHabit) => lmRow(h, h.day);
/** 前一晚的復盤；第 1 天看上一輪的第 7 天。 */
const lmLast = (h: LmHabit, back = 1): any => (h.day - back >= 1 ? lmAns(h, h.day - back) : lmAns(h, LM_HB_DAYS + h.day - back, 'night', h.round - 1));
const lmRestDay = (h: LmHabit, day: number) => (day > 1 ? lmAns(h, day - 1).plan === 'rest' : false);
export const lmResting = (h: LmHabit) => lmRestDay(h, h.day) && !lmToday(h);

/** 今天以前連續漏了幾天（休息日不算漏；晚加入的前面不算；問過「想怎麼處理」並回答了就重新數）。 */
export function lmMissed(h: LmHabit) {
  let n = 0;
  for (let d = Math.min(h.day - 1, LM_HB_DAYS); d >= Math.max(1, h.joined); d--) {
    if (lmRestDay(h, d) && !lmRow(h, d)?.ok) continue;
    if (lmRow(h, d)?.ok || lmAns(h, d).miss) break;
    n++;
  }
  return n;
}

/** 連續有做幾天：今天還沒打卡就從昨天算；休息日跳過；上一輪剛好接著的也算進來。 */
export function lmStreak(h: LmHabit) {
  let r = h.round;
  let d = Math.min(h.day, LM_HB_DAYS);
  let n = 0;
  if (!lmRow(h, d)?.ok && h.day <= LM_HB_DAYS) d--;
  for (let i = 0; i < 700; i++) {
    if (d < 1) {
      const now = h.rounds?.find((x) => x.r === r);
      const prev = h.rounds?.find((x) => x.r === r - 1);
      if (!now || !prev || lmAdd(prev.e, 1) !== now.s) break;
      r--;
      d = LM_HB_DAYS;
    }
    if (lmRow(h, d, r)?.ok) n++;
    else if (!(d > 1 && lmAns(h, d - 1, 'night', r).plan === 'rest')) break;
    d--;
  }
  return n;
}

const lmHard = (a: any) => Number(a?.hard) >= 4 || Number(a?.feel) >= 4;
/** 連兩晚難度或辛苦程度 4 以上：隔天自動減量。 */
export const lmTired = (h: LmHabit) => lmHard(lmLast(h, 1)) && lmHard(lmLast(h, 2));
/** 連三晚兩題都在 2 以下：只問要不要加一點。ending 是今晚的答案。 */
export function lmEasy(h: LmHabit, tonight: any) {
  const low = (a: any) => Number(a?.hard) > 0 && Number(a.hard) <= 2 && Number(a?.feel) > 0 && Number(a.feel) <= 2;
  return low(tonight) && low(lmLast(h, 1)) && low(lmLast(h, 2));
}

/** 目標調整：整數保持整數，至少差 1；「最多」型的減量是放寬。 */
export function lmScale(h: Pick<LmHabit, 'base' | 'target' | 'direction'>, how: 'less' | 'half' | 'more') {
  const t = Number(h.target);
  const down = h.direction === 'down';
  const k = how === 'more' ? (down ? 0.8 : 1.2) : how === 'half' ? (down ? 1.5 : 0.5) : down ? 1.3 : 0.7;
  const whole = Number.isInteger(t);
  let v = whole ? Math.round(t * k) : Math.round(t * k * 10) / 10;
  if (whole && v === t) v += k > 1 ? 1 : -1;
  return Math.max(whole ? 1 : 0.1, v);
}

/** 今天的量：昨晚選減一點、或連兩晚都很吃力，就少一點。 */
export function lmAmount(h: LmHabit) {
  const p = lmLast(h).plan;
  return p === 'less' || lmTired(h) ? lmScale(h, 'less') : Number(h.target);
}
const lmUnit = (h: LmHabit) => (h.unit ? ` ${h.unit}` : '');
const lmAim = (h: LmHabit, n: number) => (h.direction === 'down' ? `守在 ${lmN(n)}${lmUnit(h)}以內` : `${lmN(n)}${lmUnit(h)}`);

// ---------- 共用的字 ----------
export const lmTotalLine = (h: LmHabit, total = h.total) =>
  total >= LM_HB_GOAL ? `累積 ${total} 天，已經滿 ${LM_HB_GOAL} 天` : `累積 ${total}／${LM_HB_GOAL} 天`;
const lmGoalText = (h: LmHabit) => String(h.goal ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
/** 通知列看得到的那一行：不寫減重。 */
const lmAlt = (h: LmHabit, t: string) => (h.mode === 'weight' ? t : `${lmGoalText(h)}：${t}`);
const lmHead = (h: LmHabit) => `🏁 ${lmGoalText(h)}（第 ${h.round} 輪第 ${Math.min(h.day, LM_HB_DAYS)}/${LM_HB_DAYS} 天，${lmTotalLine(h)}）`;
const lmBar = (h: LmHabit) =>
  Array.from({ length: LM_HB_DAYS }, (_, i) => {
    const x = lmRow(h, i + 1);
    return x?.ok ? '✅' : lmRestDay(h, i + 1) ? '休' : i + 1 < h.day || x ? '▫️' : '・';
  }).join('');

/** 早上那段的開頭：昨天怎麼樣（不責備）。 */
function lmYesterday(h: LmHabit, small: string) {
  if (h.day <= h.joined) return h.round > 1 ? `第 ${h.round} 輪開始，接著做就好。` : '第一天，先做到一次就好。';
  const miss = lmMissed(h);
  if (miss >= 2) return `連續 ${miss} 天沒做到也沒關係，前面的天數都還在。想把目標減半，打「今天的挑戰」就能調整。`;
  if (miss === 1) return `昨天空了一天沒關係，${small}`;
  const s = lmStreak(h);
  if (h.day < LM_HB_DAYS && !lmRow(h, h.day - 1)?.ok) return lmRestDay(h, h.day - 1) ? '休息過了，今天接著做。' : '今天重新開始，做小小一次就好。';
  if (h.day === LM_HB_DAYS) return '這一輪的最後一天，晚上一起看這週的紀錄。';
  return s >= 2 ? `已經連續 ${s} 天有做，照這個步調就好。` : '昨天有做到，今天再來一次。';
}
const lmPlanLine = (h: LmHabit) => {
  const p = lmLast(h);
  if (p.plan === 'text' && p.plan_text) return `你昨晚的計畫：${String(p.plan_text).slice(0, 60)}`;
  if (p.plan === 'less') return '照你昨晚選的，今天少一點。';
  if (lmTired(h)) return '這兩天比較吃力，今天少一點就好。';
  return '';
};
const LM_REST_TEXT = '今天是你排的休息日，好好休息，不用打卡。';

// ---------- 按鈕資料 ----------
export const LM_HB = 'hb:';
const lmD = (op: string, h: LmHabit, ...rest: (string | number)[]) => [LM_HB + op, h.id, ...rest].join(':');
const lmDayNo = (h: LmHabit) => Math.min(h.day, LM_HB_DAYS);
const lmQ = (h: LmHabit, field: string, v: string | number) => lmD('q', h, lmDayNo(h), field, v);
const lmV = (h: LmHabit, v: number) => lmD('v', h, lmDayNo(h), v);
export const LM_FILL: Record<string, string> = {
  value: '人脈復盤：', circles: '各圈人數：核心 0、可合作 0、淺交 0', plan: '明天計畫：', worth: '花得值得：', saved: '可以不花：', learn: '這週學會：',
};
const lmFill = (h: LmHabit, field: string, label: string, kind = 'night'): LmOpt => ({ label, data: lmD('ask', h, lmDayNo(h), kind, field), fill: LM_FILL[field] });

const lmScore = (h: LmHabit, field: 'hard' | 'feel', a: any): LmOpt[] => [1, 2, 3, 4, 5].map((n) => ({ label: String(n), data: lmQ(h, field, n), say: `${field === 'hard' ? '難度' : '身體感覺'} ${n}`, main: Number(a?.[field]) === n }));
const LM_PLANS: [string, string][] = [['same', '照舊'], ['less', '減一點'], ['swap', '換一個'], ['rest', '休息一天']];
export const LM_PLAN_NAME: Record<string, string> = { ...Object.fromEntries(LM_PLANS), text: '自己寫的計畫' };

/** 做到、做一半、沒做。 */
export function lmDoneOpts(h: LmHabit): LmOpt[] {
  const n = lmAmount(h);
  if (h.mode === 'weight') return [['兩項', 2], ['一項', 1], ['沒有', 0]].map(([l, v]) => ({ label: String(l), data: lmV(h, Number(v)), say: `今天做到：${l}` }));
  if (h.direction === 'down')
    return [{ label: '有守住', data: lmV(h, n), say: '今天有守住' }, { label: '沒守住', data: lmV(h, Math.round(Number(h.target) * 15) / 10), say: '今天沒守住' }];
  const half = Number.isInteger(n) ? Math.max(1, Math.floor(n / 2)) : Math.max(0.1, Math.round(n * 5) / 10);
  return [
    { label: '做到', data: lmV(h, n), say: '今天做到了' },
    ...(half < n ? [{ label: '做一半', data: lmV(h, half), say: '今天做了一半' }] : []),
    { label: '沒做', data: lmV(h, 0), say: '今天沒做' },
  ];
}

/** 續輪那一排。 */
function lmNextOpts(h: LmHabit): LmOpt[] {
  if (h.category === 'contacts')
    return [
      { label: '照舊續輪', data: lmD('n', h, 'same'), main: true },
      { label: '改人數', data: lmD('n', h, 'count') },
      { label: '改目的', data: lmD('n', h, 'purpose') },
      { label: '先暫停', data: lmD('n', h, 'stop') },
    ];
  return [
    { label: '續下一輪', data: lmD('n', h, 'same'), main: true },
    { label: '減一點續輪', data: lmD('n', h, 'less') },
    { label: '加一點續輪', data: lmD('n', h, 'more') },
    { label: '先暫停', data: lmD('n', h, 'stop') },
  ];
}
const lmNextAsk = (h: LmHabit) =>
  h.category === 'contacts'
    ? `下一輪照舊每天 ${lmN(h.target)} 人${h.setup?.purpose ? `、目的是${h.setup.purpose}` : ''}嗎？`
    : h.mode === 'weight'
      ? `下一輪的活動時間要調嗎？現在每天 ${lmMinutes(h)} 分鐘。`
      : `下一輪每天 ${lmAim(h, Number(h.target))}，要調嗎？`;

// ---------- 人脈 ----------
export const LM_CIRCLES: Record<string, string> = { core: '核心朋友圈', ally: '可合作朋友圈', light: '淺交朋友圈' };
export const LM_PURPOSES = ['維繫感情', '找合作', '認識新朋友'];
export const lmContactsGoal = (n: number) => `每天聯絡 ${lmN(n)} 個人`;
export function lmContactsDraft(count: number, purpose: string) {
  const first: Record<string, string> = {
    維繫感情: '先想一位最近沒聊到的朋友，問候一句近況',
    找合作: '先想一位可以一起做事的人，聊聊對方最近在忙什麼',
    認識新朋友: '先跟一位剛認識或想認識的人打招呼',
  };
  return {
    process: [first[purpose] ?? '先想好今天第一個要找誰', '每一位都說一句只屬於他的話', '晚上花一分鐘復盤三題'],
    restrict_rules: ['不群發同一段訊息', '不只按讚不說話', '不在對方休息時間打擾'],
    metric_name: '聯絡人數', metric_unit: '人', daily_target: count, direction: 'up',
    reason: `照你選的，每天 ${lmN(count)} 人，目的是${purpose}。少做一點也算有做。`,
  };
}

/** 人脈每晚三題，還沒答的第一題；都答完（或今天沒聯絡）回 null。 */
export function lmContactsAsk(h: LmHabit): LmCardSpec | null {
  const v = Number(lmToday(h)?.v ?? NaN);
  const a = lmAns(h, lmDayNo(h));
  const top = `第 ${lmDayNo(h)} 天 今天聯絡 ${Number.isFinite(v) ? lmN(v) : '?'} 人`;
  if (!Number.isFinite(v)) {
    const nums = [...new Set([1, 2, 3, 5, Number(h.target)])].filter((n) => Number.isInteger(n) && n > 0).sort((x, y) => x - y).slice(0, 5);
    return {
      title: '🌙 人脈復盤', alt: '人脈復盤：今天聯絡了幾人？',
      blocks: [
        { text: `${lmHead(h)}\n今天聯絡了幾人？記好再花一分鐘復盤。` },
        { opts: nums.map((n) => ({ label: `${n}`, data: lmV(h, n), say: `今天聯絡 ${n} 人` })), per: 5 },
        { opts: [{ label: '其他數字', data: LM_HB + 'num', fill: '打卡 ' }, { label: '今天沒有', data: lmV(h, 0), say: '今天沒有聯絡' }] },
      ],
    };
  }
  if (!(v > 0)) return null;
  if (!a.circle && !a.circles)
    return {
      title: '🌙 人脈復盤 1／3', alt: '人脈復盤：這些人是在哪一圈？',
      blocks: [
        { text: top, small: true },
        { ask: '這些人是在哪一圈？' },
        { opts: Object.entries(LM_CIRCLES).map(([k, label]) => ({ label, data: lmQ(h, 'circle', k), say: label })), per: 1 },
        { opts: [lmFill(h, 'circles', '不只一圈'), { label: '略過', data: lmQ(h, 'circle', 'skip'), say: '略過' }] },
      ],
    };
  if (a.energy === undefined)
    return {
      title: '🌙 人脈復盤 2／3', alt: '人脈復盤：這些電話讓你能量增加還是減少？', size: 'giga',
      blocks: [
        { ask: '這些電話讓你能量增加還是減少？' },
        { text: '負的是減少，正的是增加，也可以直接打數字。', small: true },
        { opts: Array.from({ length: 21 }, (_, i) => i - 10).map((n) => ({ label: lmSign(n), data: lmQ(h, 'energy', n), say: `能量 ${lmSign(n)}` })), per: 7 },
        { opts: [{ label: '略過', data: lmQ(h, 'energy', 'skip'), say: '略過' }] },
      ],
    };
  if (a.value === undefined)
    return {
      title: '🌙 人脈復盤 3／3', alt: '人脈復盤：我可以提供什麼價值給這些朋友？',
      blocks: [
        { ask: '我可以提供什麼價值給這些朋友？' },
        { opts: [lmFill(h, 'value', '寫一句'), { label: '略過', data: lmQ(h, 'value', 'skip'), say: '略過' }] },
      ],
    };
  return null;
}

function lmContactsWeek(h: LmHabit): string[] {
  const days = Array.from({ length: LM_HB_DAYS }, (_, i) => i + 1);
  const people = days.reduce((s, d) => s + Number(lmRow(h, d)?.v ?? 0), 0);
  const sum: Record<string, number> = { core: 0, ally: 0, light: 0 };
  const byCircle: Record<string, number[]> = { core: [], ally: [], light: [] };
  const energy: { d: number; e: number }[] = [];
  const values: string[] = [];
  let open = 0;
  for (const d of days) {
    const a = lmAns(h, d);
    if (a.circles) for (const k of Object.keys(sum)) sum[k] += Number(a.circles[k]) || 0;
    else if (sum[a.circle] !== undefined) sum[a.circle] += Number(lmRow(h, d)?.v ?? 0);
    if (typeof a.energy === 'number') {
      energy.push({ d, e: a.energy });
      if (byCircle[a.circle]) byCircle[a.circle].push(a.energy);
    }
    if (a.value) {
      values.push(String(a.value).slice(0, 60));
      if (!a.todo) open++;
    }
  }
  const out = [`這一輪聯絡了 ${lmN(people)} 人次。`];
  if (Object.values(sum).some(Boolean)) out.push(`核心 ${lmN(sum.core)}、可合作 ${lmN(sum.ally)}、淺交 ${lmN(sum.light)}。`);
  const avg = lmAvg(energy.map((x) => x.e));
  if (avg !== null) {
    const hi = energy.reduce((a, b) => (b.e > a.e ? b : a));
    const lo = energy.reduce((a, b) => (b.e < a.e ? b : a));
    const on = (d: number) => lmDow(lmAdd(h.start, d - 1));
    out.push(`平均能量 ${lmSign(Math.round(avg * 10) / 10)}${energy.length > 1 && hi.e !== lo.e ? `，最高是${on(hi.d)} ${lmSign(hi.e)}，最低是${on(lo.d)} ${lmSign(lo.e)}` : ''}。`);
    const tired = Object.entries(byCircle).filter(([, xs]) => xs.length >= 2 && lmAvg(xs)! < 0)[0];
    if (tired) out.push(`聯絡${LM_CIRCLES[tired[0]]}的日子能量比較低，下一輪可以少一點或換一圈。`);
    else if (avg < 0) out.push('這一輪比較耗能量，下一輪可以減一點人數。');
  }
  const total = sum.core + sum.ally + sum.light;
  if (total && h.setup?.purpose === '找合作' && sum.ally / total < 0.3) out.push('你的目的是找合作，這一輪可合作的比較少，下一輪可以多找一位。');
  if (total && h.setup?.purpose === '認識新朋友' && sum.light / total < 0.3) out.push('你的目的是認識新朋友，這一輪多半是熟人，下一輪可以多找一位新的。');
  if (values.length) out.push(`你想提供的價值：\n${values.slice(-7).map((v) => `・${v}`).join('\n')}${open ? `\n有 ${open} 句還沒存成待辦。` : ''}`);
  return out;
}

// ---------- 健康：減重瘦身 ----------
// 固定清單，依國民健康署的公開原則（多喝白開水、多蔬果、全穀，少油少鹽少糖，每週 150 分鐘中等強度活動）；不開菜單、不算熱量。
export const LM_DIET = ['午餐先吃半盤蔬菜', '含糖飲料換成白開水', '一餐的白飯換成全穀飯', '多吃一份水果，不喝果汁', '選清蒸或水煮，少一道油炸', '湯和醬料少一半', '晚餐吃到七八分飽，慢慢吃'];
export const LM_MOVE = ['晚餐後走', '早一站下車走', '找一段路快走', '跟著音樂動', '騎腳踏車或室內踏步'];
const LM_MIN = [10, 20, 30];
export const lmStartMinutes = (band: string) => (band === 'lose27' ? 10 : 20);
const lmMinutes = (h: LmHabit) => (LM_MIN.includes(Number(h.setup?.minutes)) ? Number(h.setup.minutes) : 10);
const lmStepMin = (m: number, by: number) => LM_MIN[Math.max(0, Math.min(2, LM_MIN.indexOf(m) + by))];
export const lmNextMinutes = (h: LmHabit, how: string) => lmStepMin(lmMinutes(h), how === 'more' ? 1 : how === 'less' || how === 'half' ? -1 : 0);
export const LM_WEIGHT_AI = {
  process: ['每天一個飲食小改變', '每天一個 10 到 30 分鐘的活動', '晚上按一下復盤卡'],
  restrict_rules: ['不斷食、不跳餐', '不吃減肥藥或代餐', '不舒服就先休息'],
  metric_name: '完成項數', metric_unit: '項', daily_target: 2, direction: 'up', reason: '',
};
/** 目標名稱不寫減重：會出現在通知和提醒裡。 */
export const LM_WEIGHT_GOAL = '每天兩個健康小改變';
/** 今天的兩個小建議。 */
export function lmWeightTasks(h: LmHabit) {
  const at = (h.round - 1) * LM_HB_DAYS + lmDayNo(h) - 1 + h.rv.filter((x) => x.a?.plan === 'swap' && (x.r < h.round || x.d < lmDayNo(h))).length;
  let m = lmMinutes(h);
  if (lmLast(h).plan === 'less' || lmTired(h) || lmMissed(h) >= 1) m = lmStepMin(m, -1);
  return { diet: LM_DIET[at % LM_DIET.length], move: `${LM_MOVE[at % LM_MOVE.length]} ${m} 分鐘` };
}
export const LM_METRIC: Record<string, { name: string; unit: string; min: number; max: number }> = {
  weight: { name: '體重', unit: '公斤', min: 25, max: 300 },
  bodyfat: { name: '體脂', unit: '%', min: 3, max: 70 },
  visceral: { name: '內臟脂肪', unit: '', min: 1, max: 60 },
};
/** 本輪平均和上一輪平均；drop 是每週平均下降（公斤）。 */
export function lmBodyWeek(body: LmBody, h: Pick<LmHabit, 'start' | 'round'>) {
  const start = h.start;
  const in7 = (s: string) => (body?.logs ?? []).filter((x) => x.day >= s && x.day <= lmAdd(s, 6)).map((x) => Number(x.value));
  const now = lmAvg(in7(start));
  // 第 1 輪沒有上一輪可以比（開始時填的那次體重不算）；量兩次以上才看降得快不快。
  const before = h.round > 1 ? lmAvg(in7(lmAdd(start, -7))) : null;
  const n = in7(start).length;
  return { now, before, n, fast: body?.metric === 'weight' && n >= 2 && now !== null && before !== null && before - now > 1 };
}
export const LM_SLOW = '這週平均降得比較快，先不要再加量，放慢一點，也請諮詢醫師或營養師。';
function lmBodyLines(h: LmHabit, body: LmBody) {
  const m = body && LM_METRIC[body.metric];
  if (!m) return [];
  const w = lmBodyWeek(body, h);
  if (w.now === null) return [`這一輪還沒有記${m.name}，沒量也沒關係。`];
  const u = m.unit && m.unit !== '%' ? ` ${m.unit}` : m.unit;
  return [`${m.name}本輪平均 ${lmN(w.now)}${u}（${w.n} 次）${w.before !== null ? `，上一輪平均 ${lmN(w.before)}${u}` : ''}。`, ...(w.fast ? [LM_SLOW] : [])];
}

// ---------- 復盤卡（減重、一般習慣共用） ----------
function lmHealthNight(h: LmHabit, body: LmBody): LmCardSpec {
  const last = lmDayNo(h) === LM_HB_DAYS;
  const a = lmAns(h, lmDayNo(h));
  const t = lmToday(h);
  const w = h.mode === 'weight' ? lmWeightTasks(h) : null;
  const today = w ? `今天：${w.diet}、${w.move}。` : `今天：${lmAim(h, lmAmount(h))}。`;
  const sleep = /睡/.test(`${h.goal}${h.metric}`);
  const blocks: LmBlock[] = [
    { text: `${lmHead(h)}\n${lmResting(h) ? LM_REST_TEXT : today}` },
    ...(last ? lmWeekBlocks(h, body) : []),
    { ask: w ? '做到幾項？' : '今天做了嗎？', opts: lmDoneOpts(h).map((o) => ({ ...o, main: !!t && o.data === lmV(h, Number(t.v)) })) },
    { ask: sleep ? '照時間躺下有多難？（1 很簡單，5 很難）' : '執行難度？（1 很簡單，5 很難）', opts: lmScore(h, 'hard', a), per: 5 },
    { ask: sleep ? '今天白天輕不輕鬆？（1 很輕鬆，5 很辛苦）' : '身體感覺？（1 很輕鬆，5 很辛苦）', opts: lmScore(h, 'feel', a), per: 5 },
  ];
  if (last) blocks.push({ ask: lmNextAsk(h), opts: lmNextOpts(h), per: 2 });
  else
    blocks.push(
      { ask: '明天計畫？', opts: LM_PLANS.map(([k, label]) => ({ label, data: lmQ(h, 'plan', k), say: `明天${label}`, main: a.plan === k })), per: 2 },
      { opts: [lmFill(h, 'plan', '自己打一句')] },
    );
  return { title: last ? `🌙 第 ${h.round} 輪復盤` : '🌙 今天的復盤', alt: lmAlt(h, '花一分鐘復盤今天'), blocks };
}

// ---------- 第 7 天 ----------
function lmStats(h: LmHabit) {
  const days = Array.from({ length: LM_HB_DAYS }, (_, i) => i + 1);
  const ok = days.filter((d) => lmRow(h, d)?.ok);
  let best = 0;
  for (let i = 0, run = 0; i < LM_HB_DAYS; i++) best = Math.max(best, (run = ok.includes(i + 1) ? run + 1 : 0));
  const sum = days.reduce((s, d) => s + Number(lmRow(h, d)?.v ?? 0), 0);
  const night = days.map((d) => lmAns(h, d));
  return { ok: ok.length, best, sum, hard: lmAvg(night.map((a) => Number(a.hard)).filter((x) => x > 0)), feel: lmAvg(night.map((a) => Number(a.feel)).filter((x) => x > 0)) };
}
/** 這一輪到目前的數字（只有本人看得到）。 */
export function lmWeekLines(h: LmHabit, body: LmBody = null): string[] {
  const s = lmStats(h);
  const out = [lmBar(h), `有做 ${s.ok}／${Math.min(h.day, LM_HB_DAYS)} 天，最長連續 ${s.best} 天。`];
  if (h.category === 'contacts') out.push(...lmContactsWeek(h));
  else if (h.mode !== 'weight' && h.direction !== 'down' && s.sum > 0 && !/體重|體脂/.test(h.metric)) out.push(`${h.metric}共 ${lmN(s.sum)}${lmUnit(h)}。`);
  if (s.hard !== null || s.feel !== null) {
    out.push(`平均難度 ${s.hard === null ? '沒填' : lmN(s.hard)}，平均辛苦程度 ${s.feel === null ? '沒填' : lmN(s.feel)}。`);
    if ((s.hard ?? 0) >= 4 || (s.feel ?? 0) >= 4) out.push('這一輪比較吃力，建議下一輪減一點。');
  }
  if (h.mode === 'weight') out.push(...lmBodyLines(h, body));
  return out;
}
const lmWeekBlocks = (h: LmHabit, body: LmBody): LmBlock[] => [{ text: lmWeekLines(h, body).join('\n') }];

/** 這一輪的數字＋續輪按鈕。next：第 7 天或已經結束才問下一輪。 */
export function lmWeekCard(h: LmHabit, body: LmBody = null): LmCardSpec {
  const next = h.mode !== LMV_MODE && (h.day >= LM_HB_DAYS || h.status === 'done');
  return {
    title: `📋 第 ${h.round} 輪${next ? '復盤' : '到目前為止'}`, alt: lmAlt(h, `第 ${h.round} 輪復盤`),
    blocks: [{ text: `${lmGoalText(h)}\n${lmTotalLine(h)}` }, ...lmWeekBlocks(h, body), ...(next ? [{ ask: lmNextAsk(h), opts: lmNextOpts(h), per: 2 } as LmBlock] : [])],
  };
}

function lmTwoQuestions(h: LmHabit): LmCardSpec {
  const a = lmAns(h, LM_HB_DAYS, 'week');
  const t = lmToday(h);
  const w = (f: string, v: string) => lmD('q', h, lmDayNo(h), 'w_' + f, v);
  const ask: LmBlock[] = h.category === 'assets'
    ? [
        { ask: '哪一筆花得最值得？', opts: [lmFill(h, 'worth', a.worth ? '重寫' : '寫一句', 'week'), { label: '略過', data: w('worth', 'skip'), say: '略過' }] },
        { ask: '哪一筆其實可以不花？', opts: [lmFill(h, 'saved', a.saved ? '重寫' : '寫一句', 'week'), { label: '略過', data: w('saved', 'skip'), say: '略過' }] },
      ]
    : [
        { ask: '這週學會了什麼？', opts: [lmFill(h, 'learn', a.learn ? '重寫' : '寫一句', 'week'), { label: '略過', data: w('learn', 'skip'), say: '略過' }] },
        { ask: '難度怎麼樣？', opts: [['hard', '太難'], ['ok', '剛好'], ['easy', '太簡單']].map(([k, label]) => ({ label, data: w('level', k), say: label, main: a.level === k })) },
      ];
  return {
    title: `🌙 第 ${h.round} 輪復盤`, alt: lmAlt(h, `第 ${h.round} 輪復盤`),
    blocks: [
      { text: lmHead(h) },
      ...(t ? [] : [{ ask: '今天做了嗎？', opts: lmDoneOpts(h) } as LmBlock]),
      ...lmWeekBlocks(h, null),
      ...ask,
      { ask: lmNextAsk(h), opts: lmNextOpts(h), per: 2 },
    ],
  };
}

// ---------- 每一類的做法 ----------
export type LmKind = {
  /** 每晚都傳（人脈、健康），或沒打卡才傳（資產、專長）。 */
  nightly: boolean;
  morning: (h: LmHabit, body: LmBody) => string[];
  night: (h: LmHabit, body: LmBody) => LmCardSpec | null;
  week: (h: LmHabit, body: LmBody) => LmCardSpec | null;
};
const lmOnce = (h: LmHabit, line: string, more: LmOpt[]): LmCardSpec => ({
  title: '🌙 今天的挑戰', alt: lmAlt(h, '今天還沒記'),
  blocks: [{ text: `${lmHead(h)}\n${line}` }, { opts: more, per: 2 }],
});
const lmSteps = (h: LmHabit) => {
  const s = lmCheerStep(h.process, h.day + (lmLast(h).plan === 'swap' ? 1 : 0));
  return s ? `先從這一步開始：${s}。` : '';
};

export const LM_KINDS: Record<string, LmKind> = {
  contacts: {
    nightly: true,
    morning: (h) => [
      lmYesterday(h, '今天傳一句近況給一個人就算有做。'),
      `👉 今天聯絡 ${lmN(lmAmount(h))} 人${h.setup?.purpose ? `，目的是${String(h.setup.purpose).slice(0, 30)}` : ''}。先想好第一個找誰。`,
    ],
    night: (h) => lmContactsAsk(h),
    week: (h, b) => lmContactsAsk(h) ?? lmWeekCard(h, b),
  },
  weight: {
    nightly: true,
    morning: (h, b) => {
      const t = lmWeightTasks(h);
      const m = b && LM_METRIC[b.metric];
      return [
        lmMissed(h) ? '昨天沒做到沒關係，今天做一項就好。' : h.day <= h.joined ? '今天開始，照自己的步調就好。' : '有做就算數，照自己的步調。',
        `👉 今天兩件事：${t.diet}；${t.move}。`,
        ...(m && [1, 3, 5].includes(h.day) ? [`方便的話量一下${m.name}，打「${m.name} 數字」記下來；沒量不用補。`] : []),
      ];
    },
    night: lmHealthNight,
    week: lmHealthNight,
  },
  habit: {
    nightly: true,
    morning: (h) => [lmYesterday(h, '今天做小小一次就算有做。'), [`👉 今天${h.direction === 'down' ? '' : '目標 '}${lmAim(h, lmAmount(h))}。`, lmSteps(h)].join('')],
    night: lmHealthNight,
    week: lmHealthNight,
  },
  assets: {
    nightly: false,
    morning: (h) => [
      h.day > h.joined && !lmRow(h, h.day - 1) && lmMissed(h) === 1 ? '昨天還沒記，中午 12 點前打「補打卡 數字」可以補上。' : lmYesterday(h, '今天記一筆就算有做。'),
      `👉 今天目標 ${lmAim(h, lmAmount(h))}，晚上再花一分鐘記就好。`,
    ],
    night: (h) => (lmToday(h) ? null : lmOnce(h, '睡前花一分鐘，把今天的記一記。', [
      { label: '記好了', data: lmV(h, lmAmount(h)), say: '今天記好了', main: true }, { label: '其他數字', data: LM_HB + 'num', fill: '打卡 ' }, { label: '明天中午前補', data: lmD('later', h), say: '明天中午前補' },
    ])),
    week: (h) => lmTwoQuestions(h),
  },
  skills: {
    nightly: false,
    morning: (h) => [lmYesterday(h, '今天做短版就好，盡量不要連漏兩天。'), `👉 今天練 ${lmAim(h, lmAmount(h))}。${lmSteps(h)}`],
    night: (h) => {
      if (lmToday(h)) return null;
      const min = /分/.test(h.unit);
      const short = min ? Math.min(10, Number(h.target)) : lmScale(h, 'half');
      return lmOnce(h, `今天還沒打卡。要不要做 ${lmN(short)}${lmUnit(h)}的短版？`, [
        { label: `做了 ${lmN(short)}${lmUnit(h)}`.slice(0, 20), data: lmV(h, short), main: true }, { label: '其他數字', data: LM_HB + 'num', fill: '打卡 ' }, { label: '明天再練', data: lmD('later', h), say: '明天再練' },
      ]);
    },
    week: (h) => lmTwoQuestions(h),
  },
};
export const lmKind = (h: Pick<LmHabit, 'mode' | 'category'>): LmKind => LM_KINDS[h.mode ?? ''] ?? LM_KINDS[h.category === 'health' ? 'habit' : h.category] ?? LM_KINDS.habit;

const lmLive = (h: LmHabit) => h.status === 'active' && !h.paused && h.day >= 1 && h.day <= LM_HB_DAYS;
/** 早安裡的一段；不用提醒就回空字串。 */
export function lmMorningText(h: LmHabit, body: LmBody = null) {
  // 自己的英文挑戰：早上有作答卡，不用再寫一段。
  if (lmvOwn(h) || !lmLive(h) || h.muted || !['both', 'morning'].includes(h.remind)) return '';
  if (h.mode === LMV_MODE) return [lmHead(h), '👉 早上的五題英文都答完，就自動幫你打卡。還沒開始的話，跟我說「開始英文」。'].join('\n');
  if (lmResting(h)) return [lmHead(h), LM_REST_TEXT].join('\n');
  const plan = lmPlanLine(h);
  return [lmHead(h), ...(plan ? [plan] : []), ...lmKind(h).morning(h, body)].filter(Boolean).join('\n');
}

/** 連漏 3 天（含今天還沒打卡）：問一次，沒回答前晚上不再提醒。 */
export const lmMissCard = (h: LmHabit): LmCardSpec => ({
  title: '🌙 這個挑戰想怎麼處理？', alt: lmAlt(h, '想怎麼繼續？'),
  blocks: [
    { text: `這幾天比較忙吧。「${lmGoalText(h)}」${h.total ? `累積的 ${h.total} 天都還在。` : '隨時可以再開始。'}` },
    { opts: [{ label: '繼續', data: lmD('m', h, 'keep'), main: true }, { label: '目標減半', data: lmD('m', h, 'half') }, { label: '先暫停', data: lmD('m', h, 'pause') }, { label: '結束', data: lmD('m', h, 'end') }], per: 2 },
  ],
});
/** 今晚要給的卡；ask 是問要不要繼續的那張（要記下來，不重複問）。 */
export function lmNightCard(h: LmHabit, body: LmBody = null): { card: LmCardSpec; ask: boolean } | null {
  if (h.mode === LMV_MODE || !lmLive(h) || h.muted || !['both', 'night'].includes(h.remind)) return null;
  const k = lmKind(h);
  if (h.day === LM_HB_DAYS) {
    const card = k.week(h, body);
    return card && { card, ask: false };
  }
  if (!lmToday(h)?.ok && !lmResting(h) && lmMissed(h) >= 2) return h.asked ? null : { card: lmMissCard(h), ask: true };
  if (lmResting(h)) return null;
  const card = k.night(h, body);
  return card && { card, ask: false };
}

/** 復盤答完那一句。 */
export function lmNightDone(h: LmHabit, a: any) {
  const tired = lmHard(a) && lmHard(lmLast(h));
  const plan =
    a.plan === 'rest' ? '明天休息一天，不用打卡。'
    : tired ? '這兩天比較吃力，明天我會少一點。'
    : a.plan === 'less' ? '明天少一點就好。'
    : a.plan === 'swap' ? '明天換一個做。'
    : a.plan === 'text' ? '明天早上我會提醒你這個計畫。'
    : '明天照舊。';
  return `記好了，只有你看得到。${plan}`;
}
export const lmMoreCard = (h: LmHabit): LmCardSpec => ({
  title: '要不要加一點？', alt: '要不要加一點？',
  blocks: [{ text: `這三天都很輕鬆。明天起要不要改成每天 ${lmAim(h, lmScale(h, 'more'))}？維持也很好。` }, { opts: [{ label: '加一點', data: lmD('m', h, 'more') }, { label: '維持', data: lmD('m', h, 'keep'), main: true }] }],
});
export const LM_REST_FIRST = '身體很辛苦的時候先休息。不舒服一直沒好，請去看醫師。';

// ---------- 健康的安全題 ----------
export const LM_SAFE: [string, string][] = [['minor', '未滿 18 歲'], ['preg', '懷孕或哺乳'], ['ill', '慢性病、服藥、剛手術'], ['ed', '飲食失調的經驗'], ['none', '都沒有']];
/** BMI 範圍：18.5 以下不開；18.5 到 24 只做維持；24 以上可以開始；27 以上同時建議和醫療團隊討論。 */
export function lmBand(height: number, weight: number): 'under' | 'keep' | 'lose' | 'lose27' {
  const b = weight / (height / 100) ** 2;
  return b < 18.5 ? 'under' : b < 24 ? 'keep' : b < 27 ? 'lose' : 'lose27';
}
/** 「165 68」「身高165 體重68」；看不懂或超出範圍回 null。 */
export function lmHeightWeight(text: string) {
  const n = (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (n.length !== 2) return null;
  let [h, w] = n;
  if (h < 3) h *= 100;
  return h >= 120 && h <= 230 && w >= LM_METRIC.weight.min && w <= LM_METRIC.weight.max ? { height: h, weight: w } : null;
}
/** 一般習慣不記的指標、不收的做法。 */
export const LM_BODY_METRIC = /體重|體脂|內臟脂肪|熱量|卡路里|大卡|腰圍|BMI/i;
export const LM_BODY_GOAL = /體重|體脂|內臟脂肪|減重|減肥|瘦身|變瘦|瘦\s*\d|熱量|卡路里|大卡|斷食|節食|不吃(?:飯|晚餐|早餐|午餐|東西|澱粉)|跳過(?:早|午|晚)餐|減肥藥|代餐/;
/** 飲食失調的跡象（只有正在做減重的人才檢查）。 */
export const LM_ED = /催吐|摳喉|(?:好幾|[兩二三四五六七])天(?:都|完全)?(?:沒|不)(?:有)?吃|暴食|暴飲暴食|(?:很|好|超|一直)怕(?:變|會|吃|復)?胖|吃完(?:就|都)?(?:很|好)?(?:有)?罪惡|不敢吃/;
export const LM_CARE =
  '聽起來你最近很辛苦，謝謝你說出來。減重的提醒和紀錄我先停下來了，現在照顧自己比較重要。\n這種情況很值得找專業的人一起處理，可以掛身心科或精神科，也可以找心理師，或先跟信任的人說。心裡很難受時，衛福部安心專線 1925 全天都有人接，免付費。\n你現在還好嗎？想說的話我在。';
/** 「一天只吃 900 大卡」。 */
export function lmTooLittle(text: string) {
  const m = /(?:一天|每天|整天|今天)?.{0,8}(?:只|才|控制在|都)?.{0,3}(?:吃|攝取)了?.{0,4}?(\d{2,4})\s*(?:大卡|卡路里|千卡|kcal|卡)/i.exec(text);
  return !!m && /一天|每天|整天/.test(text) && Number(m[1]) >= 100 && Number(m[1]) < 1200;
}
export const LM_TOO_LITTLE = '這低於國民健康署建議的每日最低量，長期這樣身體會吃不消。先回到三餐正常吃，想調整請找營養師或醫師。';

// ---------- 畫成 LINE 卡片 ----------
const LM_POST = 'lm_ch=';
const lmCell = (o: LmOpt) => ({
  type: 'box', layout: 'vertical', flex: 1, cornerRadius: '8px', paddingTop: '9px', paddingBottom: '9px', paddingStart: '2px', paddingEnd: '2px', justifyContent: 'center',
  backgroundColor: o.main ? LM_BLUE : LM_SKY,
  action: {
    type: 'postback', label: o.label.slice(0, 20), data: LM_POST + (o.data ?? LM_HB + 'num'),
    ...(o.fill ? { inputOption: 'openKeyboard', fillInText: o.fill.slice(0, 300) } : { displayText: (o.say ?? o.label).slice(0, 300) }),
  },
  contents: [{ type: 'text', text: o.label, size: 'sm', align: 'center', color: o.main ? '#FFFFFF' : LM_INK, wrap: true }],
});
export function lmDraw(c: LmCardSpec) {
  const contents: any[] = [];
  for (const b of c.blocks) {
    if (b.text) contents.push({ type: 'text', text: b.text.slice(0, 1500), wrap: true, size: b.small ? 'xs' : 'sm', color: b.small ? LM_SOFT : LM_INK, ...(contents.length ? { margin: 'md' } : {}) });
    if (b.ask) contents.push({ type: 'text', text: b.ask, wrap: true, size: 'sm', weight: 'bold', color: LM_INK, ...(contents.length ? { margin: 'lg' } : {}) });
    const per = b.per ?? 3;
    for (let i = 0; i < (b.opts?.length ?? 0); i += per)
      contents.push({ type: 'box', layout: 'horizontal', spacing: per > 5 ? 'xs' : 'sm', margin: 'sm', contents: b.opts!.slice(i, i + per).map(lmCell) });
  }
  return {
    type: 'flex', altText: c.alt.slice(0, 400),
    contents: {
      type: 'bubble', size: c.size ?? 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: LM_SKY, paddingAll: '12px', contents: [{ type: 'text', text: c.title, weight: 'bold', color: LM_INK, wrap: true }] },
      body: { type: 'box', layout: 'vertical', backgroundColor: '#FFFFFF', paddingAll: c.size === 'giga' ? '12px' : '16px', contents },
    },
  };
}
/** 好幾張卡 → 一則可以左右滑的訊息。 */
export function lmDrawAll(cards: any[]) {
  if (cards.length <= 1) return cards;
  return [{ type: 'flex', altText: cards.map((c) => c.altText).join('／').slice(0, 400), contents: { type: 'carousel', contents: cards.map((c) => c.contents) } }];
}

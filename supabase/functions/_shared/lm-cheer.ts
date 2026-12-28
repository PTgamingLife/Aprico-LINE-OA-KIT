// 7 天挑戰每日鼓勵（日常管理 lm_）：每天早上依每個人正在做的挑戰寫一段短短的鼓勵，併進早安那一則，
// 不另外推播（每人每天最多兩次推播的規則不變）。
//   * 誰：進行中挑戰的發起人和一起挑戰的人（監督者不用打卡，不送）；要不要推播由 aprico-sec-tick.ts 決定
//     （會員、試用中，而且開著早安）。
//   * 依據：挑戰目標、每日目標、做法（每天輪一條）、類別、第幾天，和本人到昨天為止的打卡。
//   * 新規則的挑戰（lm_rules = 2，2026-12-27 起新發起的）由 lm-habit.ts 依類別寫，這裡只寫改版前開始的。
//   * 體重、體脂只說記好了，不說達標或「少一點就是進步」。
//   * 全部用規則組句，不呼叫 AI：沒有費用、不扣額度，也不會寫出跟打卡紀錄不一樣的數字。
const LM_CHEER_DAYS = 7;
/** 一則早安最多寫幾個挑戰。 */
export const LM_CHEER_MAX = 3;
/** 一次查幾個挑戰：每個最多 10 人 × 7 天，一次回傳不超過 1000 列。 */
const LM_CHEER_CHUNK = 14;

export type LmCheerChallenge = {
  id: string;
  goal: string;
  category: string;
  process: string | null;
  metric_unit: string | null;
  daily_target: number | string;
  direction: string;
  start_date: string;
  metric_name?: string | null;
  lm_rules?: number;
};
export type LmCheerCheckin = { day_no: number; value: number | string };

const LM_CLOSERS: Record<string, string[]> = {
  contacts: ['一句真心的問候，對方會記得。', '關係就是這樣一次一次聊出來的。', '想到誰，就先傳給誰。'],
  health: ['照自己的步調，穩穩做就好。', '今天對身體好一點，明天會更有力氣。', '有做就算數，不用一次到位。'],
  assets: ['一點一點累積，之後會感謝現在的自己。', '每天看一眼，心裡就更有底。', '小小一步，也是往目標靠近。'],
  skills: ['每天一點點，手感就是這樣練出來的。', '今天練的，明天就用得上。', '不求完美，先做出來。'],
};

const lmPick = (list: string[], day: number) => list[(day - 1) % list.length];
const lmCheerNum = (v: number | string) => String(Math.round(Number(v) * 10) / 10);
const lmCheerDate = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const lmCheerDay = (start: string, day: string) => Math.round((Date.parse(day) - Date.parse(start)) / 86400000) + 1;

/** 今天的那一條做法：每天輪一條，去掉開頭的「每天」；太長就在逗號或 40 字的地方收。 */
export function lmCheerStep(process: string | null, day: number) {
  const steps = String(process ?? '')
    .split('\n')
    .map((s) => s.replace(/^\s*(?:[-・•*]|\d+[.、)])\s*/, '').replace(/^\s*每天(都|要)?/, '').replace(/[。；;]+$/, '').trim())
    .filter(Boolean);
  if (!steps.length) return '';
  const s = steps[(day - 1) % steps.length];
  if (s.length <= 40) return s;
  const cut = s.slice(0, 40).lastIndexOf('，');
  return cut >= 8 ? s.slice(0, cut) : `${s.slice(0, 39)}…`;
}

/**
 * 一個挑戰的鼓勵（2～3 行）。`joinedDay` 是本人從挑戰第幾天開始算（晚加入的人，前面的天數不說沒打卡）。
 * `brief`：同一則有好幾個挑戰時，少一句收尾。
 */
export function lmCheerBlock(c: LmCheerChallenge, day: number, checkins: LmCheerCheckin[], joinedDay = 1, brief = false) {
  const unit = c.metric_unit ? ` ${c.metric_unit}` : '';
  const target = Number(c.daily_target);
  const down = c.direction === 'down';
  const amount = (v: number | string) => `${lmCheerNum(v)}${unit}`;
  const met = (v: number) => (down ? v <= target : v >= target);
  const byDay = new Map(checkins.map((k) => [Number(k.day_no), Number(k.value)]));
  const hit = (d: number) => byDay.has(d) && met(byDay.get(d)!);
  let streak = 0;
  while (day - 1 - streak >= 1 && hit(day - 1 - streak)) streak++;
  const hits = [...byDay.keys()].filter((d) => d < day && hit(d)).length;
  const y = byDay.get(day - 1);

  // 體重、體脂：中性，不評論變重或變輕。
  if (/體重|體脂|內臟脂肪/.test(`${c.metric_name ?? ''}`)) {
    const goal0 = String(c.goal ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const step0 = lmCheerStep(c.process, day);
    return [
      `🏁 ${goal0}（第 ${day}/${LM_CHEER_DAYS} 天）`,
      y === undefined && day > joinedDay ? '昨天沒記到也沒關係，今天方便再記就好。' : '一兩天的上下很正常，照自己的步調就好。',
      ...(step0 ? [`👉 今天先從這一步開始：${step0}。`] : []),
    ].join('\n');
  }

  let line: string;
  if (day <= joinedDay) line = day === 1 ? '第一步最難，你已經踏出來了。' : '今天是你加入的第一天，從今天開始算就好。';
  else if (day === LM_CHEER_DAYS)
    line = hits ? `最後一天了！到昨天你已經達標 ${hits} 天，今天好好收尾。` : '最後一天了！今天做到一次，就是這週的收穫。';
  else if (streak >= 2) line = lmPick([`已經連續 ${streak} 天達標，節奏抓到了。`, `連續 ${streak} 天達標，很穩，繼續保持。`], day);
  else if (streak === 1) line = lmPick([`昨天 ${amount(y!)}，達標了，做得好！`, `昨天 ${amount(y!)}，有做到，今天再來一次。`], day);
  else if (y === undefined) line = lmPick(['昨天沒看到你的打卡，沒關係，今天重新開始。', '昨天空了一天也沒關係，今天接著做就好。'], day);
  else if (down) line = `昨天 ${amount(y)}，比目標多了一些，今天少一點就是進步。`;
  else if (y > 0) line = `昨天做到 ${amount(y)}，有做就有累積，今天再往前一點。`;
  else line = '昨天沒做到也老實記下來了，這很不容易，今天重新開始。';

  const closer = brief ? '' : lmPick(LM_CLOSERS[c.category] ?? LM_CLOSERS.skills, day);
  const step = lmCheerStep(c.process, day);
  const goal = String(c.goal ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return [
    `🏁 ${goal}（第 ${day}/${LM_CHEER_DAYS} 天）`,
    `${line}${closer}`,
    `👉 今天${down ? `守在 ${amount(target)}以內` : `目標 ${amount(target)}`}${step ? `，先從這一步開始：${step}` : ''}。`,
  ].join('\n');
}

/** `who` 裡有進行中挑戰的人 → 今天的鼓勵文字（只看本人自己的打卡）。 */
export async function lmCheers(db: any, who: string[], today: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!who.length) return out;
  const { data, error } = await db
    .from('lm_challenges')
    .select('id,goal,category,process,metric_name,metric_unit,daily_target,direction,start_date,lm_rules')
    .eq('status', 'active')
    .lte('start_date', today)
    .gte('end_date', today)
    .order('created_at', { ascending: true })
    .limit(1000);
  if (error) throw Error('lm_cheer_read_failed');
  const list = ((data ?? []) as LmCheerChallenge[]).filter((c) => c.lm_rules !== 2);
  const wanted = new Set(who);
  const mine = new Map<string, { c: LmCheerChallenge; day: number; joined: number; days: LmCheerCheckin[] }[]>();
  for (let i = 0; i < list.length; i += LM_CHEER_CHUNK) {
    const part = list.slice(i, i + LM_CHEER_CHUNK);
    const ids = part.map((c) => c.id);
    const [{ data: members, error: e1 }, { data: checkins, error: e2 }] = await Promise.all([
      db.from('lm_challenge_members').select('challenge_id,member_id,accepted_at').in('challenge_id', ids).in('role', ['owner', 'partner']).eq('status', 'accepted'),
      db.from('lm_challenge_checkins').select('challenge_id,member_id,day_no,value').in('challenge_id', ids),
    ]);
    // 讀不到打卡就不送，免得把有打卡的人說成沒打卡。
    if (e1 || e2) throw Error('lm_cheer_read_failed');
    for (const c of part) {
      const day = lmCheerDay(c.start_date, today);
      if (day < 1 || day > LM_CHEER_DAYS) continue;
      for (const m of (members ?? []).filter((x: any) => x.challenge_id === c.id && wanted.has(x.member_id))) {
        const joined = m.accepted_at ? Math.max(1, lmCheerDay(c.start_date, lmCheerDate(Date.parse(m.accepted_at)))) : 1;
        const days = (checkins ?? []).filter((k: any) => k.challenge_id === c.id && k.member_id === m.member_id);
        mine.set(m.member_id, [...(mine.get(m.member_id) ?? []), { c, day, joined, days }]);
      }
    }
  }
  for (const [id, all] of mine) {
    const shown = all.slice(0, LM_CHEER_MAX).map((x) => lmCheerBlock(x.c, x.day, x.days, x.joined, all.length > 1));
    if (all.length > LM_CHEER_MAX) shown.push(`另外還有 ${all.length - LM_CHEER_MAX} 個挑戰在進行，打「我的挑戰」看全部。`);
    out.set(id, shown.join('\n\n'));
  }
  return out;
}

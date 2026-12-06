// LadyS 專注試煉 — 狀態與規則(不需八字;經驗滿了主角自動升級,全隊等級到門檻加入新主角)
import {
  FQ_HEROES, FQ_HERO_BY_KEY, FQ_DEMONS, FQ_RUN_MIN, FQ_RUNS_PER_DAY, FQ_PENALTY_MIN, FQ_PENALTY_CAP_MIN,
  FQ_BOSS_XP, fqXpNeed, fqHeroPower,
} from "./fq-data.js";

const FQ_MIN = 60000;
export const fqDayMs = 86400000;

export function fqEmptyState() {
  return {
    fq_levels: Object.fromEntries(FQ_HEROES.map((h) => [h.fq_key, 1])),
    fq_xp: Object.fromEntries(FQ_HEROES.map((h) => [h.fq_key, 0])),
    fq_unlocked: [FQ_HEROES[0].fq_key],
    fq_days: {},       // 日期 → { fq_used: 已完成幾場, fq_penalty: 當天已加罰分鐘 }
    fq_run: null,      // 進行中的試煉
    fq_demon_kills: FQ_DEMONS.map(() => 0),
    fq_focus: {},      // 專注紀錄(fq-focus.js)
    fq_saved_at: 0,
  };
}

export function fqFromObj(s) {
  const base = fqEmptyState();
  if (!s || typeof s !== "object") return base;
  return {
    ...base, ...s,
    fq_levels: { ...base.fq_levels, ...s.fq_levels }, fq_xp: { ...base.fq_xp, ...s.fq_xp },
    fq_unlocked: Array.isArray(s.fq_unlocked) && s.fq_unlocked.length ? s.fq_unlocked : base.fq_unlocked,
  };
}

export function fqLoad(key) {
  try { return fqFromObj(JSON.parse(localStorage.getItem(key) || "null")); } catch { return fqEmptyState(); }
}
export function fqSave(key, state) {
  try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* 私密模式:僅存在記憶體 */ }
}

// ---- 日期 ----
export function fqDateStr(t) {
  const d = new Date(t), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function fqAddDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return fqDateStr(new Date(y, m - 1, d + n).getTime());
}

// 第幾個專注日:有完成試煉的日子數;今天還沒完成就算下一天
export function fqDayNo(fq, today) {
  const done = Object.keys(fq.fq_days).filter((d) => d < today && fq.fq_days[d].fq_used > 0).length;
  return done + 1;
}
export function fqDemonOf(dayNo) { return FQ_DEMONS[(dayNo - 1) % FQ_DEMONS.length]; }

export const fqTickets = (fq, today) => Math.max(0, FQ_RUNS_PER_DAY - (fq.fq_days[today]?.fq_used || 0));

// ---- 隊伍 ----
export const fqTeamLevel = (fq) => fq.fq_unlocked.reduce((a, k) => a + fq.fq_levels[k], 0);
export const fqTeam = (fq) => FQ_HEROES.filter((h) => fq.fq_unlocked.includes(h.fq_key));
export const fqNextHero = (fq) => FQ_HEROES.find((h) => !fq.fq_unlocked.includes(h.fq_key)) || null;
export const fqPowers = (fq) => Object.fromEntries(fqTeam(fq).map((h) => [h.fq_key, fqHeroPower(fq.fq_levels[h.fq_key])]));

// 加經驗給所有已加入的主角,滿了自動升級;全隊等級到門檻加入下一位
// 回傳 { fq_ups: { key: [原等級, 新等級] }, fq_joined: [key…] }
export function fqAddXp(fq, amount) {
  const ups = {}, joined = [];
  fqTeam(fq).forEach((h) => {
    const k = h.fq_key, from = fq.fq_levels[k];
    fq.fq_xp[k] += amount;
    while (fq.fq_xp[k] >= fqXpNeed(fq.fq_levels[k])) { fq.fq_xp[k] -= fqXpNeed(fq.fq_levels[k]); fq.fq_levels[k] += 1; }
    if (fq.fq_levels[k] !== from) ups[k] = [from, fq.fq_levels[k]];
  });
  for (let h = fqNextHero(fq); h && fqTeamLevel(fq) >= h.fq_unlock; h = fqNextHero(fq)) {
    fq.fq_unlocked.push(h.fq_key); joined.push(h.fq_key);
  }
  return { fq_ups: ups, fq_joined: joined };
}

export const fqXpPct = (fq, key) => Math.min(100, Math.round((fq.fq_xp[key] / fqXpNeed(fq.fq_levels[key])) * 100));

// ---- 試煉 ----
export const fqRunNeedMs = () => FQ_RUN_MIN * FQ_MIN;

export function fqRunStart(fq, today, target = "") {
  if (!fqTickets(fq, today) || fq.fq_run) return false;
  fq.fq_run = {
    fq_date: today, fq_need_ms: fqRunNeedMs(), fq_penalty_ms: 0, fq_elapsed_ms: 0,
    fq_pending_xp: 0, fq_boss: false, fq_kills: 0, fq_target: String(target).slice(0, 60),
  };
  return true;
}

export function fqRunPenalty(fq, today) {
  const run = fq.fq_run;
  if (!run || run.fq_boss) return 0;
  const day = (fq.fq_days[today] ||= { fq_used: 0, fq_penalty: 0 });
  const add = Math.min(FQ_PENALTY_MIN, FQ_PENALTY_CAP_MIN - day.fq_penalty);
  if (add <= 0) return 0;
  day.fq_penalty += add;
  run.fq_penalty_ms += add * FQ_MIN;
  return add;
}

export function fqRunLeftMs(run) { return Math.max(0, run.fq_need_ms + run.fq_penalty_ms - run.fq_elapsed_ms); }

// 擊倒心魔:經驗先存在本場,結算(或自動結算)時才入帳
export function fqRunKill(fq, xp) {
  const run = fq.fq_run;
  if (!run) return;
  run.fq_pending_xp += xp;
  run.fq_kills += 1;
}

// 結算:boss = true 為打倒頭目(加頭目經驗);否則是前一天沒跑完的自動結算
export function fqSettle(fq, boss = true) {
  const run = fq.fq_run;
  if (!run) return null;
  const xp = Math.round((run.fq_pending_xp + (boss ? FQ_BOSS_XP : 0)) * 10) / 10;
  const before = { levels: { ...fq.fq_levels }, xp: { ...fq.fq_xp }, team: fqTeam(fq).map((h) => h.fq_key) };
  const res = fqAddXp(fq, xp);
  const day = (fq.fq_days[run.fq_date] ||= { fq_used: 0, fq_penalty: 0 });
  day.fq_used += 1;
  fq.fq_run = null;
  return { fq_xp: xp, fq_kills: run.fq_kills, fq_before: before, ...res };
}

export const fqHeroName = (k) => FQ_HERO_BY_KEY[k]?.fq_name || k;

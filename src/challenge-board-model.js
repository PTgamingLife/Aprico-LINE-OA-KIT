// 7 天挑戰圖表頁（challenge.html）的資料整理，沒有畫面，測試直接用。
// 輸入是 lm-challenge ?a=board 的回應（public.lm_ch_board）。

/** 一天的達成度 0～1：往上的目標是數字/目標，往下的目標是數字不超過目標就算 1。 */
export function lmbAchieve(lmbValue, lmbTarget, lmbDirection) {
  const v = Number(lmbValue);
  const t = Number(lmbTarget);
  if (!Number.isFinite(v) || !Number.isFinite(t) || t <= 0) return 0;
  if (lmbDirection === 'down') return v <= t ? 1 : Math.max(0, t / v);
  return Math.max(0, Math.min(1, v / t));
}

/** 圖表要的數字：每人每天、全組平均、確認天數排行、Y 軸上限。 */
export function lmbModel(lmbData) {
  const ch = lmbData?.lmb_challenge ?? {};
  const days = Math.max(1, Math.min(14, Number(ch.days) || 7));
  const dayNo = Math.max(0, Math.min(days, Number(ch.day_no) || 0));
  const target = Number(ch.daily_target) || 0;
  const direction = ch.direction === 'down' ? 'down' : 'up';
  const members = Array.isArray(lmbData?.lmb_members) ? lmbData.lmb_members : [];
  const rows = members
    .filter((m) => m.role !== 'supervisor')
    .map((m) => {
      const byDay = new Map((m.days ?? []).map((d) => [Number(d.day), d]));
      const cells = [];
      for (let i = 1; i <= days; i++) {
        const d = byDay.get(i);
        const value = d && Number.isFinite(Number(d.value)) ? Number(d.value) : null;
        cells.push({
          day: i,
          value,
          confirmed: Boolean(d?.confirmed),
          achieve: value == null ? 0 : lmbAchieve(value, target, direction),
          state: value != null ? (d.confirmed ? 'confirmed' : 'pending') : i < dayNo || (i === dayNo && ch.lm_ended) ? 'missed' : i === dayNo ? 'today' : 'future',
        });
      }
      const confirmedDays = m.result?.confirmed_days ?? cells.filter((c) => c.confirmed).length;
      const score = Number(m.result?.total_score) || 0;
      // 舊規則：打了卡但朋友沒確認，不算分。
      const waitDays = cells.filter((c) => c.state === 'pending').length;
      return { label: String(m.label ?? '朋友'), role: m.role, me: Boolean(m.me), cells, confirmedDays, score, waitDays, result: m.result ?? null };
    });
  const avg = [];
  for (let i = 0; i < days; i++) {
    const vals = rows.map((r) => r.cells[i].value).filter((v) => v != null);
    avg.push(vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
  }
  const me = rows.find((r) => r.me) ?? null;
  const viewer = members.find((m) => m.me);
  const allVals = rows.flatMap((r) => r.cells.map((c) => c.value)).filter((v) => v != null);
  const yMax = lmbNiceMax(Math.max(target * 1.25, ...allVals, 1));
  const ranking = [...rows].sort((a, b) => b.confirmedDays - a.confirmedDays || (b.me ? 1 : 0) - (a.me ? 1 : 0));
  // 發起人在群組打「挑戰結束」提早停的（自然滿 7 天的不算）。
  const ended = Boolean(ch.lm_ended) && ch.status === 'done';
  const scores = ended ? [...rows].sort((a, b) => b.score - a.score || b.confirmedDays - a.confirmedDays || (b.me ? 1 : 0) - (a.me ? 1 : 0)) : [];
  return {
    goal: String(ch.goal ?? ''),
    metric: String(ch.metric_name ?? ''),
    unit: String(ch.metric_unit ?? ''),
    target,
    direction,
    days,
    dayNo,
    status: ch.status,
    // 新規則：有做就算，不用等朋友確認。
    solo: Number(ch.lm_rules) === 2,
    round: Math.max(1, Number(ch.lm_round) || 1),
    rows,
    avg,
    me,
    viewerRole: viewer?.role ?? null,
    yMax,
    ranking,
    ended,
    scores,
  };
}

/** Y 軸上限取好讀的數字：1、2、5、10 的倍數。 */
export function lmbNiceMax(lmbV) {
  const v = Math.max(1, Number(lmbV) || 1);
  const p = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

/** 兩次讀到的資料之間，哪些格子變了（用來閃一下）。key 是「名字:第幾天」。 */
export function lmbChanged(lmbPrev, lmbNext) {
  const out = new Set();
  if (!lmbPrev) return out;
  const old = new Map();
  for (const r of lmbPrev.rows) for (const c of r.cells) old.set(`${r.label}:${c.day}`, `${c.value}|${c.confirmed}`);
  for (const r of lmbNext.rows)
    for (const c of r.cells) {
      const k = `${r.label}:${c.day}`;
      if (c.value != null && old.get(k) !== `${c.value}|${c.confirmed}`) out.add(k);
    }
  return out;
}

/** 數字顯示：整數不帶小數，其他最多一位。 */
export function lmbNum(lmbV) {
  const v = Number(lmbV);
  if (!Number.isFinite(v)) return '';
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
}

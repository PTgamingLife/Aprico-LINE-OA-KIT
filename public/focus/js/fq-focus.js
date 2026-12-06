// LadyS 專注試煉 — 專注紀錄與「專注」頁
// fq.fq_focus:日期 → { m 專注分鐘, r 完成場數, i 中斷次數, f [完成, 部分, 沒有] };只保留最近 60 天
import { fqAddDays, fqDemonOf } from "./fq-store.js";

const FQ_FOCUS_KEEP_DAYS = 60;
export const FQ_FOCUS_RESULTS = ["完成", "部分", "沒有"];

function fqFocusDay(fq, date) {
  fq.fq_focus ||= {};
  return (fq.fq_focus[date] ||= { m: 0, r: 0, i: 0, f: [0, 0, 0] });
}

export function fqFocusInterrupt(fq, date) {
  fqFocusDay(fq, date).i += 1;
}

// 一場試煉結束:記錄實際專注分鐘(只算畫面開著的時間)
export function fqFocusAddRun(fq, date, elapsedMs) {
  const d = fqFocusDay(fq, date);
  d.m = Math.round((d.m + elapsedMs / 60000) * 10) / 10;
  d.r += 1;
  Object.keys(fq.fq_focus).sort().slice(0, -FQ_FOCUS_KEEP_DAYS).forEach((k) => delete fq.fq_focus[k]);
}

export function fqFocusRate(fq, date, idx) {
  if (idx >= 0 && idx < 3) fqFocusDay(fq, date).f[idx] += 1;
}

export function fqFocusStats(fq, today) {
  const log = fq.fq_focus || {};
  const days = Array.from({ length: 7 }, (_, k) => fqAddDays(today, k - 6));
  const week = days.map((d) => ({ d, m: Math.round(log[d]?.m || 0) }));
  const sum = (key) => days.reduce((a, d) => a + (log[d]?.[key] || 0), 0);
  const done = days.reduce((a, d) => (log[d]?.f || [0, 0, 0]).map((n, k) => a[k] + n), [0, 0, 0]);
  const rated = done[0] + done[1] + done[2];
  let streak = 0, day = (log[today]?.m || 0) > 0 ? today : fqAddDays(today, -1);
  while ((log[day]?.m || 0) > 0) { streak += 1; day = fqAddDays(day, -1); }
  const runs = sum("r");
  return {
    fq_today: Math.round(log[today]?.m || 0), fq_week: Math.round(sum("m")), fq_runs: runs, fq_interrupts: sum("i"),
    fq_avg_int: runs ? (sum("i") / runs).toFixed(1) : "—", fq_rate: rated ? Math.round(((done[0] + done[1] * 0.5) / rated) * 100) : null,
    fq_streak: streak, fq_days: week,
  };
}

export function fqViewFocus(st) {
  const max = Math.max(20, ...st.fq_days.map((x) => x.m));
  const bars = st.fq_days.map((x) => `<div class="fq-fbar"><i style="height:${(x.m / max) * 100}%"></i>
    <small>${x.m || ""}</small><span>${x.d.slice(5).replace("-", "/")}</span></div>`).join("");
  return `
    <div class="fq-skill-card"><div class="fq-fstats">
      <div><b>${st.fq_today}</b>今日分鐘</div><div><b>${st.fq_week}</b>近 7 天分鐘</div><div><b>${st.fq_streak}</b>連續專注天數</div></div>
      <p style="text-align:center;color:var(--fq-gray);font-size:12px;margin:6px 0 0">近 7 天 ${st.fq_runs} 場・平均每場中斷 ${st.fq_avg_int} 次${st.fq_rate !== null ? `・完成率 ${st.fq_rate}%` : ""}</p></div>
    <div class="fq-skill-card"><b style="font-size:15px">近 7 天專注分鐘</b><div class="fq-fchart">${bars}</div></div>`;
}

// 修行路線圖:每 10 天一章,節點 = 第幾天(打卡日),顯示當天專注分鐘;第 10 天是章節頭目
export function fqViewRoute(fq, dayNo) {
  const dates = Object.keys(fq.fq_days).filter((d) => fq.fq_days[d].fq_used > 0).sort();
  const ch = Math.floor((dayNo - 1) / 10), base = ch * 10;
  const nodes = Array.from({ length: 10 }, (_, k) => {
    const n = base + k + 1, d = dates[n - 1], m = d ? Math.round(fq.fq_focus?.[d]?.m || 0) : 0;
    const cls = n < dayNo ? "done" : n === dayNo ? "now" : "";
    return `<div class="fq-node ${cls} ${k === 9 ? "boss" : ""}"><i>${k === 9 ? "魔" : n}</i><small>${n <= dayNo ? (m ? `${m}分` : "—") : ""}</small></div>`;
  }).join("");
  const boss = fqDemonOf(base + 10);
  return `<div class="fq-skill-card fq-route"><b style="font-size:15px">修行路線・第 ${ch + 1} 章</b>
    <span style="float:right;font-size:12px;color:var(--fq-gray)">Day-${dayNo} / ${base + 10}</span>
    <div class="fq-nodes">${nodes}</div>
    <div style="font-size:12px;color:var(--fq-ink-2)">章末頭目:${boss.fq_boss}(${boss.fq_distract})・還有 ${base + 10 - dayNo} 天</div></div>`;
}

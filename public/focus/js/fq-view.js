// LadyS 專注試煉 — 畫面片段(HTML 字串)
import { FQ_HEROES, FQ_DEMONS, FQ_TIERS, FQ_PENALTY_CAP_MIN, fqTierOf, fqXpNeed } from "./fq-data.js";
import { fqXpPct, fqTeamLevel, fqNextHero } from "./fq-store.js";
import { FQ_DEMON_TIERS, FQ_DEMON_STEPS, fqDemonTierOf } from "./fq-demons.js";
import { fqArtSrc } from "./fq-art.js";
import { fqFmt } from "./fq-field.js";

export const fqEsc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function fqMmss(ms) {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function fqViewTimer(run, leftMs, penaltyMin) {
  if (!run) return `今日中斷 ${penaltyMin}/${FQ_PENALTY_CAP_MIN}`;
  if (run.fq_boss) return `頭目<b>決戰</b>`;
  return `剩餘<b>${fqMmss(leftMs)}</b>中斷 +${penaltyMin} 分(今日上限 ${FQ_PENALTY_CAP_MIN})`;
}

// 戰場下方的隊伍:已加入的主角顯示等級與經驗條;還沒加入的顯示解鎖條件
export function fqViewTeam(fq) {
  const team = fqTeamLevel(fq), next = fqNextHero(fq);
  const cards = FQ_HEROES.map((h) => {
    const on = fq.fq_unlocked.includes(h.fq_key);
    if (!on) {
      return `<div class="fq-hero locked"><div class="fq-hero-img"><i>?</i></div><b>${h.fq_name}</b><small>全隊 Lv${h.fq_unlock}</small></div>`;
    }
    const lv = fq.fq_levels[h.fq_key], src = fqArtSrc("hero", h.fq_key, fqTierOf(lv));
    return `<div class="fq-hero"><div class="fq-hero-img">${src ? `<img src="${src}" alt="">` : ""}</div>
      <b style="color:${h.fq_color}">${h.fq_name}</b><small>Lv${lv}・${FQ_TIERS[fqTierOf(lv)]}</small>
      <div class="fq-xp"><i style="width:${fqXpPct(fq, h.fq_key)}%;background:${h.fq_color}"></i></div></div>`;
  }).join("");
  return `<div class="fq-team-h">隊伍 <b>全隊 Lv${team}</b>${next ? `<span>再 ${Math.max(0, next.fq_unlock - team)} 級,${next.fq_name}加入</span>` : "<span>五位主角都到齊了</span>"}</div>
    <div class="fq-team">${cards}</div>`;
}

// 結算:經驗條由舊進度長到新進度;升級、新主角加入另外標示
function fqXpRows(res, fq) {
  return res.fq_before.team.map((k) => {
    const h = FQ_HEROES.find((x) => x.fq_key === k), up = res.fq_ups[k];
    const before = up ? 0 : Math.min(100, Math.round((res.fq_before.xp[k] / fqXpNeed(res.fq_before.levels[k])) * 100));
    return `<div class="fq-prog-row"><span style="color:${h.fq_color}">${h.fq_name}</span>
    <div class="fq-prog-bar"><i style="width:${before}%;background:${h.fq_color}" data-fq-bar="${fqXpPct(fq, k)}"></i></div>
    ${up ? `<em>Lv${up[0]}→${up[1]}</em>` : `<small>Lv${fq.fq_levels[k]}</small>`}</div>`;
  }).join("");
}

export function fqViewSettle(res, demon, fq, focus, chest = "") {
  const joined = res.fq_joined.map((k) => FQ_HEROES.find((h) => h.fq_key === k).fq_name);
  const ask = focus ? `<p style="margin-top:12px"><b>這 ${focus.fq_min} 分鐘的專注</b>${focus.fq_target ? `:${fqEsc(focus.fq_target)}` : ""}</p>
    <div class="fq-frate">${["完成了", "部分完成", "沒做到"].map((t, k) => `<button class="fq-btn ${k ? "fq-ghost" : "fq-plum"}" data-fq-focus="${k}" data-fq-close>${t}</button>`).join("")}</div>`
    : `<button class="fq-btn fq-plum" data-fq-close>收下經驗</button>`;
  return `${chest}<h3>擊退 ${demon.fq_boss}</h3><p>${demon.fq_trait}之心魔已退散・分心型態「${demon.fq_distract}」</p>
    <div class="fq-gains"><div>擊倒心魔<b data-fq-count="${res.fq_kills}">0</b></div><div>每位主角經驗<b data-fq-count="${Math.round(res.fq_xp)}">0</b></div></div>
    <div class="fq-prog">${fqXpRows(res, fq)}</div>
    ${joined.length ? `<div class="fq-thief fq-safe">新夥伴加入:${joined.join("、")}</div>` : ""}${ask}`;
}

// 前一天沒跑完的試煉:過午夜自動結算(無頭目經驗)
export function fqViewExpired(res, fq) {
  return `<h3>昨日試煉已結算</h3><p>昨天的試煉沒有完成,已依擊倒的心魔自動結算(無頭目經驗)。</p>
    <div class="fq-gains"><div>擊倒心魔<b data-fq-count="${res.fq_kills}">0</b></div><div>每位主角經驗<b data-fq-count="${Math.round(res.fq_xp)}">0</b></div></div>
    <div class="fq-prog">${fqXpRows(res, fq)}</div><button class="fq-btn fq-plum" data-fq-close>收下經驗</button>`;
}

export function fqViewBestiary(kills) {
  return FQ_DEMONS.map((d, i) => {
    const n = kills[i], tier = fqDemonTierOf(n), next = FQ_DEMON_STEPS[tier + 1];
    return `<div class="fq-demon-card"><div class="fq-demon-h"><b>${d.fq_trait}・${d.fq_boss}</b>
      <span>${FQ_DEMON_TIERS[tier]}・已打倒 ${fqFmt(n)}${next ? ` / ${fqFmt(next)}` : "(已達真身)"}</span></div>
      <canvas data-fq-demon="${i}" style="width:100%;aspect-ratio:330/78"></canvas>
      <div class="fq-demon-tiers">${FQ_DEMON_TIERS.map((t, k) => `<span class="${k <= tier ? "on" : ""}">${t}</span>`).join("")}</div>
      <div class="fq-demon-drop">分心型態:${d.fq_distract}</div></div>`;
  }).join("");
}

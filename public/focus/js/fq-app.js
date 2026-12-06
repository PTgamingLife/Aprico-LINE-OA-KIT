// Aprico 專注訓練 — 主控:載入狀態、試煉計時、中斷懲罰、結算、自動升級、頁籤(引導對話見 km-app.js)
import {
  fqLoad, fqSave, fqFromObj, fqDateStr, fqDayNo, fqDemonOf, fqTickets, fqTeam, fqPowers, fqAddXp,
  fqRunStart, fqRunPenalty, fqRunLeftMs, fqRunNeedMs, fqRunKill, fqSettle, fqHeroName, fqDayMs,
} from "./fq-store.js";
import { fqCreateField } from "./fq-field.js";
import { FQ_KILL_XP, FQ_DEMONS, FQ_TIERS, FQ_RUNS_PER_DAY, fqTierOf } from "./fq-data.js";
import { fqDemonTierOf, FQ_DEMON_TIERS } from "./fq-demons.js";
import { fqDrawDemonAny, fqArtSrc } from "./fq-art.js";
import { fqCountUp, fqChest, fqRevealQueue, fqRevealFlush } from "./fq-fx.js";
import { fqViewTimer, fqViewTeam, fqViewSettle, fqViewExpired, fqViewBestiary, fqEsc } from "./fq-view.js";
import { fqCloudInit, fqCloudSave } from "./fq-sync.js";
import { fqAwakeOn, fqAwakeOff, fqAwakeResume } from "./fq-awake.js";
import { kmInit, kmLoad, kmRender, kmNeedsTalk, kmBegin, kmItem, kmGate } from "./km-app.js";
import { fqFocusInterrupt, fqFocusAddRun, fqFocusRate, fqFocusStats, fqViewFocus, fqViewRoute } from "./fq-focus.js";

// ?mock=1 = 單機測試(假時間、加速、假對話);否則登入 Aprico 的 LINE 並同步雲端
const fq_mock = new URLSearchParams(location.search).has("mock");
const FQ_KEY = fq_mock ? "aprico_fq_mock_state" : "aprico_fq_state";
const FQ_OFFSET_KEY = "aprico_fq_mock_offset";
const $ = (id) => document.getElementById(id);

let fq_offset = fq_mock ? Number(localStorage.getItem(FQ_OFFSET_KEY)) || 0 : 0;
let fq_speed = 1;
const fqNow = () => Date.now() + fq_offset;
const fqToday = () => fqDateStr(fqNow());

const fq = fqLoad(FQ_KEY);
let fq_field = null;

const fqSaveAll = (cloud = true, now = false) => {
  fq.fq_saved_at = Date.now();
  fqSave(FQ_KEY, fq);
  return cloud && !fq_mock ? fqCloudSave(fq, now) : Promise.resolve();
};

function fqToast(msg) {
  const t = $("fq-toast");
  t.textContent = msg; t.classList.add("on");
  clearTimeout(fqToast.h); fqToast.h = setTimeout(() => t.classList.remove("on"), 2200);
}

function fqModal(html) {
  $("fq-modal-box").innerHTML = html;
  $("fq-modal").classList.add("on");
}
$("fq-modal").addEventListener("click", (ev) => {
  const rate = ev.target.closest("[data-fq-focus]");
  if (rate) { fqFocusRate(fq, rate.dataset.fqDate, Number(rate.dataset.fqFocus)); fqSaveAll(); }
  if (ev.target.closest("[data-fq-close]")) {
    $("fq-modal").classList.remove("on");
    fqRender();
    if (!fq.fq_run) fqRevealFlush();
  }
});

// ---- 模型 → 戰場 ----
function fqModel() {
  return {
    fq_team: fqTeam(fq).map((h) => h.fq_key),
    fq_levels: fq.fq_levels,
    fq_powers: fqPowers(fq),
    fq_demon: fqDemonOf(fqDayNo(fq, fqToday())),
    fq_demon_tiers: fq.fq_demon_kills.map(fqDemonTierOf),
  };
}

// ---- 畫面 ----
function fqRenderHeader() {
  const today = fqToday(), day = fqDayNo(fq, today), demon = fqDemonOf(day), run = fq.fq_run;
  $("fq-stage").textContent = `Day-${day} 專注訓練`;
  $("fq-sub").textContent = `本日心魔:${demon.fq_trait}・頭目 ${demon.fq_boss}`;
  const pen = fq.fq_days[today]?.fq_penalty || 0;
  const left = run ? fqRunLeftMs(run) : 0;
  $("fq-timer").innerHTML = fqViewTimer(run, left, pen);
  const total = run ? run.fq_need_ms + run.fq_penalty_ms : 1;
  $("fq-bar").style.width = `${run ? (run.fq_boss ? 100 : (1 - left / total) * 100) : 0}%`;
  $("fq-pend").innerHTML = run ? `<span>本場已擊倒 ${run.fq_kills}・經驗 +${Math.floor(run.fq_pending_xp)}</span>`
    : `<span>今天還能專注 ${fqTickets(fq, today)}/${FQ_RUNS_PER_DAY} 場</span>`;
}

function fqRenderStart() {
  const run = fq.fq_run;
  if (run) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ? "<br>iPhone 若仍會黑屏:設定 → 螢幕顯示與亮度 → 自動鎖定 → 永不" : "";
    $("fq-start").innerHTML = `${run.fq_target ? `<div class="fq-focusing">正在專注:${fqEsc(run.fq_target)}</div>` : ""}
      <span class="fq-hint" style="font-size:10.5px;padding:3px 10px;opacity:.85;line-height:1.5">螢幕保持常亮,切換 App 或鎖螢幕會讓注意力被帶走${ios}</span>`;
    return;
  }
  if (!fqTickets(fq, fqToday())) {
    $("fq-start").innerHTML = `<span class="fq-hint">今天的 ${FQ_RUNS_PER_DAY} 場專注都完成了,明天見!</span>`;
    return;
  }
  if (kmNeedsTalk()) {
    $("fq-start").innerHTML = `<div class="fq-target"><b>今天的 ${Math.round(fqRunNeedMs() / 60000)} 分鐘</b>
      <span class="fq-hint">先和皮可聊幾題(算在時間裡),再專心打倒心魔</span>
      <button class="fq-btn" id="fq-go">開始專注</button></div>`;
    $("fq-go").addEventListener("click", () => fqStart(""));
    return;
  }
  $("fq-start").innerHTML = `<div class="fq-target"><b>這 ${Math.round(fqRunNeedMs() / 60000)} 分鐘要專注做什麼?</b>
    <input id="fq-target-in" maxlength="60" placeholder="例如:寫完企劃第一段" value="${fqEsc(fq_target)}">
    <button class="fq-btn" id="fq-go">開始專注</button></div>`;
  $("fq-target-in").addEventListener("input", (ev) => { fq_target = ev.target.value; });
  $("fq-go").addEventListener("click", () => fqStart(fq_target.trim()));
}

function fqRender() {
  fq_field.fq_setModel(fqModel());
  fqRenderHeader();
  fqRenderStart();
  $("fq-team").innerHTML = fqViewTeam(fq);
  $("fq-bestiary").innerHTML = fqViewBestiary(fq.fq_demon_kills);
  $("fq-focus").innerHTML = fqViewRoute(fq, fqDayNo(fq, fqToday())) + fqViewFocus(fqFocusStats(fq, fqToday()));
  fqDrawBestiary();
  kmRender();
  if (fq_mock) fqRenderMock();
}

// 心魔被打倒次數;跨過門檻就變形
function fqCountKill(idx) {
  const before = fqDemonTierOf(fq.fq_demon_kills[idx]);
  fq.fq_demon_kills[idx] += 1;
  const after = fqDemonTierOf(fq.fq_demon_kills[idx]);
  if (after === before) return;
  fq_field.fq_setModel(fqModel());
  const d = FQ_DEMONS[idx];
  fqRevealQueue({ fq_img: fqArtSrc("demon", idx, after), fq_title: `心魔進化:${d.fq_trait}・${FQ_DEMON_TIERS[after]}`,
    fq_sub: `已被擊倒 ${fq.fq_demon_kills[idx]} 次・分心型態「${d.fq_distract}」變得更難纏了` });
}

// 升級 / 新主角加入的演出
function fqQueueGrowth(res) {
  Object.entries(res.fq_ups).forEach(([k, [from, to]]) => {
    const t = fqTierOf(to);
    if (t > fqTierOf(from)) fqRevealQueue({ fq_img: fqArtSrc("hero", k, t), fq_title: `${fqHeroName(k)}・${FQ_TIERS[t]}`, fq_sub: `升到 Lv${to},換上新的形象` });
  });
  res.fq_joined.forEach((k) => {
    fq_field.fq_heroJoined(k);
    fqRevealQueue({ fq_img: fqArtSrc("hero", k, 0), fq_title: `新夥伴加入:${fqHeroName(k)}`, fq_sub: "從現在起一起走這條路" });
  });
}

// 圖鑑:每種心魔畫 5 階;還沒解鎖的階只畫剪影
function fqDrawBestiary() {
  document.querySelectorAll("[data-fq-demon]").forEach((cv) => {
    const idx = Number(cv.dataset.fqDemon), cur = fqDemonTierOf(fq.fq_demon_kills[idx]);
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = 330, h = 78;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    for (let k = 0; k < 5; k++) {
      if (k <= cur) { fqDrawDemonAny(ctx, idx, k, 33 + k * 66, 66, 0.85, 0); continue; }
      const tmp = document.createElement("canvas");
      tmp.width = 66 * dpr; tmp.height = h * dpr;
      const tc = tmp.getContext("2d");
      tc.scale(dpr, dpr);
      fqDrawDemonAny(tc, idx, k, 33, 66, 0.85, 0);
      tc.globalCompositeOperation = "source-in";
      tc.fillStyle = "rgba(30,30,30,.16)"; tc.fillRect(0, 0, 66, h);
      ctx.drawImage(tmp, k * 66, 0, 66, h);
    }
  });
}
window.addEventListener("fq-art-loaded", () => fqDrawBestiary());

let fq_target = "";

// ---- 試煉 ----
function fqStart(target = "") {
  const talk = kmNeedsTalk();
  if (!fqRunStart(fq, fqToday(), target || kmItem())) return;
  fqAwakeOn(); // 試煉中保持螢幕常亮(在點擊當下啟動)
  fq_field.fq_setRunning(true);
  fqSaveAll(); fqRender();
  if (talk) kmBegin();
}

function fqInterrupt() {
  if (!fq.fq_run || fq.fq_run.fq_boss) return;
  const add = fqRunPenalty(fq, fqToday());
  fqFocusInterrupt(fq, fqToday());
  fqToast(add ? `注意力被帶走了,時間 +${add} 分鐘` : "注意力被帶走了(今日加時已達上限)");
  fqSaveAll(); fqRenderHeader();
}

const fq_hooks = {
  fq_onKill(idx) {
    fqRunKill(fq, FQ_KILL_XP);
    fqCountKill(idx);
  },
  fq_onBossDead(idx) {
    fqCountKill(idx);
    const demon = fqDemonOf(fqDayNo(fq, fqToday()));
    const run = fq.fq_run;
    fqFocusAddRun(fq, run.fq_date, run.fq_elapsed_ms);
    const focus = { fq_min: Math.round(run.fq_elapsed_ms / 60000), fq_target: run.fq_target, fq_date: run.fq_date };
    const res = fqSettle(fq, true);
    fq_field.fq_setRunning(false);
    fqAwakeOff();
    fqQueueGrowth(res);
    fqSaveAll(true, true);
    fqModal(fqViewSettle(res, demon, fq, focus, fqChest()).replaceAll("data-fq-focus=", `data-fq-date="${focus.fq_date}" data-fq-focus=`));
    fqCountUp($("fq-modal-box"));
    fqRender();
  },
};

// ---- 主迴圈 ----
let fq_last = performance.now(), fq_ui_t = 0, fq_save_t = 0;
function fqLoop(t) {
  const real = Math.min(0.1, (t - fq_last) / 1000);
  fq_last = t;
  if (!document.hidden) {
    const dt = real * fq_speed;
    const run = fq.fq_run;
    if (run && !run.fq_boss) {
      run.fq_elapsed_ms += dt * 1000;
      if (fqRunLeftMs(run) <= 0) { run.fq_boss = true; fq_field.fq_startBoss(); }
    }
    fq_field.fq_step(dt);
    fq_field.fq_draw();
    fq_ui_t += real; fq_save_t += real;
    if (fq_ui_t > 0.5) { fq_ui_t = 0; fqRenderHeader(); }
    if (fq_save_t > 5) { fq_save_t = 0; fqSaveAll(false); }
  }
  requestAnimationFrame(fqLoop);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) { fqSaveAll(true, true); return; }
  fq_last = performance.now();
  if (fq.fq_run) { fqInterrupt(); fqAwakeResume(); }
});

function fqTab(name) {
  document.querySelectorAll("[data-fq-tab]").forEach((x) => x.classList.toggle("on", x.dataset.fqTab === name));
  document.querySelectorAll("[data-fq-panel]").forEach((p) => p.classList.toggle("on", p.dataset.fqPanel === name));
  if (name === "field") fq_field?.fq_resize?.();
}
$("fq-tabs").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-fq-tab]");
  if (b) fqTab(b.dataset.fqTab);
});
kmInit({
  // 本週主題的「開始專注」:到戰場;還沒開始就開始(有對話先對話)
  onStart() { fqTab("field"); if (!fq.fq_run && fqTickets(fq, fqToday())) fqStart(kmNeedsTalk() ? "" : fq_target.trim()); else if (fq.fq_run) kmBegin(); },
  onChange() { if (fq.fq_run && !fq.fq_run.fq_target && kmItem()) fq.fq_run.fq_target = kmItem(); fqRenderStart(); },
  toast: (m) => fqToast(m),
}, fq_mock);

// ---- ?mock=1 測試面板 ----
function fqRenderMock() {
  const bar = $("fq-mockbar");
  bar.hidden = false;
  bar.innerHTML = `測試模式(${fqToday()}・速度 ×${fq_speed})
    <div><button data-fq-mock="speed">速度 ×1/×60</button><button data-fq-mock="interrupt">模擬中斷</button>
    <button data-fq-mock="xp">經驗 +50</button><button data-fq-mock="kills">心魔 +3000 擊倒</button>
    <button data-fq-mock="d1">時間 +1 天</button><button data-fq-mock="reset">重置</button></div>`;
}
$("fq-mockbar").addEventListener("click", (ev) => {
  const a = ev.target.closest("[data-fq-mock]")?.dataset.fqMock;
  if (!a) return;
  if (a === "speed") fq_speed = fq_speed === 1 ? 60 : 1;
  else if (a === "interrupt") fqInterrupt();
  else if (a === "xp") { fqQueueGrowth(fqAddXp(fq, 50)); fqRevealFlush(); }
  else if (a === "kills") fq.fq_demon_kills = fq.fq_demon_kills.map((n) => n + 3000);
  else if (a === "d1") { fq_offset += fqDayMs; localStorage.setItem(FQ_OFFSET_KEY, String(fq_offset)); }
  else if (a === "reset") { [FQ_KEY, FQ_OFFSET_KEY].forEach((k) => localStorage.removeItem(k)); location.reload(); return; }
  fqSaveAll(); fqRender();
});

// ---- 啟動 ----
function fqBoot() {
  fq_field = fqCreateField($("fq-canvas"), fq_hooks);
  fqRender();
  if (fq.fq_run && fq.fq_run.fq_date < fqToday()) {
    // 前一天沒跑完:自動結算已擊倒心魔的經驗,今天重新開始
    fqFocusAddRun(fq, fq.fq_run.fq_date, fq.fq_run.fq_elapsed_ms);
    const res = fqSettle(fq, false);
    fqQueueGrowth(res);
    fqModal(fqViewExpired(res, fq));
    fqCountUp($("fq-modal-box"));
    fqRender();
  } else if (fq.fq_run) {
    fq_field.fq_setRunning(true);
    if (fq.fq_run.fq_boss) fq_field.fq_startBoss();
    fqInterrupt(); // 重新開啟 = 中斷
    fqAwakeOn();
    document.addEventListener("pointerdown", () => { if (fq.fq_run) fqAwakeOn(); }, { once: true });
  }
  fqSaveAll();
  requestAnimationFrame(fqLoop);
}

async function fqStartApp() {
  if (!fq_mock) {
    const r = await fqCloudInit(fq);
    if (r.fq_wait) return; // 正在跳轉 LINE 登入
    if (r.fq_error === "NOT_MEMBER") { kmGate(); return; } // 會員限定
    if (r.fq_error) fqToast("雲端同步失敗,進度先存在這支手機");
    if (r.fq_state) Object.assign(fq, fqFromObj(r.fq_state));
  }
  fqBoot();
  await kmLoad();
  fqRenderStart();
  if (fq.fq_run && kmNeedsTalk()) kmBegin(); // 中斷後重新打開:對話接著聊
}
fqStartApp();

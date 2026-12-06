// Aprico 專注訓練 — 知識挖礦:本週主題、訓練開始裡的引導對話、投票與對話庫存、分享
// 對話一次一題;20 分鐘從按下開始就計時,對話也算在裡面。對話原文只有本人看得到。
import { fqApi } from "./fq-sync.js";
import { fqEsc } from "./fq-view.js";

const $ = (id) => document.getElementById(id);
const KM_SUMMARY_HINT = "原本我覺得__，現在我想試試__。";
let km = null;          // km_home 的資料
let km_busy = "";       // 送出中提示
let km_echo = "";       // 總結送出後皮可的複述
let km_call = fqApi;    // ?mock=1 時換成本機假資料
let km_hooks = { onStart() {}, onChange() {}, toast() {} };

// ---- 本機測試(?mock=1) ----
function kmMock() {
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const qs = ["這週的「寫企劃」，你想達成什麼？", "比較像期待、想把它做好，還是想趕快完成？", "想做好的感覺，是什麼讓你這樣想？", "如果順利，你會怎麼做？"];
  const ask = "最後，用一句話幫今天收尾：「原本我覺得__，現在我想試試__。」";
  const data = { ideas: [
      { title: "先完成再完美", body: "有人原本想等準備好再開始，後來先把第一段寫出來，發現卡住的地方一下就清楚了。先動手，常常比想清楚更快。", action: "挑一件事，先做 5 分鐘的第一步" },
      { title: "把優點說出口", body: "有人每天睡前寫下一件自己做得好的事，一週後發現自己比想像中更有耐心。看見優勢，力氣就知道往哪放。", action: "寫下今天一件做得好的小事" },
      { title: "小小的感謝", body: "有人在會議後傳一句謝謝給幫忙的同事，隔天對方主動來分享資料。一句話，關係就多了一點溫度。", action: "傳一句謝謝給今天幫過你的人" }],
    myVote: null, cheer: "", day: today, sunday: false, theme: { key: "strength", name: "自我優勢", why: "看見自己做得好的地方，才知道力氣要往哪裡放。" }, today: null,
    archive: [{ day: "2026-12-05", theme: "strength", item: "整理房間", summary: "原本我覺得很麻煩，現在我想試試每天收一角。", status: "done",
      turns: [{ q: "整理房間，你想達成什麼？", a: "看起來清爽" }, { q: ask, a: "原本我覺得很麻煩，現在我想試試每天收一角。" }] }] };
  return async (action, extra = {}) => {
    await new Promise((ok) => setTimeout(ok, 300));
    if (action === "km_home") return structuredClone(data);
    if (action === "km_vote") { data.myVote = extra.idea; return { myVote: extra.idea }; }
    const t = (data.today ||= { day: today, theme: "strength", item: "", turns: [], summary: "", status: "open" });
    if (action === "km_turn") {
      const last = t.turns.at(-1);
      if (last && !last.a) { if (!extra.answer) return { today: structuredClone(t) }; last.a = extra.answer; }
      const n = t.turns.filter((x) => x.a).length;
      t.item = "寫企劃";
      t.turns.push({ q: n < qs.length ? qs[n] : ask, a: "" });
      return { today: structuredClone(t) };
    }
    if (action === "km_finish") {
      t.turns.at(-1).a = extra.summary; t.summary = extra.summary; t.status = "done";
      data.archive.unshift(structuredClone(t));
      return { today: structuredClone(t), echo: `你說：「${extra.summary}」\n這句話我幫你收好了 🌱` };
    }
    return {};
  };
}

export function kmInit(hooks, mock = false) {
  km_hooks = { ...km_hooks, ...hooks };
  if (mock) km_call = kmMock();
}

export async function kmLoad() {
  try { km = await km_call("km_home"); } catch (e) { km_hooks.toast(e.message || "讀不到今天的主題"); }
  kmRender();
}

/** 今天還要對話嗎?(週日休息;完成就不再問) */
export const kmNeedsTalk = () => Boolean(km && !km.sunday && km.today?.status !== "done");
export const kmItem = () => km?.today?.item || "";
const kmTalking = () => Boolean(km?.today && km.today.status !== "done");

/** 試煉開始:今天的第一題(已經有題目就接著上次) */
export async function kmBegin() {
  if (!kmNeedsTalk()) return;
  await kmSend("km_turn", { answer: "" });
}

async function kmSend(action, extra) {
  km_busy = action === "km_finish" ? "收好你的話…" : "皮可想一下…";
  kmRenderChat();
  try {
    const r = await km_call(action, extra);
    if (r.today) km.today = r.today;
    if (r.echo) { km_echo = r.echo; km = await km_call("km_home").catch(() => km); }
  } catch (e) {
    km_hooks.toast(e.message || "送不出去，再試一次");
  }
  km_busy = "";
  kmRender();
  km_hooks.onChange();
}

// ---- 戰場裡的對話 ----
function kmRenderChat() {
  const box = $("km-chat");
  if (!box) return;
  const t = km?.today;
  if (km_echo && t?.status === "done") {
    box.innerHTML = `<div class="km-chat km-done"><p class="km-q">${fqEsc(km_echo).replace(/\n/g, "<br>")}</p><small>剩下的時間，專心打倒心魔吧！</small></div>`;
    return;
  }
  if (!t || !kmTalking() || !t.turns.length) { box.innerHTML = km_busy ? `<div class="km-chat"><p class="km-wait">${km_busy}</p></div>` : ""; return; }
  const last = t.turns[t.turns.length - 1];
  const summary = last.q.includes("原本我覺得");
  const bubbles = t.turns.map((x) => `<p class="km-q">${fqEsc(x.q)}</p>${x.a ? `<p class="km-a">${fqEsc(x.a)}</p>` : ""}`).join("");
  const form = summary
    ? `<textarea id="km-in" maxlength="200" rows="2" placeholder="${KM_SUMMARY_HINT}"></textarea><button class="fq-btn km-send" id="km-go">送出總結</button>`
    : `<textarea id="km-in" maxlength="300" rows="2" placeholder="想到什麼就寫什麼"></textarea><button class="fq-btn km-send" id="km-go">送出</button>`;
  box.innerHTML = `<div class="km-chat"><div class="km-chat-h">🐣 皮可的今日對話${t.item ? `・${fqEsc(t.item)}` : ""}</div>
    <div class="km-log" id="km-log">${bubbles}</div>
    ${km_busy ? `<p class="km-wait">${km_busy}</p>` : `<div class="km-form">${form}</div>`}</div>`;
  const log = $("km-log");
  log.scrollTop = log.scrollHeight;
  $("km-go")?.addEventListener("click", () => {
    const v = $("km-in").value.trim();
    if (!v) return;
    kmSend(summary ? "km_finish" : "km_turn", summary ? { summary: v } : { answer: v });
  });
}

// ---- 分頁 ----
function kmRenderTheme() {
  if (!km) { $("km-theme").innerHTML = `<p class="km-muted">讀取中…</p>`; return; }
  const t = km.theme;
  const status = km.sunday ? "今天是週日，休息一天：去「投票」看看這週的自己。"
    : km.today?.status === "done" ? "今天的對話完成了 ✨ 還可以繼續專注。"
      : km.today?.turns?.length ? "今天的對話聊到一半，按下開始就能接著聊。" : "按下開始，20 分鐘裡先和皮可聊幾題，再專心打倒心魔。";
  const cheer = km.sunday && km.cheer ? `<div class="km-card km-cheer"><h3>🌱 這週的你</h3><p>${fqEsc(km.cheer)}</p></div>` : "";
  $("km-theme").innerHTML = `${cheer}<div class="km-card km-hero"><small>本週主題</small><h2>${fqEsc(t.name)}</h2><p>${fqEsc(t.why)}</p></div>
    <div class="km-card"><p>${status}</p><button class="fq-btn km-start" id="km-start">開始專注</button></div>
    <p class="km-muted">主題每週輪流：自我優勢 → 財富實踐 → 人際互利。</p>`;
  $("km-start").addEventListener("click", () => km_hooks.onStart());
}

function kmRenderVote() {
  const list = (km?.archive || []).map((d) => `<details class="km-arch"><summary><b>${d.day.slice(5).replace("-", "/")}</b> ${fqEsc(d.item || "今日對話")}<small>${fqEsc(d.summary)}</small></summary>
    <div class="km-turns">${d.turns.map((x) => `<p class="km-q">${fqEsc(x.q)}</p>${x.a ? `<p class="km-a">${fqEsc(x.a)}</p>` : ""}`).join("")}</div></details>`).join("");
  const ideas = km?.ideas || [];
  const cards = ideas.map((x, i) => `<button type="button" class="km-idea${km.myVote === i ? " on" : ""}" data-km-vote="${i}" aria-pressed="${km.myVote === i}">
      <b>${fqEsc(x.title)}</b><span>${fqEsc(x.body)}</span><em>⏱️ ${fqEsc(x.action)}</em>${km.myVote === i ? `<i>✓ 我今天想試這個</i>` : ""}</button>`).join("");
  $("km-vote").innerHTML = `${km?.cheer ? `<div class="km-card km-cheer"><h3>🌱 這週的你</h3><p>${fqEsc(km.cheer)}</p></div>` : ""}<div class="km-card"><h3>🌤️ 為今天的美好投票</h3>
      ${ideas.length ? `<p class="km-muted">今天我想試哪一個？選一個，今天結束前都可以改。</p><div class="km-ideas">${cards}</div>`
        : `<p class="km-muted">大家的對話會整理成三個「今天就能試」的小行動，選一個你今天想試的。</p><p class="km-empty">想法還在累積中，明天再來看看。</p>`}</div>
    <div class="km-card"><h3>✨ 我的智慧點</h3><p>持續累積中</p><small class="km-muted">每天的對話都會累積智慧點，累積足夠會有驚喜。</small></div>
    <div class="km-card"><h3>🗂️ 我的對話庫存</h3><p class="km-muted">只有你自己看得到。</p>${list || `<p class="km-empty">完成第一段對話後，會收在這裡。</p>`}</div>`;
}

async function kmVote(i) {
  if (!km || km.myVote === i) return;
  const was = km.myVote;
  km.myVote = i; kmRenderVote();
  try { await km_call("km_vote", { idea: i }); km_hooks.toast("✓ 選好了，今天試試看！"); }
  catch (e) { km.myVote = was; kmRenderVote(); km_hooks.toast(e.message || "投不出去，再試一次"); }
}

function kmRenderShare() {
  $("km-share").innerHTML = `<div class="km-card"><h3>💌 分享想法</h3><p>累積足夠的智慧點，這裡就會打開。</p>
    <p class="km-muted">每天的對話都會累積智慧點，累積足夠會有驚喜。</p></div>`;
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-km-vote]");
  if (b) kmVote(Number(b.dataset.kmVote));
});

export function kmRender() {
  kmRenderTheme();
  kmRenderChat();
  kmRenderVote();
  kmRenderShare();
}

/** 不是會員:整頁換成說明 */
export function kmGate() {
  const g = $("km-gate");
  g.hidden = false;
  g.innerHTML = `<div class="km-card"><h2>🎯 專注訓練</h2><p>這是 Aprico 會員的功能：每天 20 分鐘，和皮可聊聊這週的事，再專心打倒心魔。</p>
    <a class="fq-btn km-start" href="../member.html?tab=member">到會員中心看看</a></div>`;
}

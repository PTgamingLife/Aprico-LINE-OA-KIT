// Aprico 專注訓練 — 知識挖礦:本週主題、訓練開始裡的引導對話、投票與對話庫存、分享、審核(審核員才看得到)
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
      { title: "把優點說出口", body: "有人每天睡前寫下一件自己做得好的事，一週後發現自己比想像中更有耐心。看見優勢，力氣就知道往哪放。", action: "寫下今天一件做得好的小事", share: true, by: "小美" },
      { title: "小小的感謝", body: "有人在會議後傳一句謝謝給幫忙的同事，隔天對方主動來分享資料。一句話，關係就多了一點溫度。", action: "傳一句謝謝給今天幫過你的人" }],
    shareOpen: true, myShares: [],
    review: { week: "2026-12-14", people: 8, items: [
      { id: 1, source: "大人學", title: "先存錢還是先投資自己？", url: "https://example.com/a", stance: "先投資自己比先存錢重要", side: "pro", units: ["把收入的一小部分拿來學新技能，三年後收入跟著變。"], picked: false },
      { id: 2, source: "哈佛商業評論", title: "緊急預備金的力量", url: "https://example.com/b", stance: "先投資自己比先存錢重要", side: "con", units: ["先存好半年生活費，做決定時心比較定。"], picked: false }] },
    myVote: null, cheer: "", day: today, sunday: false, theme: { key: "strength", name: "自我優勢", why: "看見自己做得好的地方，才知道力氣要往哪裡放。" }, today: null,
    archive: [{ day: "2026-12-05", theme: "strength", item: "整理房間", summary: "原本我覺得很麻煩，現在我想試試每天收一角。", status: "done",
      turns: [{ q: "整理房間，你想達成什麼？", a: "看起來清爽" }, { q: ask, a: "原本我覺得很麻煩，現在我想試試每天收一角。" }] }] };
  return async (action, extra = {}) => {
    await new Promise((ok) => setTimeout(ok, 300));
    if (action === "km_home") return structuredClone(data);
    if (action === "km_vote") { data.myVote = extra.idea; return { myVote: extra.idea }; }
    if (action === "km_share") {
      if (/討厭|爛/.test(extra.text)) return { rejected: "換成正向的說法，再送一次看看。" };
      data.myShares.unshift({ status: "queued", title: "先做 5 分鐘" }); data.shareOpen = false; return { ok: true, title: "先做 5 分鐘" };
    }
    if (action === "km_nominate") { data.shareOpen = false; return { ok: true, week: "2026-12-14" }; }
    if (action === "km_pick") {
      const it = data.review.items.find((x) => x.id === extra.id);
      if (extra.pick && data.review.items.some((x) => x.picked && x.side === it.side)) throw new Error("這週的篇數已滿（正反各一篇），先取消另一篇。");
      it.picked = Boolean(extra.pick); return { ok: true };
    }
    const t = (data.today ||= { day: today, theme: "strength", item: "", turns: [], summary: "", status: "open" });
    if (action === "km_turn") {
      const last = t.turns.at(-1);
      if (!t.turns.length) { t.turns.push({ q: "今天的自信能量有幾格？", a: "", pick: true, choices: ["🔋 滿格", "還不錯", "普通", "有點低"] }); return { today: structuredClone(t) }; }
      if (last && !last.a) { if (!extra.answer) return { today: structuredClone(t) }; last.a = extra.answer; }
      if (t.turns.length === 1) { t.turns.push({ q: "是什麼讓你覺得是這樣？", a: "", pick: true, choices: ["事情有進展", "精神很好", "有人支持我", "自己寫"] }); return { today: structuredClone(t) }; }
      const n = t.turns.filter((x) => x.a && !x.pick).length;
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
  const pick = last.pick && !last.a ? last.choices || [] : null;
  const form = pick
    ? `<div class="km-picks">${pick.map((c, i) => `<button class="km-pick" data-i="${i}">${fqEsc(c)}</button>`).join("")}</div>
       <div class="km-own" id="km-own" hidden><textarea id="km-in" maxlength="60" rows="2" placeholder="用幾個字說說看"></textarea><button class="fq-btn km-send" id="km-go">送出</button></div>`
    : summary
    ? `<textarea id="km-in" maxlength="200" rows="2" placeholder="${KM_SUMMARY_HINT}"></textarea><button class="fq-btn km-send" id="km-go">送出總結</button>`
    : `<textarea id="km-in" maxlength="300" rows="2" placeholder="想到什麼就寫什麼"></textarea><button class="fq-btn km-send" id="km-go">送出</button>`;
  box.innerHTML = `<div class="km-chat"><div class="km-chat-h">🐣 皮可的今日對話${t.item ? `・${fqEsc(t.item)}` : ""}</div>
    <div class="km-log" id="km-log">${bubbles}</div>
    ${km_busy ? `<p class="km-wait">${km_busy}</p>` : `<div class="km-form${pick ? " km-form-pick" : ""}">${form}</div>`}</div>`;
  const log = $("km-log");
  log.scrollTop = log.scrollHeight;
  box.querySelectorAll(".km-pick").forEach((b) => b.addEventListener("click", () => {
    const c = pick[Number(b.dataset.i)];
    if (c !== "自己寫") return kmSend("km_turn", { answer: c });
    $("km-own").hidden = false; b.classList.add("on"); $("km-in").focus();
  }));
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
      ${x.share ? `<small class="km-tag">💌 成員分享${x.by ? `・${fqEsc(x.by)}` : ""}</small>` : ""}<b>${fqEsc(x.title)}</b><span>${fqEsc(x.body)}</span><em>⏱️ ${fqEsc(x.action)}</em>${km.myVote === i ? `<i>✓ 我今天想試這個</i>` : ""}</button>`).join("");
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

let km_named = true;     // 分享時具名(LINE 名稱)或匿名
let km_reject = "";     // AI 審核退回的原因
let km_sharing = false; // 分享送審中

function kmRenderShare() {
  const mine = (km?.myShares || []).map((x) => `<li>${fqEsc(x.title)}・${x.status === "used" ? `已在 ${fqEsc((x.vote_day || "").slice(5).replace("-", "/"))} 和大家見面` : "排隊中"}</li>`).join("");
  const past = mine ? `<div class="km-card"><h3>我分享過的</h3><ul class="km-list">${mine}</ul></div>` : "";
  if (!km?.shareOpen) {
    $("km-share").innerHTML = `<div class="km-card"><h3>💌 分享想法</h3><p>累積足夠的智慧點，這裡就會打開。</p>
      <p class="km-muted">每天的對話都會累積智慧點，累積足夠會有驚喜。</p></div>${past}`;
    return;
  }
  $("km-share").innerHTML = `<div class="km-card km-cheer"><h3>🎁 驚喜打開了</h3><p>你的智慧點夠了，選一個獎勵（用掉後會從頭累積）。</p></div>
    <div class="km-card"><h3>💌 分享一個想法</h3><p class="km-muted">通過審核後，隔天會出現在「為今天的美好投票」，標上 💌 成員分享。審核會先遮掉個資，內容要正向、不影射、不攻擊；沒通過會退回，不扣點。</p>
      <textarea id="km-share-in" maxlength="150" rows="4" placeholder="最近讓你有收穫的一個做法或想法（150 字內）"></textarea>
      <div class="km-row"><label><input type="radio" name="km-named" value="1" ${km_named ? "checked" : ""}> 具名（LINE 名稱）</label><label><input type="radio" name="km-named" value="0" ${km_named ? "" : "checked"}> 匿名</label></div>
      ${km_reject ? `<p class="km-reject">↩︎ ${fqEsc(km_reject)}</p>` : ""}
      <button class="fq-btn km-start" id="km-share-go">${km_sharing ? "審核中…" : "送出審核"}</button></div>
    <div class="km-card"><h3>🧭 自薦當審核員</h3><p class="km-muted">下週幫大家挑外部文章（正反各一篇）。當審核員那週的投票不算進結果，對話分和獎金池照拿。</p>
      <button class="fq-btn km-start km-ghost" id="km-nominate">我要當下週審核員</button></div>${past}`;
  $("km-share-go").addEventListener("click", kmShare);
  $("km-nominate").addEventListener("click", kmNominate);
  document.querySelectorAll('[name="km-named"]').forEach((r) => r.addEventListener("change", () => { km_named = r.value === "1"; }));
}

async function kmShare() {
  const v = $("km-share-in").value.trim();
  if (v.length < 10 || km_sharing) { if (v.length < 10) km_hooks.toast("多寫一點，至少 10 個字"); return; }
  km_sharing = true; km_reject = ""; kmRenderShare();
  $("km-share-in").value = v;
  try {
    const r = await km_call("km_share", { text: v, named: km_named });
    if (r.rejected) { km_reject = r.rejected; km_sharing = false; kmRenderShare(); $("km-share-in").value = v; return; }
    km_hooks.toast("✓ 通過審核，排隊中，很快會和大家見面");
    km = await km_call("km_home").catch(() => km);
  } catch (e) { km_hooks.toast(e.message || "送不出去，再試一次"); }
  km_sharing = false; kmRenderShare();
}

async function kmNominate() {
  if (!confirm("確定用這次的獎勵，自薦當下週審核員？")) return;
  try { await km_call("km_nominate"); km_hooks.toast("✓ 登記好了，下週六起會看到「審核」分頁"); km = await km_call("km_home").catch(() => km); }
  catch (e) { km_hooks.toast(e.message || "登記不了，再試一次"); }
  kmRender();
}

function kmRenderReview() {
  const tab = $("km-review-tab");
  const r = km?.review;
  if (tab) tab.hidden = !r;
  if (!r) { $("km-review").innerHTML = ""; return; }
  const side = (s) => (s === "con" ? "反" : "正");
  const rule = r.people >= 20 ? "這週參與 20 人以上，不用外部文章。" : r.people >= 15 ? "這週選 1 篇（補比較少人提到的那一方）。" : "這週選正、反各 1 篇。";
  const items = r.items.map((x) => `<div class="km-ext${x.picked ? " on" : ""}"><div class="km-ext-h"><span class="km-side km-${x.side}">${side(x.side)}</span><small>${fqEsc(x.source)}</small></div>
      <a href="${fqEsc(x.url)}" target="_blank" rel="noopener">${fqEsc(x.title)}</a>
      <ul class="km-list">${(x.units || []).map((u) => `<li>${fqEsc(u)}</li>`).join("")}</ul>
      <button class="fq-btn km-send${x.picked ? " km-ghost" : ""}" data-km-pick="${x.id}" data-on="${x.picked ? 1 : 0}">${x.picked ? "取消選用" : "選用"}</button></div>`).join("");
  $("km-review").innerHTML = `<div class="km-card"><h3>🧭 審核外部文章</h3><p class="km-muted">${fqEsc(r.week.slice(5).replace("-", "/"))} 這週用。${rule}週日晚上還沒選，AI 會自動挑品質最高的。</p>
      ${r.items[0]?.stance ? `<p>本週論點：<b>${fqEsc(r.items[0].stance)}</b></p>` : ""}
      <p class="km-muted">檢查：有具體案例、不是業配、不含政治、沒有醫療投資的絕對建議、和主題直接相關。</p></div>
    ${items || `<div class="km-card"><p class="km-empty">候選文章每週六上午抓好，到時候再來看看。</p></div>`}`;
}

async function kmPick(id, on) {
  try { await km_call("km_pick", { id, pick: !on }); const it = km.review.items.find((x) => x.id === id); it.picked = !on; kmRenderReview(); }
  catch (e) { km_hooks.toast(e.message || "存不了，再試一次"); }
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-km-vote]");
  if (b) kmVote(Number(b.dataset.kmVote));
  const p = ev.target.closest("[data-km-pick]");
  if (p) kmPick(Number(p.dataset.kmPick), p.dataset.on === "1");
});

export function kmRender() {
  kmRenderTheme();
  kmRenderChat();
  kmRenderVote();
  kmRenderShare();
  kmRenderReview();
}

/** 不是會員:整頁換成說明 */
export function kmGate() {
  const g = $("km-gate");
  g.hidden = false;
  g.innerHTML = `<div class="km-card"><h2>🎯 專注訓練</h2><p>這是 Aprico 會員的功能：每天 20 分鐘，和皮可聊聊這週的事，再專心打倒心魔。</p>
    <a class="fq-btn km-start" href="../member.html?tab=member">到會員中心看看</a></div>`;
}

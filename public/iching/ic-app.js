// 今日一卦（Aprico 秘書・付費會員）：寫下想問的事 → 搖六爻 → 本卦／變爻／變卦＋皮可的白話解讀。一天一卦。
// 錢由伺服器擲（ic_shake）；?mock=1 用本機假資料測試。
const IC_LIFF_ID = "2012197506-Vmb4O5iT"; // 與 member.html 相同
const IC_API_URL = "https://hhcubvixldieuwdeqnwc.supabase.co/functions/v1/line-oa-kit-studio";
const IC_YAO_NAME = { 6: "老陰", 7: "少陽", 8: "少陰", 9: "老陽" };
const IC_POS = ["初", "二", "三", "四", "五", "上"];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let ic = null;          // ic_home 的資料
let ic_busy = false;
let ic_last = null;     // 剛擲出的三枚錢
let ic_call = null;

function icToast(t) {
  const el = $("ic-toast");
  el.textContent = t; el.hidden = false;
  clearTimeout(icToast.t); icToast.t = setTimeout(() => (el.hidden = true), 2600);
}

// ---- 本機測試（?mock=1）----
function icMock() {
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const d = { day, question: "", lines: [], coins: [], done: false, result: null, reading: "" };
  const seq = [7, 8, 9, 7, 6, 8];
  return async (action, extra = {}) => {
    await new Promise((ok) => setTimeout(ok, 250));
    if (action === "ic_shake" && !d.done) {
      if (!d.lines.length) d.question = extra.question || "";
      const v = seq[d.lines.length];
      d.lines.push(v); d.coins.push(v === 6 ? [2, 2, 2] : v === 9 ? [3, 3, 3] : v === 7 ? [2, 2, 3] : [3, 3, 2]);
      if (d.lines.length === 6) {
        d.done = true;
        d.result = { main: { no: 37, name: "家人", full: "風火家人", judg: "利女貞。", plain: "先把身邊的關係與秩序顧好，事情自然順。" },
          moving: [{ label: "九三", text: "九三：家人嗃嗃，悔厲吉；婦子嘻嘻，終吝。" }, { label: "六五", text: "六五：王假有家，勿恤，吉。" }],
          changed: { no: 42, name: "益", full: "風雷益", judg: "利有攸往，利涉大川。", plain: "損上益下，願意付出就有收穫。" } };
        d.reading = "你問的是要不要換工作。本卦「家人」說的是先把自己的位置站穩……\n\n變爻提醒你，規矩嚴一點反而好……\n\n走向是「益」：這週先找一位前輩聊 15 分鐘。";
      }
    }
    return structuredClone(d);
  };
}

async function icLiff() {
  await new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://static.line-scdn.net/liff/edge/2/sdk.js";
    s.onload = ok; s.onerror = fail;
    document.head.appendChild(s);
  });
  await window.liff.init({ liffId: IC_LIFF_ID });
  if (!window.liff.isLoggedIn()) { window.liff.login({ redirectUri: location.href }); return null; }
  return async (action, extra = {}) => {
    const res = await fetch(IC_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, idToken: window.liff.getIDToken(), ...extra }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || `HTTP_${res.status}`); e.ic_code = data.code || ""; throw e; }
    return data;
  };
}

// ---- 畫面 ----
const bit = (v) => (v === 7 || v === 9 ? 1 : 0);
const label = (i, v) => { const n = bit(v) ? "九" : "六"; return i === 0 || i === 5 ? `${IC_POS[i]}${n}` : `${n}${IC_POS[i]}`; };

function icHex(lines) {
  // 上爻畫在最上面；還沒搖到的爻畫淡灰
  return `<div class="ic-hex">${[5, 4, 3, 2, 1, 0].map((i) => {
    const v = lines[i];
    if (!v) return `<div class="ic-yao empty"><span>${IC_POS[i]}</span><div class="ic-bar"><i></i></div><b></b></div>`;
    const move = v === 6 || v === 9;
    return `<div class="ic-yao${move ? " move" : ""}"><span>${label(i, v)}</span><div class="ic-bar">${bit(v) ? "<i></i>" : "<i></i><i></i>"}</div><b>${IC_YAO_NAME[v]}${move ? "・變" : ""}</b></div>`;
  }).join("")}</div>`;
}

function icRender() {
  const n = ic.lines.length;
  $("ic-day").textContent = `${ic.day.slice(5).replace("-", "/")}・一天一卦`;
  const ask = n
    ? `<div class="ic-card"><h2>想問的事</h2><p class="ic-asked">${ic.question ? esc(ic.question) : "（沒有寫，看看今天的提醒）"}</p></div>`
    : `<div class="ic-card ic-q"><h2>想問的事</h2><textarea id="ic-q" maxlength="60" rows="2" placeholder="例如：這週要不要跟主管提加薪？（60 字內，可以不寫）"></textarea>
        <p class="ic-muted">寫好後靜下心，按「搖一爻」擲三枚古錢，搖六次成卦。</p></div>`;
  const coins = ic_last ? ic_last.map((c) => `<div class="ic-coin spin"><span>${c === 3 ? "正" : "反"}</span></div>`).join("") : [0, 1, 2].map(() => `<div class="ic-coin"><span>　</span></div>`).join("");
  const sum = ic_last ? ic_last.reduce((a, b) => a + b, 0) : 0;
  const shake = ic.done ? "" : `<div class="ic-card"><div class="ic-coins">${coins}</div>
      <p class="ic-cast">${ic_last ? `得一爻：${IC_YAO_NAME[sum]}` : n ? `已得 ${n} 爻，再搖 ${6 - n} 次` : ""}</p>
      ${icHex(ic.lines)}
      <button class="ic-btn" id="ic-shake" ${ic_busy ? "disabled" : ""}>${ic_busy ? "擲錢中…" : `搖一爻（第 ${n + 1}/6 爻）`}</button></div>`;
  $("ic-main").innerHTML = ask + shake + (ic.done ? icResult() : "");
  $("ic-shake")?.addEventListener("click", icShake);
  $("ic-reread")?.addEventListener("click", icReread);
}

function icResult() {
  const r = ic.result;
  if (!r) return `<div class="ic-card"><p>卦象讀取失敗，請稍後再打開。</p></div>`;
  const hex = (h, tag) => `<p><span class="ic-tag">${tag}</span>第 ${h.no} 卦</p><p class="ic-name">${esc(h.full)}</p><p class="ic-judg">${esc(h.name)}：${esc(h.judg)}</p><p class="ic-muted">${esc(h.plain)}</p>`;
  const moving = r.moving.length ? r.moving.map((m) => `<p>${esc(m.text)}</p>`).join("") : `<p class="ic-muted">六爻皆不變，以本卦卦辭為主。</p>`;
  const read = ic.reading
    ? `<div class="ic-card ic-read"><h2>🐣 皮可的白話解讀</h2><p>${esc(ic.reading)}</p></div>`
    : `<div class="ic-card ic-read"><h2>🐣 皮可的白話解讀</h2><p class="ic-muted">剛剛沒解出來。</p><button class="ic-btn ghost" id="ic-reread" ${ic_busy ? "disabled" : ""}>${ic_busy ? "皮可想一下…" : "請皮可再解一次"}</button></div>`;
  return `${read}<div class="ic-card">${icHex(ic.lines)}${hex(r.main, "本卦")}</div>
    <div class="ic-card"><h2>${r.moving.length ? "變爻" : "爻象"}</h2>${moving}</div>
    ${r.changed ? `<div class="ic-card">${hex(r.changed, "變卦・事情的走向")}</div>` : ""}`;
}

async function icShake() {
  if (ic_busy || ic.done) return;
  const q = $("ic-q")?.value.trim() ?? "";
  ic_busy = true; icRender();
  if ($("ic-q")) $("ic-q").value = q;
  try {
    const was = ic.lines.length;
    const next = await ic_call("ic_shake", { question: q });
    ic_last = next.coins[was] ?? null;
    ic = next;
    if (ic.done) { ic_last = null; window.scrollTo({ top: 0, behavior: "smooth" }); }
  } catch (e) { icToast(e.message || "擲不出去，再按一次"); }
  ic_busy = false; icRender();
}

async function icReread() {
  ic_busy = true; icRender();
  try { ic = await ic_call("ic_read"); } catch (e) { icToast(e.message || "皮可暫時解不出來"); }
  ic_busy = false; icRender();
}

(async () => {
  try {
    ic_call = new URLSearchParams(location.search).has("mock") ? icMock() : await icLiff();
    if (!ic_call) return;
    ic = await ic_call("ic_home");
    icRender();
  } catch (e) {
    $("ic-main").innerHTML = e.ic_code === "NOT_MEMBER"
      ? `<div class="ic-card"><h2>今日一卦</h2><p>卜卦是 Aprico 會員的功能：寫下想問的事，搖六爻成卦，皮可用白話幫你解讀。</p><a class="ic-btn" href="../member.html?tab=member" style="text-align:center;text-decoration:none">到會員中心看看</a></div>`
      : `<div class="ic-card"><p>讀不到今天的卦：${esc(e.message || e)}</p><p class="ic-muted">請從 LINE 聊天室再傳一次「卜卦」打開。</p></div>`;
  }
})();

// Aprico 專注訓練 — LINE 登入(Aprico LIFF)與雲端(line-oa-kit-studio:fq_load / fq_save / km_*)
const FQ_LIFF_ID = "2012197506-Vmb4O5iT"; // 與 member.html 相同
const FQ_API_URL = "https://hhcubvixldieuwdeqnwc.supabase.co/functions/v1/line-oa-kit-studio";

let fq_liff = null;
let fq_sync_timer = 0;

export async function fqApi(action, extra = {}, keepalive = false) {
  const idToken = fq_liff?.getIDToken?.();
  if (!idToken) throw new Error("NO_ID_TOKEN");
  const res = await fetch(FQ_API_URL, {
    method: "POST", headers: { "Content-Type": "application/json" }, keepalive,
    body: JSON.stringify({ action, idToken, ...extra }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP_${res.status}`);
    err.fq_code = data.code || "";
    throw err;
  }
  return data;
}

// 登入 LINE 並讀雲端;回傳 { fq_state(較新的一份), fq_error } ;未登入時會跳轉登入
export async function fqCloudInit(local) {
  try {
    await new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "https://static.line-scdn.net/liff/edge/2/sdk.js";
      s.onload = ok; s.onerror = fail;
      document.head.appendChild(s);
    });
    await window.liff.init({ liffId: FQ_LIFF_ID });
    if (!window.liff.isLoggedIn()) { window.liff.login({ redirectUri: location.href }); return { fq_state: null, fq_wait: true }; }
    fq_liff = window.liff;
    const cloud = (await fqApi("fq_load"))?.state;
    const newer = (cloud?.fq_saved_at || 0) > (local?.fq_saved_at || 0) ? cloud : local;
    return { fq_state: newer };
  } catch (e) {
    return { fq_state: null, fq_error: e?.fq_code || (e instanceof Error ? e.message : String(e)) };
  }
}

// 上傳整份狀態;now = 立即送出(切頁、結算時),否則 1 秒內合併
export function fqCloudSave(state, now = false) {
  if (!fq_liff) return Promise.resolve();
  clearTimeout(fq_sync_timer);
  if (now) return fqApi("fq_save", { state }, true).catch(() => {});
  fq_sync_timer = setTimeout(() => fqApi("fq_save", { state }).catch(() => {}), 1000);
  return Promise.resolve();
}

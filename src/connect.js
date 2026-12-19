// 連接其他 AI（connect.html，LIFF）：外部 AI app 的授權頁，以及「已連接的 AI」清單。
// 從 pico-mcp /authorize 導過來時帶著 client_id、redirect_uri、state、code_challenge；
// 使用者 LINE 登入、勾選開放範圍、按「允許」→ pico-mcp /approve 發授權碼 → 回到 app。
import { relogin, tokenExpired } from './relogin.js';
import { APRICO_API_BASE } from './aprico-api.js';
const LIFF_ID = '2012197506-Vmb4O5iT';
const MCP_URL = `${APRICO_API_BASE}/pico-mcp`;
const API = `${MCP_URL}/approve`;
const MEMBER = 'https://liff.line.me/2012197506-Vmb4O5iT/member.html';
const SCOPES = [
  ['agenda', true, '行程、待辦、備忘'],
  ['memory', true, '皮可記得的事（工作、一般）'],
  ['memory_life', false, '皮可記得的事（生活、私人）'],
  ['health', false, '健康相關的記憶'],
];
const root = document.getElementById('connect');
const params = new URLSearchParams(location.search);
const state = new URLSearchParams(params.get('liff.state')?.replace(/^[^?]*\?/, '') ?? '');
const q = (k) => params.get(k) ?? state.get(k) ?? '';
const req = { client_id: q('client_id'), redirect_uri: q('redirect_uri'), state: q('state'), code_challenge: q('code_challenge') };

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c);
  return el;
};
const show = (...kids) => root.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
const fail = (msg) => h('p', { class: 'error', role: 'alert' }, msg);

async function api(action, extra = {}) {
  if (tokenExpired(window.liff) && relogin(window.liff)) return new Promise(() => {});
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, idToken: window.liff.getIDToken(), ...extra }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && relogin(window.liff)) return new Promise(() => {});
  if (!res.ok) throw Error(typeof data.error === 'string' ? data.error : '暫時無法連線，請稍後再試');
  return data;
}
function loadSdk() {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
  });
}

/** 取消：照 OAuth 規定把 access_denied 帶回 app。 */
function cancelUrl() {
  const u = new URL(req.redirect_uri);
  u.searchParams.set('error', 'access_denied');
  if (req.state) u.searchParams.set('state', req.state);
  return u.toString();
}

async function authorizeView() {
  const info = await api('info', req);
  if (!info.paid)
    return show(
      h('h1', {}, '🔌 連接其他 AI'),
      h('section', { class: 'card' }, h('p', {}, `「${info.app}」想連上你的皮可。`), h('p', { class: 'error' }, '連接其他 AI 是付費會員功能。'), h('a', { class: 'btn main', href: MEMBER }, '打開會員中心')),
      h('a', { class: 'btn ghost', href: cancelUrl() }, '取消'),
    );
  const boxes = SCOPES.map(([id, on, label]) => h('input', { type: 'checkbox', name: 'scope', value: id, checked: on, id: 'sc-' + id }));
  const allow = h('button', { class: 'btn main', type: 'button' }, '允許');
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  allow.addEventListener('click', async () => {
    const scopes = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!scopes.length) return ((err.hidden = false), (err.textContent = '請至少勾選一項。'));
    allow.disabled = true;
    allow.textContent = '連線中…';
    try {
      const r = await api('approve', { ...req, scopes });
      location.replace(r.redirect);
    } catch (e) {
      err.hidden = false;
      err.textContent = e.message;
      allow.disabled = false;
      allow.textContent = '允許';
    }
  });
  show(
    h('h1', {}, '🔌 連接其他 AI'),
    h('section', { class: 'card' },
      h('div', { class: 'app' }, h('span', { class: 'icon', 'aria-hidden': 'true' }, '🤖'), h('div', {}, h('b', {}, info.app), h('p', { class: 'muted' }, `想連上你的皮可（回到 ${info.host}）`))),
      h('h2', {}, '要讓它讀哪些資料？'),
      SCOPES.map(([id, , label], i) => h('label', { class: 'scope', for: 'sc-' + id }, boxes[i], h('span', {}, label))),
    ),
    h('div', { class: 'note' },
      h('b', {}, '請先知道'),
      h('ul', {},
        h('li', {}, '它可以讀；要新增或修改只能「提議」，你在 LINE 按「記住」才會寫進去。'),
        h('li', {}, '你也可以在這一頁對它「開放寫入」一段時間，結束後 24 小時內可全部復原。它永遠不能刪除。'),
        h('li', {}, '保險箱永遠不開放，原始聊天紀錄也不給。'),
        h('li', {}, '讀到的資料會進入該 app 廠商的處理範圍。'),
        h('li', {}, '你隨時可以在這一頁斷開。'),
      ),
    ),
    err,
    allow,
    h('a', { class: 'btn ghost', href: cancelUrl() }, '取消'),
  );
}

/** 皮可的連接網址：在 Claude 等 app 新增「自訂連接器」時貼上。 */
/** 給 Meta Muse 等會先問「怎麼接」的 AI：一段完整的連線說明（沒有任何金鑰）。 */
const AI_BRIEF = [
  `endpoint: ${MCP_URL}`,
  '傳輸: Streamable HTTP（回 JSON，不用 SSE）',
  '驗證: OAuth 2.1（自動註冊 DCR + PKCE S256），登入用 LINE；沒有 API key 或固定 Bearer token',
  '工具: pico_rules（規則）、pico_search（搜尋大腦）、pico_agenda（行程待辦）、pico_propose（提議寫入）、pico_write（限時寫入）',
  '權限: 可讀；寫入只能提議（我在 LINE 按「記住」才寫入），我開放寫入期間才能直接寫；不能刪除',
].join('\n');

/** 一個「複製」按鈕：成功顯示已複製，失敗請使用者長按上面的文字。 */
function copyButton(label, text) {
  const btn = h('button', { class: 'btn main', type: 'button' }, label);
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = '已複製 ✓';
    } catch {
      btn.textContent = '請長按上面的文字複製';
    }
  });
  return btn;
}

function urlCard() {
  return [
    h('section', { class: 'card' },
      h('h2', {}, '怎麼連接'),
      h('p', { class: 'muted' }, '在 Claude 等 AI app 的設定裡新增「自訂連接器」，貼上下面的網址，再用 LINE 登入並按「允許」。'),
      h('code', { class: 'url' }, MCP_URL),
      copyButton('複製連接網址', MCP_URL),
    ),
    h('section', { class: 'card' },
      h('h2', {}, '給 Muse 等 AI 的連線說明'),
      h('p', { class: 'muted' }, 'Meta Muse 等 AI 會先問「怎麼接」，把下面整段貼給它。裡面沒有任何金鑰，連上時一樣要你用 LINE 登入並按「允許」。'),
      h('pre', { class: 'url brief' }, AI_BRIEF),
      copyButton('複製連線說明', AI_BRIEF),
    ),
  ];
}

/** 開放寫入：開放中顯示到幾點、寫了幾筆與「立即結束」；否則三個時間選項。 */
function writeRow(c) {
  const open = c.write_until && Date.parse(c.write_until) > Date.now();
  const act = (action, extra, done) => async (e) => {
    e.currentTarget.disabled = true;
    await api(action, { id: c.id, ...extra }).then(() => listView(done), (err) => listView(err.message));
  };
  if (open) {
    const until = new Date(c.write_until).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
    return h('div', { class: 'write on' },
      h('p', {}, `✍️ 開放寫入中，到 ${until}（已寫 ${c.write_count ?? 0}／20 筆）`),
      h('button', { class: 'btn ghost small', type: 'button', onclick: act('write_end', {}, '已結束開放寫入；有寫入的話，LINE 會收到摘要和「全部復原」。') }, '立即結束'),
    );
  }
  const opt = (label, until) => h('button', { class: 'btn ghost small', type: 'button', onclick: act('write_open', { until }, `已對「${c.app_name || '外部 AI app'}」開放寫入。`) }, label);
  return h('div', { class: 'write' }, h('p', { class: 'muted' }, '開放寫入：'), h('div', { class: 'opts' }, opt('15 分鐘', 15), opt('1 小時', 60), opt('今天結束前', 'today')));
}

async function listView(notice = '') {
  const r = await api('list');
  const items = (r.connections ?? []).map((c) => {
    const btn = h('button', { class: 'btn ghost', type: 'button' }, '斷開');
    btn.addEventListener('click', async () => {
      if (!confirm(`確定要斷開「${c.app_name || '外部 AI app'}」嗎？`)) return;
      btn.disabled = true;
      await api('revoke', { id: c.id }).then(() => listView('已斷開。'), (e) => listView(e.message));
    });
    const used = c.last_used_at ? `最後使用 ${new Date(c.last_used_at).toLocaleString('zh-TW', { hour12: false })}` : '還沒使用';
    return h('div', { class: 'conn-wrap' }, h('div', { class: 'conn' }, h('div', {}, h('b', {}, c.app_name || '外部 AI app'), h('p', { class: 'muted' }, used)), btn), writeRow(c));
  });
  show(
    h('h1', {}, '🔌 已連接的 AI'),
    notice ? h('p', { class: 'muted', role: 'status' }, notice) : null,
    h('section', { class: 'card' }, items.length ? items : h('p', { class: 'muted' }, r.paid ? '目前沒有連接任何 AI。' : '連接其他 AI 是付費會員功能。')),
    r.paid ? urlCard() : null,
    h('a', { class: 'btn ghost', href: MEMBER }, '回會員中心'),
  );
}

async function main() {
  await loadSdk();
  await window.liff.init({ liffId: LIFF_ID });
  if (!window.liff.isLoggedIn()) return window.liff.login({ redirectUri: location.href });
  if (req.client_id && req.redirect_uri && req.code_challenge) return authorizeView();
  return listView();
}
main().catch((e) => show(fail(e?.message || '載入失敗，請關閉後再開一次。')));

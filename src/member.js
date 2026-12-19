// 會員中心 (member.html) of the Aprico OA (會員中心 has 📄 限時頁, member-pg.js). Four tabs, like the OA menu's four cards:
// 會員中心 (membership, 秘書設定, 推薦, 問題回報) / 行事曆・待辦 (?tab=records&view=calendar|notes)
// / 訊息通知 (串接). Older links (?tab=secretary…, refer, report) still land right. Every call carries the LIFF ID token; the studio function checks it and
// scopes everything to that LINE user.
import './fresh.js';
import { relogin, tokenExpired } from './relogin.js';
import { RECORD_VIEWS, secretaryTab } from './member-secretary.js';
import { groupView } from './member-group.js';
import { svView } from './member-sv.js';
import { vaultView } from './member-vault.js';
import { pgView } from './member-pg.js';
import { APRICO_BUILD_CENTER_OPEN, APRICO_STUDIO_API } from './aprico-api.js';
const LIFF_ID = '2012197506-Vmb4O5iT';
const API = APRICO_STUDIO_API;
const OA_ADD = 'https://line.me/R/ti/p/@228srwlt';
const TABS = [
  ['member', '會員中心'],
  ['records', '行事曆・待辦'],
  ['inbox', '訊息通知'],
  ['vault', '常用個人資料'],
];
// 專注訓練（知識挖礦）已下架：舊連結回會員中心。
const HIDDEN_TABS = [];
const root = document.getElementById('member');
const params = new URLSearchParams(location.search);
// Inside LIFF the query arrives in liff.state on the first load.
const state = new URLSearchParams(params.get('liff.state')?.replace(/^\?/, '') ?? '');
const q = (k) => params.get(k) ?? state.get(k);
// Older links: ?tab=secretary&view=calendar|notes|focus, ?tab=refer / report.
const OLD = { calendar: 'records', notes: 'records', focus: 'member', inbox: 'inbox' };
let tab = [...TABS, ...HIDDEN_TABS].some(([id]) => id === q('tab')) ? q('tab') : q('tab') === 'secretary' ? (OLD[q('view')] ?? 'member') : 'member';
const startView = RECORD_VIEWS.includes(q('view')) || q('view') === 'memory' ? q('view') : 'calendar';
// 會員中心's own three pages.
const MEMBER_PAGES = [['info', '👤 會員資訊'], ['secretary', '⚙️ 秘書設定'], ['sv', '🎬 短影音'], ['groups', '👥 群組'], ['pg', '📄 限時頁'], ['refer', '🎁 推薦・回報']];
let memberPage = q('tab') === 'sv' ? 'sv' : ['refer', 'report'].includes(q('tab')) ? 'refer' : q('view') === 'groups' ? 'groups' : q('view') === 'pg' ? 'pg' : q('tab') === 'secretary' && !OLD[q('view')] ? 'secretary' : 'info';
let plan = 'month';
let me = null;

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c);
  return el;
};
const panel = (...kids) => h('section', { class: 'panel' }, kids);
const row = (label, text, cls) => h('div', { class: 'row' }, h('b', {}, label), h('span', { class: 'pill ' + cls }, text));
const money = (n) => 'NT$' + Number(n).toLocaleString('en-US');

async function api(action, extra = {}) {
  // An out-of-date LINE token is renewed quietly instead of failing the call.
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
  if (window.liff) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
  });
}

// The secretary on the 我的秘書 tab: tap it (or wait) and it plays the happy expression clip.
function hero() {
  const still = h('img', { src: './mascot/secretary.png', alt: 'AI 秘書', width: '402', height: '480' });
  const clip = h('img', { class: 'clip', alt: '', hidden: '' });
  const box = h('button', { class: 'hero', type: 'button', 'aria-label': '和秘書打招呼' }, h('span', {}, still, clip));
  let timer = 0;
  box.addEventListener('click', () => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    clearTimeout(timer);
    clip.src = ''; // setting the source again restarts the animation
    clip.src = './mascot/happy.webp';
    clip.hidden = false;
    still.style.visibility = 'hidden';
    timer = setTimeout(() => ((clip.hidden = true), (still.style.visibility = '')), 4050);
  });
  return box;
}

/** 加值碼: a code from Aprico that opens free months of membership. */
function promo() {
  const input = h('input', { id: 'promo', maxlength: '40', autocomplete: 'off', autocapitalize: 'off', placeholder: '輸入加值碼' });
  const use = h('button', { class: 'btn3d ghost', type: 'submit' }, '使用');
  const note = h('p', { class: 'error' });
  const form = h('form', { class: 'promo' }, h('label', { for: 'promo' }, '有加值碼？'), h('div', { class: 'promo-row' }, input, use), note);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = input.value.trim();
    if (!code || use.disabled) return;
    use.disabled = true;
    note.textContent = '';
    try {
      const r = await api('sub_redeem', { code });
      me = await api('sec_status');
      render(`🎉 開通成功！會員到 ${r.paidUntil}。`);
    } catch (err) {
      note.textContent = err?.message || '加值碼暫時無法使用，請稍後再試。';
      use.disabled = false;
    }
  });
  return form;
}

function member() {
  const tabs = h('div', { class: 'sec-layouts mc-tabs', role: 'group', 'aria-label': '會員中心' },
    MEMBER_PAGES.map(([k, name]) =>
      h('button', { type: 'button', class: k === memberPage ? 'on' : '', 'aria-pressed': String(k === memberPage), onclick: () => (secretary.home(), k === 'pg' && pg.reset(), (memberPage = k), render()) }, name)));
  if (memberPage === 'secretary') return [tabs, ...secretary.settings()];
  if (memberPage === 'groups') return [tabs, ...groups()];
  if (memberPage === 'pg') return [tabs, ...pg()];
  if (memberPage === 'sv') return [tabs, ...shorts.view()];
  if (memberPage === 'refer') return [tabs, gift(), ...refer(), ...report()];
  return [tabs, ...memberInfo()];
}

function memberInfo() {
  const status = h('p', { class: 'error' });
  const left = me.tour
    ? '先完成五步教學（不算次數），之後送 3 天試用，再加 10 則免費訊息。'
    : me.kind === 'free' ? `免費訊息還剩 ${me.left} 則` : me.kind === 'trial' ? `試用中・今日剩 ${me.dayPct ?? me.left}%` : `今日剩 ${me.dayPct ?? me.left}%・本月剩 ${me.monthPct ?? 0}%`;
  const out = [
    hero(),
    panel(
      h('h2', {}, '我的狀態'),
      row(me.kind === 'free' || me.tour ? '秘書則數' : '秘書額度', left, me.left > 0 || me.tour ? 'ok' : 'no'),
      row('付費狀態', me.paid ? `會員${me.paidUntil ? '・到 ' + me.paidUntil : ''}` : me.trialUntil ? '試用中' : '尚未付費', me.paid ? 'ok' : me.trialUntil ? 'wait' : 'no'),
      APRICO_BUILD_CENTER_OPEN && row('GitHub 專案', me.github ? '已建立' : '尚未建立', me.github ? 'ok' : 'no'),
      APRICO_BUILD_CENTER_OPEN && row('資料庫與官方帳號', me.connected ? '已連結' : '尚未連結', me.connected ? 'ok' : 'no'),
      APRICO_BUILD_CENTER_OPEN && row('版本', me.connected ? `最新版 ${me.latestVersion}` : '建立後顯示', 'wait'),
    ),
  ];
  // 建置中心關閉時，付費會員也在這裡續訂即用版（月繳／年繳從目前到期日往後延）。
  if (!me.paid || !APRICO_BUILD_CENTER_OPEN) {
    const plans = h('div', { class: 'plans' });
    for (const k of ['month', 'year']) {
      const b = h('button', { class: 'plan' + (plan === k ? ' on' : ''), type: 'button', 'aria-pressed': String(plan === k) },
        h('span', {}, k === 'month' ? '月繳' : '年繳（多送 2 個月）'),
        h('strong', {}, money(me.prices[k])),
        me.discount < 1 && h('s', {}, '原價 ' + money(me.basePrices[k])),
      );
      b.addEventListener('click', () => ((plan = k), render()));
      plans.append(b);
    }
    const pay = h('button', { class: 'btn3d sun', type: 'button' }, '用 LINE Pay 付款');
    pay.addEventListener('click', async () => {
      pay.disabled = true;
      try {
        const r = await api('sub_create', { product: plan, returnTo: 'member' });
        if (!r.order?.paymentUrl) throw Error('無法建立付款，請稍後再試');
        location.href = r.order.paymentUrl;
      } catch (e) {
        status.textContent = e.message;
        pay.disabled = false;
      }
    });
    out.push(
      panel(
        h('h2', {}, me.paid ? '續訂皮可即用版' : '成為會員'),
        h('p', { class: 'muted' }, me.discount < 1 ? `已套用推薦折扣 ${me.discount === 0.8 ? '8' : '9'} 折。` : '推薦 3 位朋友 9 折、5 位 8 折。'),
        plans,
        pay,
        status,
        promo(),
      ),
    );
  } else if (!me.connected) { // 以下為建置中心（APRICO_BUILD_CENTER_OPEN）
    out.push(
      panel(
        h('h2', {}, '下一步：打造你的專屬秘書'),
        h('div', { class: 'steps' }, h('i', { class: 'done' }), h('i', { class: me.github ? 'done' : '' }), h('i'), h('i')),
        h('p', { class: 'muted' }, '① 付費（完成）② 放秘書的程式（GitHub）③ 開官方帳號與資料庫 ④ 自動完成。秘書和資料都在你自己的帳號裡，每一步都有教學。'),
        h('a', { class: 'btn3d', href: './build.html' }, me.github ? '繼續打造' : '打造我的專屬秘書'),
      ),
    );
  } else {
    out.push(
      panel(
        h('h2', {}, '管理'),
        h('a', { class: 'btn3d ghost', href: './build.html?update=1' }, '檢查新版本'),
        h('a', { class: 'btn3d ghost', href: './build.html?security=1' }, '帳號安全（鎖定／找回）'),
        h('a', { class: 'btn3d ghost', href: './build.html?renew=1' }, '續訂與加值'),
      ),
    );
  }
  if (APRICO_BUILD_CENTER_OPEN)
    out.push(
      panel(
        h('h2', {}, '🧭 領航者版'),
        h('p', { class: 'muted' }, '再打造一個給顧客加入的事業官方帳號，和你的 AI 秘書連動。'),
        h('a', { class: 'btn3d navigator', href: './navigator.html' }, '前往領航者建置中心'),
      ),
    );
  return out;
}

function gift() {
  const orb = h('button', { class: me.gift === 'locked' ? 'locked' : '', type: 'button', 'aria-label': '禮物光球' });
  const note = h('p', { class: 'muted' },
    me.gift === 'locked' ? '推薦 1 位朋友，就會得到一顆禮物光球：試用再加 3 天。' : me.gift === 'ready' ? '你有一顆禮物光球，點一下打開：試用再加 3 天。' : me.trialUntil ? '禮物光球已打開，試用進行中。' : '禮物光球已經打開過了。');
  orb.addEventListener('click', async () => {
    if (me.gift === 'locked') return document.getElementById('refer-code')?.scrollIntoView({ behavior: 'smooth' });
    if (me.gift !== 'ready') return;
    try {
      me = await api('sec_gift');
      render();
    } catch (e) {
      note.textContent = e.message;
    }
  });
  return panel(h('h2', {}, '🎁 禮物光球'), h('div', { class: 'gift' }, orb, note));
}

function refer() {
  const text = `我在用 Aprico AI 秘書，LINE 上直接用，跟著五步教學就會用，之後送 3 天免費試用。加好友後輸入我的會員碼 ${me.refCode}：${OA_ADD}`;
  const share = h('button', { class: 'btn3d', type: 'button' }, '分享給朋友');
  share.addEventListener('click', async () => {
    try {
      if (window.liff.isApiAvailable?.('shareTargetPicker')) await window.liff.shareTargetPicker([{ type: 'text', text }]);
      else {
        await navigator.clipboard.writeText(text);
        share.textContent = '已複製邀請訊息';
      }
    } catch {
      share.textContent = '請長按上方會員碼複製';
    }
  });
  const steps = h('div', { class: 'steps' }, [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= me.refs ? 'done' : '' })));
  return [
    panel(h('h2', { id: 'refer-code' }, '我的會員碼'), h('p', { class: 'code' }, me.refCode), h('p', { class: 'muted' }, '朋友加好友並在聊天室輸入你的會員碼，就算推薦成功。每位朋友只能登記一次。會員之間也能用會員碼串接（在選單的「訊息通知」），串接不算推薦。'), share),
    panel(
      h('h2', {}, `已推薦 ${me.refs} 位`),
      steps,
      row('1 位', '禮物光球：試用加 3 天', me.refs >= 1 ? 'ok' : 'wait'),
      row('3 位', '會員費 9 折', me.refs >= 3 ? 'ok' : 'wait'),
      row('5 位', '會員費 8 折', me.refs >= 5 ? 'ok' : 'wait'),
    ),
  ];
}

function report() {
  const ta = h('textarea', { id: 'report-text', rows: '5', maxlength: '500', placeholder: '遇到什麼問題，或希望秘書多做什麼？' });
  const status = h('p', { class: 'muted' });
  const send = h('button', { class: 'btn3d', type: 'button' }, '送出');
  send.addEventListener('click', async () => {
    if (!ta.value.trim()) return;
    send.disabled = true;
    try {
      await api('sec_report', { text: ta.value });
      ta.value = '';
      status.className = 'muted';
      status.textContent = '✅ 已收到。我們每天晚上 9 點統一整理所有回報。';
    } catch (e) {
      status.className = 'error';
      status.textContent = e.message;
    }
    send.disabled = false;
  });
  return [panel(h('h2', {}, '問題回報'), h('p', { class: 'muted' }, '每一則都會被看到。請不要在這裡填密碼或金鑰。'), ta, send, status)];
}

let secretary = null;
let groups = null;
let shorts = null;
let vault = null;
let pg = null;
function render(notice) {
  const pages = { member, records: secretary.records, inbox: secretary.inbox, focus: secretary.focus, vault: vault.view };
  root.replaceChildren(
    h('h1', {}, [...TABS, ...HIDDEN_TABS].find(([id]) => id === tab)[1]),
    ...(notice ? [h('p', { class: 'muted' }, notice)] : []),
    ...pages[tab]().filter(Boolean),
    h('nav', { class: 'tabs' }, TABS.map(([id, label]) => {
      const b = h('button', { class: id === tab ? 'on' : '', type: 'button', 'aria-current': id === tab ? 'page' : 'false' }, label, id === 'inbox' && me.inbox ? h('i', { class: 'ib-badge' }, String(me.inbox)) : null);
      b.addEventListener('click', () => (secretary.home(), tab === 'vault' && id !== 'vault' && vault.lock(), (tab = id), render(), scrollTo(0, 0)));
      return b;
    })),
  );
}

async function main() {
  await loadSdk();
  await window.liff.init({ liffId: LIFF_ID });
  if (!window.liff.isLoggedIn()) return window.liff.login({ redirectUri: location.href });
  // Back from LINE Pay: confirm the order once, then show the result on the member tab.
  let notice = '';
  if (q('pay') === 'sub' && /^[0-9a-f-]{36}$/.test(q('order') ?? '')) {
    const sv = q('tab') === 'sv';
    tab = 'member';
    try {
      const r = await api('sub_confirm', { orderId: q('order') });
      // A sandbox (test) payment charges nothing and opens no membership; say so plainly.
      notice =
        r.order?.status === 'paid'
          ? sv || r.order?.product === 'sv_extra' ? '🎉 加購完成，多 1 支短影音。' : '🎉 付款完成，歡迎成為會員！'
          : r.order?.status === 'test_paid'
            ? '這是測試環境的付款：沒有實際扣款，會員也不會開通。'
            : '付款還在確認中，稍後重新整理這一頁。';
    } catch (e) {
      notice = e.message;
    }
    history.replaceState(null, '', location.pathname + '?tab=member');
  } else if (q('pay') === 'sub-cancel') notice = '付款已取消。';
  me = await api('sec_status');
  // 串接連結 (?invite=): members land on 訊息通知 to agree; anyone else sees the membership first.
  let invite = null;
  if (/^[0-9a-f]{32}$/.test(q('invite') ?? '')) {
    try {
      const v = await api('sec_invite_view', { token: q('invite') });
      invite = { token: q('invite'), from: v.from, linked: v.linked };
      if (v.paid) tab = 'inbox';
      else ((tab = 'member'), (memberPage = 'info'), (notice = `🔗 ${v.from} 邀你串接 Aprico 秘書。串接是會員功能：加入會員後，在 5 分鐘內再點一次朋友的連結就能串接。`));
    } catch (e) {
      tab = 'inbox';
      notice = `⚠️ ${e.message}`;
    }
  }
  secretary = secretaryTab({ h, panel, api, me: () => me, render: (notice) => render(notice), invite, liffId: LIFF_ID }, startView);
  groups = groupView({ h, panel, api, me: () => me, render: () => render() });
  vault = vaultView({ h, panel, api, render: (notice) => render(notice) });
  shorts = svView({ h, panel, api, render: () => render() }, q('job'));
  // 限時頁: ?view=pg opens the list, &pg=<id> one page.
  pg = pgView({ h, panel, api, render: () => render() }, /^[1-9]\d{0,15}$/.test(q('pg') ?? '') ? Number(q('pg')) : null);
  render(notice);
}
main().catch((e) => root.replaceChildren(h('p', { class: 'error' }, e?.message || '載入失敗，請關閉後再開一次。')));

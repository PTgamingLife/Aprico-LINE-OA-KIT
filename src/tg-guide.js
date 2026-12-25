// 使用教學頁（tg.html，LIFF，程式代號 tg_）：6 張功能卡、對比、方案、進階功能。沿用會員中心的 LINE 登入，
// 只讀本人的方案和件數（studio 的 tg_guide），不用 AI、不扣額度。看到、點了哪張卡記在 tg_events（只存動作）。
import { relogin, tokenExpired } from './relogin.js';
import { APRICO_API_BASE } from './aprico-api.js';
import { TG_ADVANCED, TG_CARDS, TG_COMPARE, TG_GROUP_STEPS } from './tg-cards.js';
const LIFF_ID = '2012197506-Vmb4O5iT';
const API = `${APRICO_API_BASE}/line-oa-kit-studio`;
const MEMBER = `https://liff.line.me/${LIFF_ID}/member.html`;
const CHAT = 'https://line.me/R/oaMessage/%40228srwlt/?';
const TAG = { free: '免費', trial: '試用・會員', member: '會員' };
const root = document.getElementById('tg');

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c);
  return el;
};
const toastEl = document.getElementById('tg_toast');
let toastTimer;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 3200);
}

async function api(action, extra = {}) {
  if (tokenExpired(window.liff) && relogin(window.liff)) return new Promise(() => {});
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: action === 'tg_event', // 按了「現在試」就關頁，也要記得到
    body: JSON.stringify({ action, idToken: window.liff.getIDToken(), ...extra }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && relogin(window.liff)) return new Promise(() => {});
  if (!res.ok) throw Error(typeof data.error === 'string' ? data.error : '暫時無法連線，請稍後再試');
  return data;
}
const log = (event, card = '') => api('tg_event', { event, card }).catch(() => {});
function loadSdk() {
  if (window.liff) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
    s.onload = resolve;
    s.onerror = () => reject(Error('載入失敗，請關閉後再開一次。'));
    document.head.append(s);
  });
}

/** 把範例句送進聊天室並關頁；沒有傳訊息的權限就打開聊天室、句子先幫你填好；不在 LINE 裡就複製。 */
async function say(text) {
  if (window.liff.isInClient()) {
    try {
      await window.liff.sendMessages([{ type: 'text', text }]);
      return window.liff.closeWindow();
    } catch {
      location.href = CHAT + encodeURIComponent(text);
      return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('已複製，回到 LINE 貼給皮可就好');
  } catch {
    toast(`回到 LINE 跟皮可說「${text}」`);
  }
}

const tag = (need) => h('span', { class: `tg-tag ${need}` }, TAG[need]);
function cardOf(c, i, me) {
  const locked = me.kind === 'free' && c.need === 'trial';
  const steps = c.act === 'group' && h('ol', { class: 'tg-steps', hidden: '' }, TG_GROUP_STEPS.map((s) => h('li', {}, s)));
  const tap = () => {
    log('try_tap', c.id);
    if (c.act === 'say') return say(c.say);
    if (c.act === 'group') return (steps.hidden = !steps.hidden);
    if (window.liff.isInClient()) return window.liff.closeWindow();
    toast('回到 LINE 聊天室，把截圖傳給皮可');
  };
  const button = locked
    ? h('a', { class: 'tg-btn', href: `${MEMBER}?tab=member`, onclick: () => log('plan_tap', 'join') }, '成為會員就能用')
    : h('button', { class: `tg-btn${c.act === 'group' ? ' ghost' : ''}`, type: 'button', onclick: tap }, c.act === 'photo' ? '回聊天室傳截圖' : c.act === 'group' ? '看怎麼拉進群組' : '現在試');
  const quote = c.act === 'say';
  return h('article', { class: 'tg-card', 'data-id': c.id },
    h('h2', {}, `${i + 1}. ${c.t}`, tag(c.need)),
    h('p', { class: 'tg-pain' }, c.pain),
    h('div', { class: 'tg-say' }, h('span', {}, quote ? '跟皮可說' : '怎麼做'), quote ? `「${c.say}」` : c.say),
    h('p', { class: 'tg-gain' }, c.gain),
    h('p', { class: 'tg-mean' }, c.mean),
    button, steps);
}

const daysLeft = (iso) => Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 86400000));
function plan(me) {
  if (me.kind === 'member')
    return h('section', { class: 'tg-box tg-plan' }, h('h2', {}, '👑 你已是會員'), h('p', {}, '提醒、早晚整理、群組整理和下面的進階功能都能用。'), refer('推薦朋友，會員費打折'));
  return h('section', { class: 'tg-box tg-plan' },
    h('h2', {}, me.kind === 'trial' ? '試用期間，皮可幫你' : me.kind === 'new' ? '先免費試用 3 天' : '繼續讓皮可準時叫你'),
    me.kind === 'trial' && h('p', {}, '提醒了 ', h('b', {}, String(me.reminded)), ' 件事・記下 ', h('b', {}, String(me.kept)), ' 件'),
    me.kind === 'new' && h('p', {}, '回聊天室傳第一則訊息就開始，不用綁卡。'),
    h('div', { class: 'tg-price' }, `NT$${me.price}`, h('span', {}, ' / 月')),
    h('p', {}, `約每天 ${Math.round(me.price / 30)} 元，提醒照常準時送。年繳多送 2 個月，到期不自動扣款。`),
    h('p', {}, '推薦 1 位朋友，試用再多 3 天。'),
    h('a', { class: 'tg-btn', href: `${MEMBER}?tab=member`, onclick: () => log('plan_tap', 'join') }, '成為會員'),
    refer('推薦朋友，多 3 天'));
}
const refer = (label) => h('a', { class: 'tg-btn ghost', href: `${MEMBER}?tab=refer`, onclick: () => log('plan_tap', 'refer') }, label);

function advanced() {
  const opened = new Set();
  return h('section', { class: 'tg-box tg-adv' },
    h('h2', {}, '進階功能'),
    h('p', {}, '用順手之後，這些也交給皮可。點開分類看看。'),
    TG_ADVANCED.map((g) => {
      const d = h('details', {}, h('summary', {}, `${g.g}（${g.it.length}）`),
        g.it.map(([name, need, gain, how]) => h('div', { class: 'tg-item' }, h('b', {}, name), tag(need), h('p', {}, gain), h('q', {}, how))));
      d.addEventListener('toggle', () => d.open && !opened.has(g.id) && (opened.add(g.id), log('card_view', g.id)));
      return d;
    }));
}

function render(me) {
  const seen = new Set(me.seen.filter((id) => TG_CARDS.some((c) => c.id === id)));
  const bar = h('i');
  const count = h('div', { class: 'tg-seen' });
  const paint = () => {
    bar.style.width = `${(seen.size / TG_CARDS.length) * 100}%`;
    count.textContent = seen.size === TG_CARDS.length ? `${TG_CARDS.length} 張都看過了` : `已看 ${seen.size} / ${TG_CARDS.length}`;
  };
  paint();
  const cards = h('div', { class: 'tg-cards' }, TG_CARDS.map((c, i) => cardOf(c, i, me)));
  root.replaceChildren(
    h('header', { class: 'tg-head' },
      h('small', {}, '皮可 LINE 秘書・使用教學'),
      h('h1', {}, '事情交給皮可，腦袋留給重要的事'),
      h('p', {}, `${TG_CARDS.length} 件事，1 分鐘看完。`, me.kind === 'trial' && ['試用還有 ', h('b', {}, `${daysLeft(me.trialUntil)} 天`), '。']),
      h('div', { class: 'tg-prog' }, bar), count),
    cards,
    h('section', { class: 'tg-box' }, h('h2', {}, '自己記 vs 交給皮可'),
      TG_COMPARE.map(([what, self, pico]) => h('div', { class: 'tg-row' }, h('div', {}, h('small', {}, what), self), h('div', {}, h('small', {}, '皮可'), h('b', {}, pico))))),
    plan(me),
    advanced(),
    h('p', { class: 'tg-note' }, '為了找出錯誤、改善皮可，你和皮可的私訊對話會另外記一份紀錄，3 天後自動刪除；你存的行程、待辦、備忘不受影響。群組裡有人說「皮可 加入」後，皮可會替他暫存那個群組的訊息 24 小時（他在會員中心設定的話 7 天），用來整理行程和待辦。'));
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const id = e.target.dataset.id;
      if (!seen.has(id)) log('card_view', id);
      seen.add(id);
      paint();
    }
  }, { threshold: 0.6 });
  for (const el of cards.children) io.observe(el);
}

async function main() {
  await loadSdk();
  await window.liff.init({ liffId: LIFF_ID });
  if (!window.liff.isLoggedIn()) return window.liff.login({ redirectUri: location.href });
  const me = await api('tg_guide');
  log('open');
  render(me);
}
main().catch((e) => root.replaceChildren(h('p', { class: 'tg-load', role: 'alert' }, e?.message || '載入失敗，請關閉後再開一次。')));

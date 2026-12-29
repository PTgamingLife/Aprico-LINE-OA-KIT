// 單字網頁（vocab.html，LIFF，程式代號 lm_vocab_）：一晚五張卡左右滑，點「單字」「例句」直接在頁面播。
// 沿用會員中心的 LINE 登入；資料來自 studio 的 lm_vocab_page（只給本人收過的字，圖和聲音的網址 1 小時有效）。
import './fresh.js';
import { APRICO_API_BASE } from './aprico-api.js';
import { lmvPlayer } from './lm-vocab-player.js';
import { relogin, tokenExpired } from './relogin.js';

const LIFF_ID = '2012197506-Vmb4O5iT';
const API = `${APRICO_API_BASE}/line-oa-kit-studio`;
const MEMBER = `https://liff.line.me/${LIFF_ID}/member.html`;
/** 網址 1 小時有效；快到了就在回到這一頁時先換新的。 */
const FRESH_MS = 50 * 60 * 1000;
const root = document.getElementById('lmv');

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((c) => c != null && c !== false && c !== ''));
  return el;
};
const btn = (label, onclick, cls = '', attrs = {}) => h('button', { type: 'button', class: `lmv-btn ${cls}`.trim(), onclick, ...attrs }, label);

// LINE 第一次打開時，參數放在 liff.state 裡。
const params = new URLSearchParams(location.search);
const state = new URLSearchParams(params.get('liff.state')?.replace(/^[^?]*\??/, '') ?? '');
const arg = (k) => params.get(k) ?? state.get(k);
const want = { set: Number(arg('set')) || undefined, word: arg('w') || undefined };

async function load() {
  if (tokenExpired(window.liff) && relogin(window.liff)) return new Promise(() => {});
  const res = await fetch(API, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'lm_vocab_page', idToken: window.liff.getIDToken(), ...want }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && relogin(window.liff)) return new Promise(() => {});
  if (!res.ok) throw Error(typeof data.error === 'string' ? data.error : '暫時無法連線，請稍後再試。');
  return data;
}
function loadSdk() {
  if (window.liff) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
    s.onload = resolve;
    s.onerror = () => (s.remove(), reject(Error('載入失敗，請檢查網路。')));
    document.head.append(s);
  });
}
/** 回聊天室：在 LINE 裡就關掉這一頁。 */
const leave = () => (window.liff?.isInClient?.() ? window.liff.closeWindow() : (location.href = 'https://line.me/R/oaMessage/%40228srwlt/'));

const note = (title, text, ...actions) => root.replaceChildren(h('section', { class: 'lmv-note', role: 'status' }, h('h1', {}, title), h('p', {}, text), actions));

function render({ set, credit }) {
  if (!set)
    return note('還沒有單字', '回聊天室跟皮可說「開始英文」，選好難度就會收到今晚的五個字。', btn('回聊天室', leave, 'main'), h('a', { class: 'lmv-link', href: `${MEMBER}?tab=member` }, '試用中和會員都能用，看方案'));
  const n = set.words.length;
  let at = 0, aim = 0, rest = 0; // aim：正要滑過去的那一張，連按兩下「下一個」才會真的走兩張
  const [, month, day] = set.day.split('-').map(Number);

  // ---------- 發音 ----------
  const says = new Map(); // `${第幾張}:word` → 按鈕
  const err = new Map(); // 第幾張 → 那一行說明
  const sound = lmvPlayer(new Audio(), (key, st) => {
    const b = says.get(key);
    b.dataset.state = st;
    b.setAttribute('aria-pressed', String(st === 'playing'));
    err.get(Number(key.split(':')[0])).textContent = st === 'error' ? '聲音播不出來，請再按一次。' : '';
    if (st === 'error') refresh(); // 可能是網址過期，先換新的
  });
  const say = (i, kind, label) => {
    const key = `${i}:${kind}`;
    const b = btn([h('span', { class: 'lmv-ico', 'aria-hidden': 'true' }), label], () => sound.play(key, set.words[i][kind]), 'say', { 'aria-pressed': 'false', 'aria-label': `播放${label}發音` });
    says.set(key, b);
    return b;
  };

  // ---------- 卡片 ----------
  const card = (w, i) => {
    const img = h('img', { alt: `${w.w}：${w.zh}`, src: w.image || false, draggable: 'false', decoding: 'async' });
    const again = btn('圖沒有載入，再試一次', async () => ((again.disabled = true), await refresh(), (again.disabled = false), show()), 'again');
    const show = () => ((again.hidden = true), (img.hidden = false), (img.src = set.words[i].image || 'data:,'));
    img.addEventListener('error', () => ((img.hidden = true), (again.hidden = false)));
    again.hidden = !!w.image;
    img.hidden = !w.image;
    const tip = h('p', { class: 'lmv-err', role: 'alert' });
    err.set(i, tip);
    return h('article', { class: 'lmv-card', 'aria-label': `第 ${i + 1} 個字，共 ${n} 個` },
      h('div', { class: 'lmv-art' }, img, again),
      h('div', { class: 'lmv-text' },
        h('h2', { lang: 'en' }, w.w, w.review && h('span', { class: 'lmv-tag', lang: 'zh-Hant' }, '複習')),
        h('p', { class: 'lmv-zh' }, h('span', {}, w.pos), w.zh),
        h('p', { class: 'lmv-en', lang: 'en' }, w.en[0], h('b', {}, w.en[1]), w.en[2]),
        h('p', { class: 'lmv-tr' }, w.tr)),
      h('div', { class: 'lmv-says' }, say(i, 'word', '單字'), say(i, 'sentence', '例句')),
      tip);
  };
  const END = {
    tomorrow: ['五個字看完了', '明天早上考你，每題只有一次機會。'],
    now: ['五個字看完了', '今天的題目還可以答，回聊天室按「開始作答」。'],
    none: ['五個字看完了', '想再聽一次，隨時打開這一頁就好。'],
  }[set.next] ?? ['五個字看完了', ''];
  const end = h('article', { class: 'lmv-card lmv-end', 'aria-label': '看完了' },
    h('div', { class: 'lmv-done', 'aria-hidden': 'true' }, '✓'), h('h2', {}, END[0]), h('p', {}, END[1]),
    btn('回聊天室', leave, 'main'), btn('從頭再看一次', () => go(0), 'ghost'),
    h('p', { class: 'lmv-credit' }, credit, ' ', h('a', { href: 'https://www.newgeneralservicelist.com', target: '_blank', rel: 'noreferrer' }, '字表來源')));

  const cards = [...set.words.map(card), end];
  const track = h('div', { class: 'lmv-track', tabindex: '-1' }, cards);
  const count = h('span', { class: 'lmv-count', role: 'status' });
  const dots = cards.map(() => h('i'));
  const prev = btn('上一個', () => go(aim - 1), 'nav');
  const next = btn('下一個', () => go(aim + 1), 'nav');
  const paint = () => {
    count.textContent = at < n ? `${at + 1}／${n}` : '看完了';
    dots.forEach((d, i) => d.classList.toggle('on', i === at));
    cards.forEach((c, i) => (c.inert = i !== at));
    prev.disabled = at === 0;
    next.disabled = at === n;
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const go = (i, smooth = !calm) => {
    aim = Math.max(0, Math.min(n, i));
    track.scrollTo({ left: aim * track.clientWidth, behavior: smooth ? 'smooth' : 'instant' });
  };
  track.addEventListener('scroll', () => {
    clearTimeout(rest);
    rest = setTimeout(() => (aim = at), 150);
    const i = Math.max(0, Math.min(n, Math.round(track.scrollLeft / track.clientWidth)));
    if (i === at) return;
    at = i;
    sound.stop(); // 換卡就停
    paint();
  }, { passive: true });
  addEventListener('resize', () => go(at, false));

  root.replaceChildren(
    h('header', { class: 'lmv-head' }, h('h1', {}, set.tonight ? '今晚的五個字' : `${month} 月 ${day} 日的五個字`), count),
    track,
    h('nav', { class: 'lmv-nav', 'aria-label': '換單字' }, prev, h('div', { class: 'lmv-dots', 'aria-hidden': 'true' }, dots), next));
  paint();
  const from = set.words.findIndex((w) => w.w === want.word);
  if (from > 0) go(from, false);

  // ---------- 換新網址 ----------
  let got = Date.now(), busy = null;
  function refresh() {
    busy ??= load().then((d) => {
      if (d.set?.id !== set.id) return;
      d.set.words.forEach((w, i) => Object.assign(set.words[i], { image: w.image, word: w.word, sentence: w.sentence }));
      got = Date.now();
    }).catch(() => {}).finally(() => (busy = null));
    return busy;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sound.stop();
    else if (Date.now() - got > FRESH_MS) refresh();
  });
}

async function main() {
  try {
    await loadSdk();
    await window.liff.init({ liffId: LIFF_ID });
    if (!window.liff.isLoggedIn()) return window.liff.login({ redirectUri: location.href });
    render(await load());
  } catch (e) {
    note('打不開單字', e instanceof TypeError ? '連不上網路，請檢查後再試。' : e?.message || '請稍後再試。', btn('再試一次', () => ((root.innerHTML = '<p class="lmv-note" role="status">載入中…</p>'), main()), 'main'), btn('回聊天室', leave, 'ghost'));
  }
}
main();

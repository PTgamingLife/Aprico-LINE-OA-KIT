// 7 天挑戰圖表頁（challenge.html）：按 LINE 推播的「接受」「確認」後跳來這裡。
// 網址 #lmb_v=<看板 token> 只讀一次就存進 sessionStorage，再把網址清乾淨，轉傳網址也不會帶出 token。
// 每 10 秒（畫面在前景時）向 lm-challenge ?a=board 讀一次，切回來時馬上讀；有變動的格子會閃一下。
// 名字、目標等文字一律用 textContent，不當 HTML。
import { lmbModel, lmbChanged, lmbNum } from './challenge-board-model.js';

const LMB_API = 'https://pcqdwmxlsvfsaofmzcrx.supabase.co/functions/v1/lm-challenge';
const LMB_POLL_MS = 10_000;
const LMB_KEY = 'lmb_v';
const LMB_SVG = 'http://www.w3.org/2000/svg';
const LMB_ROLE = { owner: '發起人', partner: '一起挑戰', supervisor: '監督者' };

const lmbRoot = document.getElementById('lmb');
let lmbLast = null;
let lmbTimer = 0;
let lmbStopped = false;

function lmbEl(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.setAttribute('style', v);
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}

function lmbSvg(tag, attrs = {}, text) {
  const e = document.createElementNS(LMB_SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text != null) e.textContent = String(text);
  return e;
}

/** 讀網址 # 裡的 token，存起來後把網址清掉。 */
function lmbReadHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const v = h.get('lmb_v');
  const note = { ok: h.get('lmb_ok'), day: Number(h.get('lmb_day')) || null };
  if (v && /^[0-9a-f]{48}$/.test(v)) {
    try { sessionStorage.setItem(LMB_KEY, v); } catch { /* 無痕模式：只放在記憶體 */ }
    history.replaceState(null, '', location.pathname);
    return { view: v, note };
  }
  let saved = null;
  try { saved = sessionStorage.getItem(LMB_KEY); } catch { /* ignore */ }
  return { view: saved && /^[0-9a-f]{48}$/.test(saved) ? saved : null, note: { ok: null, day: null } };
}

function lmbBanner(note) {
  if (note.ok === 'confirm') return `✅ 已確認第 ${note.day ?? ''} 天，下面是大家的進度`;
  if (note.ok === 'accept') return '🎉 已加入挑戰，下面是大家的進度';
  if (note.ok === 'already') return '這天已經確認過了，下面是大家的進度';
  return '';
}

// ---------- 折線圖：我、全組平均、目標線 ----------
function lmbLineChart(m, changed) {
  const W = 340, H = 210, L = 34, R = 12, T = 18, B = 30;
  const x = (d) => L + ((d - 1) * (W - L - R)) / Math.max(1, m.days - 1);
  const y = (v) => T + (H - T - B) * (1 - v / m.yMax);
  const svg = lmbSvg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'lmb-chart', role: 'img', 'aria-label': `每天的${m.metric}` });
  if (m.dayNo >= 1) {
    const bw = (W - L - R) / Math.max(1, m.days - 1);
    svg.append(lmbSvg('rect', { x: x(m.dayNo) - bw / 2, y: T - 6, width: bw, height: H - T - B + 6, class: 'lmb-today' }));
  }
  for (const f of [0, 0.5, 1]) {
    const v = m.yMax * f;
    svg.append(lmbSvg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'lmb-grid' }));
    svg.append(lmbSvg('text', { x: L - 6, y: y(v) + 4, class: 'lmb-axis', 'text-anchor': 'end' }, lmbNum(v)));
  }
  for (let d = 1; d <= m.days; d++)
    svg.append(lmbSvg('text', { x: x(d), y: H - 10, class: `lmb-axis${d === m.dayNo ? ' lmb-axis-now' : ''}`, 'text-anchor': 'middle' }, d));
  if (m.target > 0) {
    svg.append(lmbSvg('line', { x1: L, x2: W - R, y1: y(m.target), y2: y(m.target), class: 'lmb-target' }));
    svg.append(lmbSvg('text', { x: W - R, y: y(m.target) - 5, class: 'lmb-target-label', 'text-anchor': 'end' }, `目標 ${lmbNum(m.target)}`));
  }
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const avgPts = m.avg.map((v, i) => (v == null ? null : [x(i + 1), y(v)])).filter(Boolean);
  if (avgPts.length > 1) svg.append(lmbSvg('path', { d: path(avgPts), class: 'lmb-avg' }));
  for (const p of avgPts) svg.append(lmbSvg('circle', { cx: p[0], cy: p[1], r: 3, class: 'lmb-avg-dot' }));
  if (m.me) {
    const mine = m.me.cells.filter((c) => c.value != null);
    const pts = mine.map((c) => [x(c.day), y(c.value)]);
    if (pts.length > 1) svg.append(lmbSvg('path', { d: path(pts), class: 'lmb-me' }));
    mine.forEach((c, i) => {
      const flash = changed.has(`${m.me.label}:${c.day}`) ? ' lmb-pop' : '';
      svg.append(lmbSvg('circle', { cx: pts[i][0], cy: pts[i][1], r: 5.5, class: `lmb-me-dot ${c.confirmed ? 'is-ok' : 'is-wait'}${flash}` }));
      svg.append(lmbSvg('text', { x: pts[i][0], y: pts[i][1] - 10, class: 'lmb-val', 'text-anchor': 'middle' }, lmbNum(c.value)));
    });
  }
  return svg;
}

function lmbLegend(m) {
  const item = (cls, label) => lmbEl('span', { class: 'lmb-key' }, lmbEl('i', { class: cls }), label);
  return lmbEl('div', { class: 'lmb-legend' },
    m.me ? item('k-me', '我') : null,
    item('k-avg', '全組平均'),
    m.target > 0 ? item('k-target', '目標') : null,
    m.me ? item('k-wait', m.solo ? '沒做到' : m.ended ? '沒確認' : '等確認') : null);
}

// ---------- 每人 7 格 ----------
function lmbGrid(m, changed) {
  const head = lmbEl('div', { class: 'lmb-row lmb-row-head' }, lmbEl('span', { class: 'lmb-name' }, ''),
    ...m.rows[0]?.cells.map((c) => lmbEl('span', { class: `lmb-dh${c.day === m.dayNo ? ' is-now' : ''}` }, String(c.day))) ?? []);
  const rows = m.rows.map((r) => lmbEl('div', { class: `lmb-row${r.me ? ' is-me' : ''}` },
    lmbEl('span', { class: 'lmb-name', title: LMB_ROLE[r.role] ?? '' }, r.label),
    ...r.cells.map((c) => {
      const flash = changed.has(`${r.label}:${c.day}`) ? ' lmb-pop' : '';
      const style = c.value != null ? `--lmb-a:${(0.18 + 0.82 * c.achieve).toFixed(2)}` : '';
      const label = c.state === 'missed' ? '・' : c.value != null ? lmbNum(c.value) : '';
      return lmbEl('span', { class: `lmb-cell s-${c.state}${flash}`, style, 'aria-label': `第 ${c.day} 天 ${label || '沒有紀錄'}${c.state === 'pending' ? (m.solo ? '（沒做到）' : m.ended ? '（沒確認）' : '（等確認）') : ''}` }, label);
    })));
  return lmbEl('div', { class: 'lmb-grid' }, head, ...rows);
}

// ---------- 確認天數排行 ----------
function lmbRanking(m) {
  return lmbEl('div', { class: 'lmb-rank' }, ...m.ranking.map((r, i) =>
    lmbEl('div', { class: `lmb-rank-row${r.me ? ' is-me' : ''}` },
      lmbEl('span', { class: 'lmb-rank-no' }, String(i + 1)),
      lmbEl('span', { class: 'lmb-name' }, r.label),
      lmbEl('span', { class: 'lmb-bar' }, lmbEl('i', { style: `width:${((r.confirmedDays / m.days) * 100).toFixed(1)}%` })),
      lmbEl('span', { class: 'lmb-rank-n' }, `${r.confirmedDays}/${m.days}`))));
}

// ---------- 提早結束：目前分數 ----------
function lmbScores(m) {
  const top = Math.max(100, ...m.scores.map((r) => r.score));
  return lmbEl('div', { class: 'lmb-rank' }, ...m.scores.map((r, i) =>
    lmbEl('div', { class: `lmb-score-row${r.me ? ' is-me' : ''}` },
      lmbEl('span', { class: 'lmb-rank-no' }, String(i + 1)),
      lmbEl('span', { class: 'lmb-name' }, r.label),
      lmbEl('span', { class: 'lmb-bar' }, lmbEl('i', { style: `width:${((r.score / top) * 100).toFixed(1)}%` })),
      lmbEl('span', { class: 'lmb-score-n' }, `${lmbNum(r.score)} 分`),
      lmbEl('span', { class: 'lmb-score-sub' }, `做到 ${r.confirmedDays} 天${!m.solo && r.waitDays ? `，另有 ${r.waitDays} 天沒確認，沒有算` : ''}`))));
}

function lmbStateLine(m) {
  if (m.ended) return `挑戰已結束，做到第 ${m.dayNo}/${m.days} 天`;
  if (m.status === 'pending') return m.solo ? '第 1 天還沒開始' : `等待朋友接受，第 1 天還沒開始`;
  if (m.status === 'done') return m.solo ? `第 ${m.round} 輪已結束` : `挑戰已結束`;
  return `${m.solo ? `第 ${m.round} 輪` : '進行中'}，第 ${m.dayNo}/${m.days} 天`;
}

function lmbRender(m, changed, note, stamp) {
  const banner = lmbBanner(note);
  const card = (title, ...kids) => lmbEl('section', { class: 'lmb-card' }, lmbEl('h2', {}, title), ...kids);
  lmbRoot.replaceChildren(
    // replaceChildren 會把 null 印成文字「null」：沒有橫幅（從「看圖表」打開）就不放。
    ...(banner ? [lmbEl('p', { class: 'lmb-banner' }, banner)] : []),
    lmbEl('header', { class: 'lmb-head' },
      lmbEl('p', { class: 'lmb-kicker' }, '🏁 7 天挑戰'),
      lmbEl('h1', {}, m.goal),
      lmbEl('p', { class: 'lmb-sub' }, `${lmbStateLine(m)}　每天目標 ${lmbNum(m.target)} ${m.unit}${m.direction === 'down' ? '以內' : ''}`)),
    ...(m.ended ? [card('🏆 目前分數', lmbScores(m),
      lmbEl('p', { class: 'lmb-hint' }, `一天最高 100 分，做到目標就是 100 分。${m.solo ? '' : '只算朋友確認過的打卡。'}`))] : []),
    card(`📈 每天的${m.metric || '數字'}`, lmbLineChart(m, changed), lmbLegend(m)),
    card('🗓️ 每個人的 7 天', lmbGrid(m, changed),
      lmbEl('p', { class: 'lmb-hint' }, m.solo ? '顏色越深越接近目標。實心＝有做，虛線框＝沒做到，・＝那天沒打卡。' : `顏色越深越接近目標。實心＝已確認，虛線框＝${m.ended ? '沒確認' : '等確認'}，・＝那天沒打卡。`)),
    card(m.solo ? '🏅 有做的天數' : '🏅 已確認天數', lmbRanking(m)),
    lmbEl('p', { class: 'lmb-foot', id: 'lmb-foot', 'data-t': lmbTime() }, stamp),
  );
}

function lmbMessage(text) {
  lmbRoot.replaceChildren(lmbEl('section', { class: 'lmb-card lmb-msg' }, lmbEl('p', {}, text),
    lmbEl('p', { class: 'lmb-hint' }, '回到 LINE 打「我的挑戰」也可以看進度。')));
}

const lmbTime = () => new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

async function lmbLoad(view, note) {
  if (lmbStopped) return;
  try {
    const res = await fetch(`${LMB_API}?a=board&v=${view}`, { cache: 'no-store' });
    const data = await res.json().catch(() => null);
    if (data?.error === 'link_invalid' || data?.error === 'challenge_closed') {
      lmbStopped = true;
      lmbMessage(data.error === 'challenge_closed' ? '這個挑戰已經取消了。' : '這個圖表連結已經過期了。');
      return;
    }
    if (!res.ok || !data?.lmb_challenge) throw new Error('bad');
    const m = lmbModel(data);
    // 提早結束的不會再變，畫完就不用一直讀。
    if (m.ended) lmbStopped = true;
    const changed = lmbChanged(lmbLast, m);
    lmbLast = m;
    lmbRender(m, changed, note, m.ended ? '這是結束時的分數，不會再變' : `每 10 秒自動更新　最後更新 ${lmbTime()}`);
  } catch {
    if (!lmbLast) lmbMessage('暫時讀不到資料，稍後會自動再試。');
    else {
      const foot = document.getElementById('lmb-foot');
      if (foot) foot.textContent = `連線不穩，稍後自動再試（上次更新 ${foot.dataset.t ?? ''}）`;
    }
  }
}

function lmbStart() {
  const { view, note } = lmbReadHash();
  if (!view) {
    lmbMessage('這個頁面要從 LINE 挑戰通知的按鈕打開。');
    return;
  }
  const tick = () => {
    clearTimeout(lmbTimer);
    if (document.visibilityState === 'visible') lmbLoad(view, note);
    if (!lmbStopped) lmbTimer = setTimeout(tick, LMB_POLL_MS);
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
  tick();
}

lmbStart();

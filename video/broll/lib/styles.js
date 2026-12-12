// styles.js — broll 的風格預設與各風格專用的畫法。
// 頁面載入: import { STYLES, paintBg, ... } from '/lib/styles.js'
// 設計概念參考了 lemo-opuscar 的風格分類(瑞士排版、白板講解、數據敘事),
// 程式與文字皆為重新撰寫,並改成適合直式 2–5 秒 b-roll 的版本。
import { clamp, lerp, mulberry } from './broll.js';

// cubic-bezier 緩動 (與 CSS 相同定義)
export function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const fx = (t) => ((ax * t + bx) * t + cx) * t;
  const fy = (t) => ((ay * t + by) * t + cy) * t;
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (p) => {
    p = clamp(p);
    let t = p;
    for (let i = 0; i < 8; i++) {
      const e = fx(t) - p;
      if (Math.abs(e) < 1e-5) break;
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t = clamp(t - e / d);
    }
    return fy(t);
  };
}
// 精準、不回彈的「卡位」緩動: 瑞士排版用
export const snap = bezier(0.7, 0, 0.2, 1);
// 手的速度: 慢-快-慢
export const hand = (p) => { p = clamp(p); return p - Math.sin(2 * Math.PI * p) / (2 * Math.PI) * 0.7; };

const CJK = '"Microsoft JhengHei", "Noto Sans TC", "PingFang TC"';

export const STYLES = {
  // 深底亮字: 最通用,疊在任何口播前後都清楚
  dark: {
    id: 'dark', name: '深底亮字',
    bg: '#0E0F13', fg: '#F5F2EA', accent: '#FFD23F', dim: 'rgba(245,242,234,.55)',
    font: (w, s) => `${w} ${s}px ${CJK}, sans-serif`,
    align: 'center',
    rules: '置中。元素淡入加上移,強調元素可輕微回彈。一個強調色。',
  },
  // 瑞士排版: 網格、靠左、黑字加一個訊號色、動作精準不回彈
  swiss: {
    id: 'swiss', name: '瑞士排版',
    bg: '#ECEAE4', fg: '#121212', accent: '#E4002B', dim: '#8B8A85', grid: 'rgba(18,18,18,.07)',
    font: (w, s) => `${w} ${s}px "Segoe UI", "Arial", ${CJK}, sans-serif`,
    align: 'left',
    rules: '全部靠左、對齊網格。進場只用遮罩升起或擦入,不用淡入、不回彈、不旋轉。只有一個元素可以用訊號色。巨大數字配極小註解。出場用紙色擦除。',
  },
  // 白板手寫: 筆畫一筆一筆畫出來,最多三個筆色
  whiteboard: {
    id: 'whiteboard', name: '白板手寫',
    bg: '#F3F2EE', fg: '#22252B', accent: '#E0703F', second: '#2B5FB8', dim: 'rgba(34,37,43,.45)',
    font: (w, s) => `${w} ${s}px "Segoe Print", "DFKai-SB", "KaiTi", ${CJK}, cursive`,
    align: 'center',
    rules: '字用由左到右的書寫擦入,線條、圈、箭頭、刪除線都用手繪筆畫逐步畫出。深色寫內容、藍色寫標籤與流程、橘色只圈重點。不畫手。',
  },
  // 數據紙感: 米色紙、墨色圖表、紅藍鉛筆註記
  paper: {
    id: 'paper', name: '數據紙感',
    bg: '#F4EDDC', fg: '#2A2521', accent: '#C73A3A', second: '#2F5FA8', dim: '#A79E8C',
    font: (w, s) => `${w} ${s}px "Georgia", "PMingLiU", "MingLiU", ${CJK}, serif`,
    mono: (w, s) => `${w} ${s}px "Consolas", "Courier New", monospace`,
    hand: (w, s) => `${w} ${s}px "Segoe Print", "DFKai-SB", "KaiTi", cursive`,
    align: 'left',
    rules: '一張圖只講一件事。圖表元素一個一個落下或長出來。顏色只代表數值或重點,其餘都是墨色。手寫註記用藍色、警示用紅色。數字必須是使用者提供的真實數據。',
  },
};

// 依 style.json 取得風格: { "style": "swiss", "accent": "#0057FF" } → 覆寫預設顏色
export function pick(cfg = {}) {
  const base = STYLES[cfg.style] || STYLES.dark;
  const over = {};
  for (const k of ['bg', 'fg', 'accent', 'second', 'dim']) if (cfg[k]) over[k] = cfg[k];
  return { ...base, ...over };
}

// 背景。透明模式 (--alpha) 不要呼叫。
export function paintBg(ctx, st, W, H) {
  const u = W / 1080;
  ctx.save();
  ctx.fillStyle = st.bg; ctx.fillRect(0, 0, W, H);
  if (st.id === 'swiss') {
    const m = 86 * u, cols = 6, g = (W - 2 * m) / cols;
    ctx.fillStyle = st.grid;
    for (let i = 0; i <= cols; i++) ctx.fillRect(Math.round(m + i * g), 0, Math.max(1, 1.5 * u), H);
  } else if (st.id === 'whiteboard') {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.45, 'rgba(255,255,255,0)');
    g.addColorStop(0.62, 'rgba(255,255,255,.75)'); g.addColorStop(0.8, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else if (st.id === 'paper') {
    ctx.fillStyle = 'rgba(42,37,33,.13)';
    const s = 54 * u;
    for (let y = s / 2; y < H; y += s) for (let x = s / 2; x < W; x += s) ctx.fillRect(x, y, 2.5 * u, 2.5 * u);
  }
  ctx.restore();
}

// 文字從基線下方的遮罩裡升起 (瑞士排版)。y 是基線。
export function riseText(ctx, text, x, y, size, p) {
  if (p <= 0) return;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.beginPath(); ctx.rect(-1e5, y - size * 1.08, 2e5, size * 1.36); ctx.clip();
  ctx.fillText(text, x, y + (1 - clamp(p)) * size * 1.3);
  ctx.restore();
}

// 文字由左到右擦入 (手寫感)。y 是基線;依目前的 ctx.textAlign 計算左緣。
export function wipeText(ctx, text, x, y, size, p) {
  if (p <= 0) return;
  const w = ctx.measureText(text).width;
  const x0 = ctx.textAlign === 'center' ? x - w / 2 : ctx.textAlign === 'right' ? x - w : x;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.beginPath(); ctx.rect(x0 - size * 0.1, y - size * 1.2, (w + size * 0.2) * clamp(p), size * 1.7); ctx.clip();
  ctx.fillText(text, x, y);
  ctx.restore();
}

// 把折線變成有手抖的筆跡。pts = [[x,y], ...]
export function handPath(pts, { seed = 1, wobble = 3, step = 12 } = {}) {
  const rnd = mulberry(seed);
  const ph1 = rnd() * 6.283, ph2 = rnd() * 6.283, f1 = 0.006 + rnd() * 0.004, f2 = 0.03 + rnd() * 0.02;
  const out = [];
  let dist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1e-6;
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    const n = Math.max(1, Math.ceil(len / step));
    const last = i === pts.length - 2;
    for (let j = 0; j < n + (last ? 1 : 0); j++) {
      const s = j / n, d = dist + s * len;
      const off = wobble * (Math.sin(d * f1 + ph1) + 0.35 * Math.sin(d * f2 + ph2));
      out.push([lerp(x0, x1, s) + nx * off, lerp(y0, y1, s) + ny * off]);
    }
    dist += len;
  }
  return out;
}

// 畫出筆跡的前 p (0→1)。multiply 讓重疊處變深,像真的麥克筆。
export function stroke(ctx, path, p, { color = '#222', width = 8, multiply = true } = {}) {
  p = clamp(p);
  if (p <= 0 || path.length < 2) return;
  const n = (path.length - 1) * p, k = Math.floor(n), f = n - k;
  ctx.save();
  if (multiply) ctx.globalCompositeOperation = 'multiply';
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(path[0][0], path[0][1]);
  for (let i = 1; i <= k; i++) ctx.lineTo(path[i][0], path[i][1]);
  if (k < path.length - 1) ctx.lineTo(lerp(path[k][0], path[k + 1][0], f), lerp(path[k][1], path[k + 1][1], f));
  ctx.stroke();
  ctx.restore();
}

export function handLine(ctx, x0, y0, x1, y1, p, o = {}) {
  stroke(ctx, handPath([[x0, y0], [x1, y1]], o), hand(p), o);
}

// 手繪橢圓: 從斜角起筆,畫超過一圈一點點,不完全閉合
export function handCircle(ctx, cx, cy, rx, ry, p, o = {}) {
  const pts = [], a0 = -2.3, turns = 1.07, N = 72;
  for (let i = 0; i <= N; i++) {
    const s = i / N, a = a0 + s * turns * Math.PI * 2, r = 1 + 0.05 * s;
    pts.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]);
  }
  stroke(ctx, handPath(pts, { wobble: 2, ...o }), hand(p), o);
}

// 手繪箭頭: 前 75% 畫箭身,後 25% 畫箭頭兩筆
export function handArrow(ctx, x0, y0, x1, y1, p, o = {}) {
  const head = o.head || (o.width || 8) * 5;
  stroke(ctx, handPath([[x0, y0], [x1, y1]], o), hand(clamp(p / 0.75)), o);
  const a = Math.atan2(y1 - y0, x1 - x0), q = clamp((p - 0.75) / 0.25);
  for (const s of [-1, 1]) {
    const b = a + Math.PI + s * 0.5;
    stroke(ctx, handPath([[x1, y1], [x1 + Math.cos(b) * head, y1 + Math.sin(b) * head]], { ...o, wobble: 1 }), q, o);
  }
}

// 出場: 用紙色從左擦掉整個畫面 (透明模式則擦成透明)
export function wipeOut(ctx, st, W, H, p, alpha = false) {
  if (p <= 0) return;
  ctx.save();
  if (alpha) ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = alpha ? '#000' : st.bg;
  ctx.fillRect(0, 0, W * clamp(p), H);
  ctx.restore();
}

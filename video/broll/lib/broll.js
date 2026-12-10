// broll.js — b-roll 圖卡共用工具。頁面用 <script type="module"> 載入: import * as B from '/lib/broll.js'
// 全部是純函數: 同一個 t 永遠畫出同一張圖。不要用 Date.now() 或沒有種子的 Math.random()。

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, p) => a + (b - a) * p;

// 時間 t 在 [t0, t1] 之間的進度 0→1
export const seg = (t, t0, t1) => clamp((t - t0) / (t1 - t0));

export const ease = {
  linear: (p) => p,
  out: (p) => 1 - Math.pow(1 - p, 3),
  in: (p) => p * p * p,
  inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  outBack: (p) => 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2),
  outExpo: (p) => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p)),
};

// 進場 → 停留 → 出場 的 0→1→0 包絡線。出場預設在片尾前 out 秒開始。
export function envelope(t, dur, { inAt = 0, inDur = 0.5, outDur = 0.4 } = {}) {
  const a = ease.out(seg(t, inAt, inAt + inDur));
  const b = 1 - ease.in(seg(t, dur - outDur, dur));
  return a * b;
}

// 有種子的亂數
export function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// 建立全螢幕 canvas。回傳 { cv, ctx, W, H, alpha }
// alpha=true 時 (render.mjs --alpha) 不要畫背景,讓畫面透明。
export function stage() {
  const W = innerWidth, H = innerHeight;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  cv.style.cssText = 'position:fixed;inset:0;display:block';
  document.body.style.cssText = 'margin:0;overflow:hidden;background:transparent';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  const alpha = new URLSearchParams(location.search).has('alpha');
  return { cv, ctx, W, H, alpha };
}

// 9:16 安全區: 上方留給帳號/標題,下方留給說明文字與按鈕,右側留給互動按鈕。
export function safe(W, H) {
  const portrait = H > W;
  const top = portrait ? H * 0.12 : H * 0.08;
  const bottom = portrait ? H * 0.22 : H * 0.1;
  const side = W * 0.08;
  return { x: side, y: top, w: W - side * 2, h: H - top - bottom, cx: W / 2, cy: top + (H - top - bottom) / 2 };
}

// 文字換行。中日韓逐字斷行,英數以單字為單位。回傳行陣列。
export function wrap(ctx, text, maxW) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    const tokens = para.match(/[A-Za-z0-9%$.,+\-']+\s*|\s+|[^\sA-Za-z0-9]/g) || [];
    let line = '';
    for (const tk of tokens) {
      if (line && ctx.measureText(line + tk).width > maxW) { lines.push(line.trimEnd()); line = tk.trimStart(); }
      else line += tk;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

// 找出能讓文字塞進 maxW × maxH 的最大字級 (在 [min, max] 之間)
export function fit(ctx, text, maxW, maxH, { max = 160, min = 44, font = (s) => `900 ${s}px sans-serif`, lh = 1.25 } = {}) {
  for (let s = max; s >= min; s -= 4) {
    ctx.font = font(s);
    const lines = wrap(ctx, text, maxW);
    if (lines.length * s * lh <= maxH && lines.every((l) => ctx.measureText(l).width <= maxW)) {
      return { size: s, lines: balance(ctx, text, maxW, lines) };
    }
  }
  ctx.font = font(min);
  return { size: min, lines: wrap(ctx, text, maxW) };
}

// 多行時把每行長度拉平,避免最後一行只剩一兩個字
function balance(ctx, text, maxW, lines) {
  if (lines.length < 2) return lines;
  let best = lines;
  for (let w = maxW * 0.95; w > maxW * 0.4; w -= maxW * 0.05) {
    const l = wrap(ctx, text, w);
    if (l.length !== lines.length) break;
    best = l;
  }
  return best;
}

// 數字跳動: 0→value,帶千分位
export function count(value, p, decimals = 0) {
  const v = value * ease.outExpo(clamp(p));
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

// 圓角矩形路徑
export function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 等字型載入完再開始 (頁面結尾呼叫: await B.ready(); window.READY = true)
export async function ready() {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
}

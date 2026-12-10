// brushtext.js — 毛筆字: 文字不是用字型「印」上去,而是照筆順一筆一筆「寫」出來。
//   漢字   筆順與每一筆的外形來自 hanzi-writer-data (node_modules,Arphic Public License);
//          每一筆沿著自己的中心線上墨: 起筆濃、行筆漸淡、長筆的後段拉出飛白,筆畫交疊處墨色加深。
//   數字   0-9 與 % . , + - × / : 是這裡自己定義的筆畫中心線,直接用 media.js 的毛筆引擎寫。
//   其他   (英文字母、標點、資料庫沒有的字) 退回字型,輪到它時淡入。
// 做法「字型只當骨架,筆畫由筆刷引擎照筆順寫」的概念參考 lemo-opuscar 的水墨風格說明,程式為重新撰寫。
// 用法: 風格的 reveal 設成 'write' (presets.js),cards.js 會在開始前呼叫 preload(),之後所有文字都走 write()。
import { clamp } from './broll.js';
import { hsh, noise1, LINE, use } from './media.js';

let ENV = null;   // cards.js 傳給 media.js 的同一份環境 ({ ctx, W, H, A, u, st, MUL }),烘字時要暫時把畫筆導到快取畫布
export function env(e) { ENV = e; }

const HAN = /\p{Script=Han}/u;
const DATA = new Map();   // 字 → { strokes: [{ path, m, L, a, b }] } | null
const GAP = 160;          // 兩筆之間提筆的停頓 (以字格 1024 為單位的等效長度)

const plen = (m) => { let L = 0; for (let i = 1; i < m.length; i++) L += Math.hypot(m[i][0] - m[i - 1][0], m[i][1] - m[i - 1][1]); return L; };
// 把一組筆畫依長度排進 0→1 的時間軸: 每一筆得到自己的起訖 a、b
function schedule(strokes) {
  const tot = strokes.reduce((s, k) => s + k.L + GAP, 0); let acc = 0;
  for (const k of strokes) { k.a = acc / tot; k.b = (acc + k.L + GAP * 0.35) / tot; acc += k.L + GAP; }
  return strokes;
}

// 開始前把要用到的漢字筆順讀進來 (render.mjs 的 /hanzi/ 路徑)。讀不到的字之後會退回字型
export async function preload(text) {
  const chars = [...new Set([...String(text)].filter((c) => HAN.test(c) && !DATA.has(c)))];
  await Promise.all(chars.map(async (ch) => {
    let d = null;
    try { const r = await fetch(`/hanzi/${encodeURIComponent(ch)}.json`); if (r.ok) d = await r.json(); } catch { /* 沒有資料 */ }
    DATA.set(ch, d && Array.isArray(d.strokes) && Array.isArray(d.medians)
      ? { strokes: schedule(d.strokes.map((s, i) => ({ path: new Path2D(s), m: d.medians[i] || [], L: plen(d.medians[i] || []) }))) }
      : null);
  }));
}

// 中心線等距取樣,附法線與沿線位置 t
function sample(m, step) {
  const out = []; const L = plen(m); if (L < 1) return out;
  let acc = 0;
  for (let i = 1; i < m.length; i++) {
    const a = m[i - 1], b = m[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) continue;
    const n = Math.max(1, Math.round(l / step));
    for (let j = i === 1 ? 0 : 1; j <= n; j++) { const f = j / n; out.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, nx: -(b[1] - a[1]) / l, ny: (b[0] - a[0]) / l, t: (acc + l * f) / L }); }
    acc += l;
  }
  return out;
}
function upTo(m, q) {
  if (q >= 1) return m; const L = plen(m); let d = L * q; const out = [m[0]];
  for (let i = 1; i < m.length; i++) {
    const l = Math.hypot(m[i][0] - m[i - 1][0], m[i][1] - m[i - 1][1]);
    if (d >= l) { out.push(m[i]); d -= l; } else { const f = l ? d / l : 0; out.push([m[i - 1][0] + (m[i][0] - m[i - 1][0]) * f, m[i - 1][1] + (m[i][1] - m[i - 1][1]) * f]); break; }
  }
  return out;
}

// ── 漢字: 寫好的整個字先畫進快取 (sharp = 筆畫本身, halo = 滲進紙裡的墨暈) ──
const CACHE = new Map();
const mk = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
const BASE = 0.879;   // 基線在字格中的高度 (hanzi-writer 的座標慣例)
function bake(ch, S, color, dryK) {
  const key = `${ch}|${S}|${color}|${dryK}`; let c = CACHE.get(key); if (c) return c;
  const d = DATA.get(ch), pad = Math.ceil(S * 0.2), n = S + pad * 2, k = S / 1024;
  const sharp = mk(n), g = sharp.getContext('2d'), sd0 = ch.codePointAt(0);
  g.translate(pad, pad + BASE * S); g.scale(k, -k);
  g.lineCap = 'round'; g.lineJoin = 'round'; g.fillStyle = g.strokeStyle = color;
  d.strokes.forEach((s, i) => {
    const sd = sd0 * 31 + i * 7;
    g.save(); g.clip(s.path);
    g.globalAlpha = 0.76 + 0.14 * hsh(i, sd); g.fillRect(-300, -400, 1700, 1700);
    if (S >= 56 && s.m.length > 1) {
      const P = sample(s.m, 14);
      // 起筆: 筆剛蘸飽墨,落筆處最濃
      g.globalAlpha = 0.5; g.lineWidth = 260; g.beginPath();
      P.forEach((q, j) => { if (q.t <= 0.3) (j ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)); }); g.stroke();
      // 飛白: 筆越長、越到後段墨越少,筆毛分岔處露出紙色
      const dry = clamp(0.12 + s.L / 1300, 0.12, 0.66) * dryK, NB = 28;
      g.globalCompositeOperation = 'destination-out';
      for (let b = 0; b < NB; b++) {
        const lat = ((b + 0.5) / NB - 0.5) * 210 + (hsh(b, sd + 1) - 0.5) * 10, gs = 0.6 + 1.5 * hsh(b, sd + 2);
        g.globalAlpha = 0.45 + 0.5 * hsh(b, sd + 3); g.lineWidth = 3 + 6 * hsh(b, sd + 4);
        g.beginPath(); let pen = false;
        for (const q of P) {
          const need = dry * (1.5 * Math.pow(q.t, 1.4) - 0.05) + (q.t > 0.8 ? (q.t - 0.8) * 1.4 * dry : 0);
          if (noise1(q.t * (s.L / 230) * gs + b * 5.7, sd + b) >= need - 0.14) { pen = false; continue; }
          const x = q.x + q.nx * lat, y = q.y + q.ny * lat;
          pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true;
        }
        g.stroke();
      }
    }
    g.restore();
  });
  const halo = mk(n), h = halo.getContext('2d');
  h.filter = `blur(${Math.max(1, S * 0.03).toFixed(1)}px)`; h.drawImage(sharp, 0, 0);
  c = { sharp, halo, pad, n }; CACHE.set(key, c); return c;
}

let scratch = null;
const HALO = 0.38;
function han(ctx, ch, x, y, size, p, color, dryK) {
  if (p <= 0) return;
  const S = Math.max(8, Math.round(size)), c = bake(ch, S, color, dryK), d = DATA.get(ch);
  const dx = x - c.pad, dy = y - c.pad - BASE * S;
  if (p >= 1) { ctx.save(); ctx.globalAlpha *= HALO; ctx.drawImage(c.halo, dx, dy); ctx.restore(); ctx.drawImage(c.sharp, dx, dy); return; }
  // 寫到一半: 已寫完的筆畫整筆露出,正在寫的那一筆只露出筆尖走過的部分
  if (!scratch) scratch = document.createElement('canvas');
  if (scratch.width < c.n) scratch.width = scratch.height = c.n;
  const g = scratch.getContext('2d'), k = S / 1024;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, scratch.width, scratch.height);
  g.save(); g.translate(c.pad, c.pad + BASE * S); g.scale(k, -k); g.fillStyle = g.strokeStyle = '#000'; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const s of d.strokes) {
    if (p >= s.b) { g.fill(s.path); continue; }
    if (p <= s.a) break;
    const m = upTo(s.m, (p - s.a) / (s.b - s.a)); if (m.length < 2) break;
    g.save(); g.clip(s.path); g.lineWidth = 280; g.beginPath(); m.forEach((q, j) => (j ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke(); g.restore();
    break;
  }
  g.restore();
  g.globalCompositeOperation = 'source-in'; g.drawImage(c.sharp, 0, 0);
  // 墨暈只跟著已經寫下的筆畫滲開;最後一筆收尾時接上整個字的墨暈
  ctx.save(); ctx.globalAlpha *= HALO; ctx.filter = `blur(${Math.max(1, S * 0.03).toFixed(1)}px)`; ctx.drawImage(scratch, 0, 0, c.n, c.n, dx, dy, c.n, c.n); ctx.restore();
  ctx.drawImage(scratch, 0, 0, c.n, c.n, dx, dy, c.n, c.n);
}

// ── 數字與符號: 自己定義的筆畫中心線。格子寬 w、高 100 (0 = 字頂,100 = 基線) ──
function curve(pts, n = 7) {   // Catmull-Rom: 讓幾個控制點連成順的弧線
  const out = [], P = [pts[0], ...pts, pts[pts.length - 1]];
  for (let i = 1; i < P.length - 2; i++) for (let j = 0; j < n; j++) {
    const t = j / n, a = P[i - 1], b = P[i], c = P[i + 1], d = P[i + 2];
    out.push([0, 1].map((e) => 0.5 * (2 * b[e] + (c[e] - a[e]) * t + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t * t + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t * t * t)));
  }
  out.push(pts[pts.length - 1]); return out;
}
const oval = (cx, cy, rx, ry, a0 = -1.1, turn = -6.6, n = 26) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + turn * i / n; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
const dot = (x, y) => [[x - 2, y - 5], [x + 1, y], [x + 3, y + 5]];
const GLYPH = {
  0: { w: 60, s: [oval(30, 51, 21, 45)] },
  1: { w: 60, s: [[[15, 24], [33, 5]], [[33, 5], [32, 50], [33, 98]]] },
  2: { w: 60, s: [curve([[10, 27], [16, 11], [31, 4], [47, 14], [46, 35], [29, 62], [8, 95]]), [[8, 95], [30, 92], [54, 94]]] },
  3: { w: 60, s: [curve([[10, 14], [29, 4], [47, 15], [41, 37], [23, 47]]), curve([[23, 47], [45, 56], [50, 77], [34, 95], [8, 88]])] },
  4: { w: 60, s: [[[38, 4], [22, 37], [6, 68]], [[6, 68], [30, 67], [56, 68]], [[41, 30], [40, 64], [41, 98]]] },
  5: { w: 60, s: [[[17, 6], [15, 25], [13, 45]], curve([[13, 45], [30, 38], [47, 51], [49, 76], [31, 95], [8, 88]]), [[17, 6], [34, 5], [51, 7]]] },
  6: { w: 60, s: [curve([[46, 8], [25, 27], [11, 58], [14, 85], [30, 96], [46, 85], [48, 66], [35, 53], [15, 62]])] },
  7: { w: 60, s: [[[8, 9], [30, 7], [52, 8]], curve([[52, 8], [38, 45], [29, 72], [26, 98]])] },
  8: { w: 60, s: [curve([[44, 17], [30, 4], [15, 13], [18, 33], [42, 61], [46, 81], [30, 96], [12, 85], [16, 63], [40, 36], [45, 15]])] },
  9: { w: 60, s: [curve([[46, 32], [31, 47], [13, 37], [14, 15], [30, 4], [46, 14], [48, 40], [40, 74], [22, 98]])] },
  '%': { w: 76, s: [oval(18, 25, 10, 16), [[60, 6], [38, 50], [16, 96]], oval(58, 77, 10, 16)] },
  '.': { w: 26, s: [dot(13, 91)] },
  ',': { w: 26, s: [[[12, 86], [15, 97], [7, 112]]] },
  ':': { w: 26, s: [dot(13, 46), dot(13, 88)] },
  '+': { w: 60, s: [[[8, 56], [30, 55], [52, 56]], [[30, 32], [30, 56], [30, 80]]] },
  '-': { w: 60, s: [[[10, 56], [30, 55], [50, 56]]] },
  '×': { w: 60, s: [[[10, 34], [30, 55], [50, 78]], [[50, 34], [30, 56], [10, 78]]] },
  '/': { w: 50, s: [[[42, 6], [25, 52], [8, 98]]] },
};
GLYPH['−'] = GLYPH['-']; GLYPH['％'] = GLYPH['%']; GLYPH['＋'] = GLYPH['+'];
for (const g of Object.values(GLYPH)) if (!g.k) { g.k = schedule(g.s.map((m) => ({ m, L: plen(m) * 8 }))); }

const pen = LINE.brush({ k: 1, wob: 0 });
function numeral(g, x, y, adv, size, p, color, seed, dry) {
  if (p <= 0) return;
  const k = Math.min(size * 0.72 / 100, adv * 0.98 / g.w), ox = x + (adv - g.w * k) / 2, oy = y - 100 * k;
  g.k.forEach((s, i) => {
    if (p <= s.a) return;
    pen(s.m.map((q) => [ox + q[0] * k, oy + q[1] * k]), clamp((p - s.a) / (s.b - s.a)), { color, w: Math.max(size * 0.1, 2), seed: seed * 17 + i * 5 + 1, dry: s.L < 200 ? dry * 0.3 : dry, tone: 1 });
  });
}

// ── 單線字: 用該風格自己的筆 (白板筆、粉筆、蠟筆、馬克筆、繪圖筆、燈管…) 沿著每一筆的中心線寫 ──
// t = kits.js 裡那個風格的 text: { pen 線條引擎, w 筆粗 (佔字高的比例), min 最細幾 u, pad 快取留邊幾 u }
function strokeList(c, ox, oy, adv, size) {
  const d = DATA.get(c), code = c.codePointAt(0);
  if (d) { const k = size / 1024, x0 = ox + (adv - size) / 2; return d.strokes.filter((s) => s.m.length > 1).map((s, i) => ({ pts: s.m.map((q) => [x0 + q[0] * k, oy - q[1] * k]), a: s.a, b: s.b, seed: code * 31 + i * 7 + 1 })); }
  const g = GLYPH[c], k = Math.min(size * 0.72 / 100, adv * 0.98 / g.w), x0 = ox + (adv - g.w * k) / 2, y0 = oy - 100 * k;
  return g.k.map((s, i) => ({ pts: s.m.map((q) => [x0 + q[0] * k, y0 + q[1] * k]), a: s.a, b: s.b, seed: code * 31 + i * 7 + 1 }));
}
const MONO = new Map();
function mono(ctx, c, x, y, adv, size, p, color, t) {
  if (p <= 0) return;
  const u = ENV.u, w = Math.max(size * (t.w ?? 0.07), (t.min ?? 2) * u);
  if (p < 1) {   // 正在寫: 直接畫,寫完的筆畫整筆、正在寫的那一筆畫到筆尖
    for (const s of strokeList(c, x, y, adv, size)) { if (p <= s.a) break; t.pen(s.pts, clamp((p - s.a) / (s.b - s.a)), { color, w, seed: s.seed }); }
    return;
  }
  // 寫完的字畫一次存起來 (有「線條微微抖動」的風格存 4 個版本輪流用)
  const S = Math.round(size), pad = Math.ceil(size * 0.16 + (t.pad ?? 8) * u), key = `${ENV.st.id}|${c}|${S}|${Math.round(adv)}|${color}|${t.boil || 0}`;
  let cv = MONO.get(key);
  if (!cv) {
    cv = document.createElement('canvas'); cv.width = Math.ceil(Math.max(adv, size) + pad * 2); cv.height = Math.ceil(size * 1.25 + pad * 2);
    const g = cv.getContext('2d'), ox = (cv.width - adv) / 2;
    use({ ...ENV, ctx: g, MUL: false });
    for (const s of strokeList(c, ox, pad + size, adv, size)) t.pen(s.pts, 1, { color, w, seed: s.seed });
    use(ENV);
    cv.ox = ox; MONO.set(key, cv);
  }
  ctx.drawImage(cv, x - cv.ox, y - pad - size);
}

// 一行字需要多久寫完 (秒): 每個字各寫 base 秒,後一個字在前一個字寫到約四分之一時跟上
const STAG = 0.26;
export const dur = (n, big) => Math.min((big ? 0.8 : 0.5) * (1 + (Math.max(n, 1) - 1) * STAG), big ? 1.6 : 0.85);

// 寫一行字。p = 這一行寫到哪 (0→1);ctx.font 要先設好 (用來量每個字的寬度,也是退回字型時用的字型)
// fallback(字, x, y, size, color) 畫沒有筆順資料的字;o.dry 調整飛白的多寡 (1 = 預設)
// o.pen 有給 → 單線字 (用那支筆沿中心線寫);沒給 → 毛筆字 (水墨)
export function write(ctx, str, x, y, size, p, color, fallback, o = {}) {
  const ch = [...str], n = ch.length; if (!n || p <= 0) return;
  const cd = 1 / (1 + (n - 1) * STAG), dryK = o.dry ?? 1;
  let cx = x;
  ch.forEach((c, i) => {
    const adv = ctx.measureText(c).width, lp = clamp((p - i * STAG * cd) / cd);
    if (lp > 0 && c.trim()) {
      if (o.pen && (DATA.get(c) || GLYPH[c])) mono(ctx, c, cx, y, adv, size, lp, color, o);
      else if (DATA.get(c)) han(ctx, c, cx + (adv - size) / 2, y, size, lp, color, dryK);
      else if (GLYPH[c]) numeral(GLYPH[c], cx, y, adv, size, lp, color, c.codePointAt(0) + i * 3, 0.14 * dryK);
      else { ctx.save(); ctx.globalAlpha *= clamp(lp * 2.5); fallback(c, cx, y, size, color); ctx.restore(); }
    }
    cx += adv;
  });
}

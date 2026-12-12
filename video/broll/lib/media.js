// media.js — 各風格的「畫法」。風格不只是配色: 每種風格的線怎麼畫、面怎麼填、編號長什麼樣、箭頭怎麼收,
// 都由這裡的引擎決定。kits.js 替 30 種風格各自挑引擎並設定參數。
//   LINE   線條引擎   (pts, p, { color, w, seed })          pts = [[x,y],...]  p = 畫到哪 0→1
//   FILL   填色引擎   (x, y, w, h, p, { color, hi, seed, dir, full, frac, i })   dir 'r' 向右長 / 'u' 向上長
//   BULLET 編號記號   (n, cx, cy, s, p, { hi })
//   HEAD   箭頭       (x, y, angle, p, { color, w, seed })
// 筆刷「中心線 × 壓力曲線 × 筆毛含墨量」的做法,概念參考 lemo-opuscar 的水墨風格說明,程式為重新撰寫。
import { clamp, lerp, ease, rr } from './broll.js';
import { snap, hand as handEase, handPath } from './styles.js';

let ctx, W, H, A, u, st, MUL, T = 0, FR = 0;
export function use(e) { ({ ctx, W, H, A, u, st, MUL } = e); }
export function tick(t, fr) { T = t; FR = fr; }

// ═══ 工具 ═══════════════════════════════════════════════════════════
export const hsh = (a, b = 0, c = 0) => {
  let x = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177);
  x = Math.imul(x ^ (x >>> 15), 2246822519); x = Math.imul(x ^ (x >>> 13), 3266489917);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};
export const noise1 = (x, seed = 0) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); return lerp(hsh(i, seed), hsh(i + 1, seed), s); };
export const rgb = (hex) => { const h = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);
export const lum = (c) => { if (!isHex(c)) return 0.5; const [r, g, b] = rgb(c); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
export const onColor = (c) => (lum(c) > 0.55 ? '#111111' : '#FFFFFF');
export const rgba = (c, a) => { if (!isHex(c)) return c; const [r, g, b] = rgb(c); return `rgba(${r},${g},${b},${a})`; };
export const mix = (c1, c2, k) => { if (!isHex(c1) || !isHex(c2)) return c1; const a = rgb(c1), b = rgb(c2); return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], k))).join(',')})`; };
const bs = (seed) => seed + (st.boil ? Math.floor(T * 6) * 97 : 0);
const wob = (pts, seed, amt) => (amt > 0 ? handPath(pts, { seed: bs(seed), wobble: amt * u }) : pts);
const mul = () => { if (MUL) ctx.globalCompositeOperation = 'multiply'; };

function path(P, close) {
  ctx.beginPath();
  for (let i = 0; i < P.length; i++) (i ? ctx.lineTo(P[i][0], P[i][1]) : ctx.moveTo(P[i][0], P[i][1]));
  if (close) ctx.closePath();
}
function partial(pts, p) {
  p = clamp(p); if (p >= 1) return pts; if (p <= 0) return [];
  const ls = []; let L = 0;
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); ls.push(l); L += l; }
  let d = L * p; const out = [pts[0]];
  for (let i = 0; i < ls.length; i++) {
    if (d >= ls[i]) { out.push(pts[i + 1]); d -= ls[i]; } else { const f = ls[i] ? d / ls[i] : 0; out.push([lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f)]); break; }
  }
  return out;
}
// 等距取樣,附上法線與沿線位置 s (0→1)
function resample(pts, step) {
  const segs = []; let L = 0;
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); segs.push(l); L += l; }
  if (L < 1e-6) return { P: [], L: 0 };
  const n = Math.max(2, Math.ceil(L / step)), P = []; let k = 0, acc = 0;
  for (let j = 0; j <= n; j++) {
    const d = (j / n) * L;
    while (k < segs.length - 1 && acc + segs[k] < d) { acc += segs[k]; k++; }
    const l = segs[k] || 1, f = clamp((d - acc) / l), a = pts[k], b = pts[k + 1];
    P.push({ x: lerp(a[0], b[0], f), y: lerp(a[1], b[1], f), nx: -(b[1] - a[1]) / l, ny: (b[0] - a[0]) / l, s: j / n });
  }
  return { P, L };
}
const shift = (P, off) => P.map((q) => [q.x + q.nx * off, q.y + q.ny * off]);
const straight = (pts) => pts.length === 2;
const ends = (pts) => { const a = pts[0], b = pts[pts.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { a, b, l, tx: (b[0] - a[0]) / l, ty: (b[1] - a[1]) / l }; };
const grow = (x, y, w, h, e, dir) => (dir === 'u' ? [x, y + h * (1 - e), w, h * e] : [x, y, w * e, h]);
const stepped = (p, n) => Math.ceil(clamp(p) * n - 1e-6) / n;
const flick = (p) => (p < 0.14 ? 1 : p < 0.3 ? 0.08 : p < 0.45 ? 0.7 : p < 0.56 ? 0.12 : 1);

// ═══ 線條引擎 ═══════════════════════════════════════════════════════
export const LINE = {
  // 乾淨的向量線。cap / k(粗細倍率) / glow / dash / ease
  vector: (c = {}) => (pts, p, o) => {
    const q = partial(pts, (c.ease || snap)(clamp(p))); if (q.length < 2) return;
    ctx.save(); ctx.strokeStyle = o.color; ctx.lineWidth = Math.max(o.w * (c.k || 1), (c.min || 0) * u); ctx.lineCap = c.cap || 'butt'; ctx.lineJoin = c.join || 'miter';
    if (c.glow) { ctx.shadowColor = o.color; ctx.shadowBlur = c.glow * u; }
    if (c.dash) ctx.setLineDash(c.dash.map((d) => d * u));
    path(q); ctx.stroke(); ctx.restore();
  },
  // 髮絲線加發光的筆尖 (科技發布)
  hair: () => (pts, p, o) => {
    const e = snap(clamp(p)), q = partial(pts, e); if (q.length < 2) return;
    ctx.save(); ctx.strokeStyle = o.color; ctx.lineCap = 'round';
    ctx.globalAlpha *= 0.22; ctx.lineWidth = Math.max(o.w, 6 * u); ctx.shadowColor = o.color; ctx.shadowBlur = 24 * u; path(q); ctx.stroke();
    ctx.globalAlpha /= 0.22; ctx.shadowBlur = 0; ctx.lineWidth = Math.max(2 * u, o.w * 0.3); path(q); ctx.stroke();
    if (e < 1) { const t = q[q.length - 1]; ctx.fillStyle = '#FFFFFF'; ctx.shadowColor = o.color; ctx.shadowBlur = 30 * u; ctx.beginPath(); ctx.arc(t[0], t[1], 5 * u, 0, 7); ctx.fill(); }
    ctx.restore();
  },
  // 手持的筆。wob 抖動 / passes 重複描幾次 / starve 筆快沒水 (白板筆尾段的白絲)
  hand: (c = {}) => (pts, p, o) => {
    const e = handEase(clamp(p));
    for (let k = 0; k < (c.passes || 1); k++) {
      const q = partial(wob(pts, o.seed + k * 31, (c.wob ?? 3) * (k ? 1.7 : 1)), e); if (q.length < 2) continue;
      ctx.save(); if (c.mul !== false) mul();
      ctx.strokeStyle = o.color; ctx.lineWidth = o.w * (c.k || 1) * (k ? 0.5 : 1); ctx.lineCap = c.cap || 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha *= (c.alpha || 1) * (k ? 0.55 : 1);
      path(q); ctx.stroke(); ctx.restore();
      if (c.starve && !k) {
        const { P } = resample(q, 8 * u), tail = P.filter((s) => s.s > 0.45); if (tail.length < 2) continue;
        ctx.save(); ctx.strokeStyle = st.bg; ctx.lineCap = 'round'; ctx.lineWidth = o.w * 0.1; ctx.globalAlpha *= c.starve;
        for (const off of [-0.24, 0.05, 0.27]) { path(shift(tail.filter((s) => s.s > 0.45 + Math.abs(off)), o.w * off)); ctx.stroke(); }
        ctx.restore();
      }
    }
  },
  // 粉筆: 由一顆顆粉粒組成,黑板的顆粒會讓它斷斷續續。cov 覆蓋率 / grain 粉粒大小 / tooth 板面粗糙度
  chalk: (c = {}) => (pts, p, o) => {
    const w = Math.max(o.w * (c.k || 1), (c.min || 0) * u), { P } = resample(wob(pts, o.seed, c.wob ?? 2.5), Math.max(3 * u, w * 0.06));
    const n = Math.floor(P.length * handEase(clamp(p))); if (n < 1) return;
    const dens = clamp(Math.round(w / (2.2 * u)), 3, 34), cov = o.cov ?? c.cov ?? 0.62, sz = (c.grain || 2.4) * u, sd = bs(o.seed) * 31 + 7, tooth = c.tooth ?? 0.24;
    ctx.save(); ctx.fillStyle = o.color; const a0 = ctx.globalAlpha;
    for (let i = 0; i < n; i++) {
      const q = P[i];
      for (let k = 0; k < dens; k++) {
        if (hsh(i, k, sd) > cov) continue;
        if (noise1(i * 0.09 + k * 2.3, sd + 3) < tooth) continue;
        const lat = hsh(i, k, sd + 7) - 0.5;
        ctx.globalAlpha = a0 * (0.4 + 0.6 * hsh(i, k, sd + 11)) * (1 - 1.4 * lat * lat);
        ctx.fillRect(q.x + q.nx * lat * w - sz / 2, q.y + q.ny * lat * w - sz / 2, sz * (0.6 + hsh(i, k, sd + 5)), sz * (0.6 + hsh(k, i, sd + 9)));
      }
    }
    ctx.restore();
  },
  // 蠟筆: 一層半透明的蠟,上面壓著紙紋顆粒
  crayon: (c = {}) => {
    const body = LINE.hand({ wob: c.wob ?? 4, alpha: 0.5 }), tex = LINE.chalk({ wob: c.wob ?? 4, cov: 0.86, grain: 3.2, tooth: 0.16 });
    return (pts, p, o) => { body(pts, p, o); tex(pts, p, o); };
  },
  // 斜口馬克筆: 筆寬隨方向改變,起筆收筆墨水較濃
  chisel: (c = {}) => (pts, p, o) => {
    const { P } = resample(wob(pts, o.seed, c.wob ?? 2), 6 * u), n = Math.floor((P.length - 1) * handEase(clamp(p))) + 1; if (n < 2) return;
    const ang = c.ang ?? -0.75, k = c.k || 1.35, dx = Math.cos(ang) * o.w * 0.5 * k, dy = Math.sin(ang) * o.w * 0.5 * k, th = o.w * 0.24;
    ctx.save(); mul(); ctx.fillStyle = ctx.strokeStyle = o.color; ctx.lineWidth = th; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.globalAlpha *= 0.9;
    ctx.beginPath();
    for (let i = 0; i < n; i++) (i ? ctx.lineTo(P[i].x + dx, P[i].y + dy) : ctx.moveTo(P[i].x + dx, P[i].y + dy));
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(P[i].x - dx, P[i].y - dy);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.globalAlpha *= 0.32; ctx.lineWidth = th * 2;
    for (const q of [P[0], P[n - 1]]) { ctx.beginPath(); ctx.moveTo(q.x + dx, q.y + dy); ctx.lineTo(q.x - dx, q.y - dy); ctx.stroke(); }
    ctx.restore();
  },
  // 毛筆: 中心線 × 壓力曲線 (起筆頓、行筆、收筆出鋒) × 筆毛。dry 0 = 濕筆飽墨,1 = 枯筆飛白。loaded = 側鋒 (一側濃一側淡)
  brush: (c = {}) => (pts, p, o) => {
    const dry = o.dry ?? c.dry ?? 0.3, w = o.w * (c.k || 1.6), tone = o.tone ?? c.tone ?? 0.9;
    const { P, L } = resample(wob(pts, o.seed, c.wob ?? 2), 4 * u), n = Math.floor((P.length - 1) * handEase(clamp(p))) + 1; if (n < 2) return;
    const sd = o.seed * 13 + 5, nb = clamp(Math.round(w / (2.4 * u)), 5, 36), ref = L / (110 * u);
    const prof = (s) => (s < 0.07 ? lerp(0.7, 1.15, s / 0.07) : s < 0.18 ? lerp(1.15, 0.92, (s - 0.07) / 0.11) : s > 0.76 ? lerp(0.8, 0.08, Math.pow((s - 0.76) / 0.24, 1.3)) : lerp(0.92, 0.8, (s - 0.18) / 0.58)) * (0.88 + 0.24 * noise1(s * 7, sd));
    const hw = P.map((q) => w * prof(q.s) * 0.5);
    ctx.save(); mul(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = o.color; const a0 = ctx.globalAlpha;
    // 墨暈: 濕筆在紙上滲開的一圈
    if (dry < 0.6) {
      ctx.save(); ctx.filter = `blur(${Math.max(1, w * 0.2).toFixed(1)}px)`; ctx.globalAlpha = a0 * tone * 0.26 * (1 - dry); ctx.lineWidth = w * 0.95;
      path(P.slice(0, n).map((q) => [q.x, q.y])); ctx.stroke(); ctx.restore();
    }
    // 墨身: 越乾越淡
    const body = tone * Math.pow(1 - dry, 1.5) * 0.85;
    if (body > 0.01) {
      ctx.globalAlpha = a0 * body; ctx.beginPath();
      for (let i = 0; i < n; i++) { const q = P[i]; i ? ctx.lineTo(q.x + q.nx * hw[i], q.y + q.ny * hw[i]) : ctx.moveTo(q.x + q.nx * hw[i], q.y + q.ny * hw[i]); }
      for (let i = n - 1; i >= 0; i--) { const q = P[i]; ctx.lineTo(q.x - q.nx * hw[i], q.y - q.ny * hw[i]); }
      ctx.closePath(); ctx.fill();
    }
    // 筆毛: 含墨量沿筆畫遞減,斷開的地方露出紙白 = 飛白
    for (let b = 0; b < nb; b++) {
      const lat = (b + 0.5) / nb - 0.5 + (hsh(b, sd + 1) - 0.5) * 0.5 / nb, edge = Math.abs(lat) * 2;
      const load = 0.5 + 0.5 * hsh(b, sd), side = c.loaded ? lerp(1.1, 0.45, lat + 0.5) : 1, gs = 0.6 + 1.6 * hsh(b, sd + 2);
      ctx.globalAlpha = a0 * tone * load * side * (0.35 + 0.5 * dry); ctx.lineWidth = (w / nb) * (0.9 + 1.2 * hsh(b, sd + 4));
      ctx.beginPath(); let pen = false;
      for (let i = 0; i < n; i++) {
        const q = P[i], need = dry * (0.25 + 1.05 * q.s) + 0.32 * edge * dry + (q.s > 0.82 ? (q.s - 0.82) * 2.2 * (0.4 + edge) : 0);
        if (noise1(q.s * ref * 3 * gs + b * 5.7, sd + b) < need - 0.2) { pen = false; continue; }
        const x = q.x + q.nx * lat * hw[i] * 2, y = q.y + q.ny * lat * hw[i] * 2;
        pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true;
      }
      ctx.stroke();
    }
    ctx.restore();
  },
  // 製圖線: 很細,而且會畫過頭一點 (藍圖的輔助線)
  draft: (c = {}) => (pts, p, o) => {
    let q = pts;
    if (straight(pts)) { const { a, b, tx, ty } = ends(pts), ov = (c.over ?? 16) * u; q = [[a[0] - tx * ov, a[1] - ty * ov], [b[0] + tx * ov, b[1] + ty * ov]]; }
    q = partial(wob(q, o.seed, 0.5), handEase(clamp(p))); if (q.length < 2) return;
    ctx.save(); ctx.strokeStyle = o.color; ctx.lineWidth = Math.max(2 * u, o.w * 0.45); ctx.lineCap = 'butt'; ctx.lineJoin = 'round'; path(q); ctx.stroke(); ctx.restore();
  },
  // 筆式繪圖儀: 等速、等粗;要粗就多畫幾道;落筆和提筆處各有一個墨點
  plot: () => (pts, p, o) => {
    const q = partial(pts, clamp(p)); if (q.length < 2) return;
    const { P } = resample(q, 10 * u), n = clamp(Math.round(o.w / (3 * u)), 1, 5);
    ctx.save(); mul(); ctx.strokeStyle = ctx.fillStyle = o.color; ctx.lineWidth = 1.7 * u; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha *= 0.92;
    for (let k = 0; k < n; k++) { path(shift(P, (k - (n - 1) / 2) * 2.3 * u)); ctx.stroke(); }
    for (const t of [q[0], q[q.length - 1]]) { ctx.beginPath(); ctx.arc(t[0], t[1], (1.6 + n * 0.9) * u, 0, 7); ctx.fill(); }
    ctx.restore();
  },
  // 印刷線: 可帶錯位的第二個專色 (off),或一粗一細的雙線 (double)
  print: (c = {}) => (pts, p, o) => {
    const q = partial(pts, snap(clamp(p))); if (q.length < 2) return;
    ctx.save(); mul(); ctx.lineWidth = o.w * (c.k || 1); ctx.lineCap = c.cap || 'butt';
    if (c.off) { ctx.save(); ctx.strokeStyle = c.off[2]; ctx.translate(c.off[0] * u, c.off[1] * u); path(q); ctx.stroke(); ctx.restore(); }
    ctx.strokeStyle = o.color; path(q); ctx.stroke();
    if (c.double) { const { P } = resample(q, 20 * u); ctx.lineWidth = Math.max(1.5 * u, o.w * 0.22); path(shift(P, o.w * 1.25)); ctx.stroke(); }
    ctx.restore();
  },
  // 霓虹燈管: 不是「畫出來」而是「點亮」,先閃兩下;兩端有電極
  // min 最細幾 u / glow 光暈半徑 / ends: false 不畫電極 (寫字時每一筆都是一小段燈管)
  tube: (c = {}) => (pts, p, o) => {
    if (p <= 0) return;
    const w = Math.max(o.w * 0.7, (c.min ?? 6) * u), gl = c.glow ?? 42;
    ctx.save(); ctx.globalAlpha *= flick(clamp(p)); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = o.color; ctx.shadowColor = o.color;
    ctx.lineWidth = w; ctx.shadowBlur = gl * u; path(pts); ctx.stroke(); ctx.shadowBlur = gl * 0.3 * u; ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = w * 0.3; ctx.stroke();
    ctx.restore();
    if (c.ends === false) return;
    ctx.save(); ctx.fillStyle = '#3A3A46';
    for (const t of [pts[0], pts[pts.length - 1]]) { ctx.beginPath(); ctx.arc(t[0], t[1], w * 0.62, 0, 7); ctx.fill(); }
    ctx.restore();
  },
  // 格狀線: 一格一格跳出來 (像素、點陣、字元終端)。dash = [格長, 間隔]
  step: (c = {}) => (pts, p, o) => {
    if (p <= 0) return;
    const q = partial(pts, stepped(p, c.steps || 8)); if (q.length < 2) return;
    const g = (c.grid || 8) * u;
    ctx.save(); ctx.strokeStyle = o.color; ctx.lineWidth = Math.max(g, Math.round((o.w * (c.k || 1)) / g) * g); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    if (c.glow) { ctx.shadowColor = o.color; ctx.shadowBlur = c.glow * u; }
    if (c.dash) ctx.setLineDash(c.dash.map((d) => d * u));
    path(q); ctx.stroke(); ctx.restore();
  },
  // 電路走線: 只走水平、垂直和 45°,兩端是焊盤;畫完後有電流的光點沿線跑
  trace: () => (pts, p, o) => {
    const r = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], ax = Math.abs(dx), ay = Math.abs(dy);
      if (ax > 2 * u && ay > 2 * u && pts.length < 8) { const d = Math.min(ax, ay); r.push(ax > ay ? [b[0] - Math.sign(dx) * d, a[1]] : [a[0], b[1] - Math.sign(dy) * d]); }
      r.push(b);
    }
    const e = snap(clamp(p)), q = partial(r, e); if (q.length < 2) return;
    const w = Math.max(o.w, 7 * u), pad = (t) => { ctx.fillStyle = o.color; ctx.beginPath(); ctx.arc(t[0], t[1], w * 1.5, 0, 7); ctx.fill(); ctx.fillStyle = st.bg; ctx.beginPath(); ctx.arc(t[0], t[1], w * 0.55, 0, 7); ctx.fill(); };
    ctx.save(); ctx.strokeStyle = o.color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; path(q); ctx.stroke();
    pad(q[0]); if (e >= 1) pad(q[q.length - 1]);
    if (e >= 1) {
      const t = partial(r, (T * 0.55 + (o.seed % 7) * 0.13) % 1).pop();
      if (t) { ctx.fillStyle = st.accent; ctx.shadowColor = st.accent; ctx.shadowBlur = 22 * u; ctx.beginPath(); ctx.arc(t[0], t[1], w * 0.6, 0, 7); ctx.fill(); }
    }
    ctx.restore();
  },
  // 全息掃描線: 細、發光、沿線有刻度,筆尖是一個亮點
  scan: () => (pts, p, o) => {
    const e = snap(clamp(p)), q = partial(pts, e); if (q.length < 2) return;
    ctx.save(); ctx.strokeStyle = o.color; ctx.shadowColor = o.color; ctx.shadowBlur = 14 * u; ctx.lineWidth = Math.max(2.5 * u, o.w * 0.4); path(q); ctx.stroke();
    const { P } = resample(q, 36 * u); ctx.shadowBlur = 0; ctx.globalAlpha *= 0.6; ctx.lineWidth = 1.5 * u; ctx.beginPath();
    P.forEach((s, i) => { const l = (i % 4 ? 7 : 14) * u; ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + s.nx * l, s.y + s.ny * l); }); ctx.stroke();
    ctx.globalAlpha /= 0.6;
    const a = q[0]; ctx.fillStyle = o.color; ctx.fillRect(a[0] - 5 * u, a[1] - 5 * u, 10 * u, 10 * u);
    if (e < 1) { const t = q[q.length - 1]; ctx.fillStyle = '#FFFFFF'; ctx.shadowColor = o.color; ctx.shadowBlur = 26 * u; ctx.beginPath(); ctx.arc(t[0], t[1], 5 * u, 0, 7); ctx.fill(); }
    ctx.restore();
  },
  // 錄像帶字幕線: 粗、一格一格出現、紅藍邊緣錯位
  osd: () => (pts, p, o) => {
    if (p <= 0) return; const q = partial(pts, stepped(p, 6)); if (q.length < 2) return;
    ctx.save(); ctx.lineWidth = Math.max(o.w, 8 * u); ctx.lineCap = 'butt';
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= 0.8;
    ctx.strokeStyle = '#ff2a3a'; ctx.translate(-4 * u, 0); path(q); ctx.stroke(); ctx.strokeStyle = '#00d8ff'; ctx.translate(8 * u, 0); path(q); ctx.stroke(); ctx.restore();
    ctx.strokeStyle = o.color; path(q); ctx.stroke(); ctx.restore();
  },
  // 剪下來的紙條: 邊緣是刀剪出來的折線,不是平滑線。shadow = 紙的影子
  cut: (c = {}) => (pts, p, o) => {
    const { P } = resample(pts, (c.facet || 70) * u), n = Math.max(2, Math.ceil(P.length * (c.ease || ease.out)(clamp(p)))); if (p <= 0) return;
    const half = (o.w * (c.k || 1.3)) / 2, sd = o.seed * 7 + 1, poly = [];
    for (let i = 0; i < n; i++) { const q = P[i], k = half * (1 + (c.rough ?? 0.3) * (hsh(i, sd) - 0.5)); poly.push([q.x + q.nx * k, q.y + q.ny * k]); }
    for (let i = n - 1; i >= 0; i--) { const q = P[i], k = half * (1 + (c.rough ?? 0.3) * (hsh(i, sd + 9) - 0.5)); poly.push([q.x - q.nx * k, q.y - q.ny * k]); }
    ctx.save(); ctx.fillStyle = o.color;
    if (c.shadow) { ctx.shadowColor = c.shadow; ctx.shadowOffsetY = 6 * u; ctx.shadowBlur = 5 * u; }
    path(poly, true); ctx.fill(); ctx.restore();
  },
  // 對稱雙線: 從中心往兩側展開,中央一顆菱形 (裝飾藝術);ornament = 兩端加小圓點 (默片字卡)
  double: (c = {}) => {
    const fb = LINE.vector({ cap: 'round', ease: ease.inOut });
    return (pts, p, o) => {
      if (!straight(pts)) return fb(pts, p, o);
      const e = ease.inOut(clamp(p)); if (e <= 0) return;
      const { a, b, l, tx, ty } = ends(pts), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, nx = -ty, ny = tx, h = (l / 2) * e, g = (c.gap || 10) * u;
      const ln = (off, k, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(mx - tx * h * k + nx * off, my - ty * h * k + ny * off); ctx.lineTo(mx + tx * h * k + nx * off, my + ty * h * k + ny * off); ctx.stroke(); };
      ctx.save(); ctx.strokeStyle = ctx.fillStyle = o.color;
      ln(0, 1, Math.max(3 * u, o.w * 0.5)); if (!c.single) ln(g, 0.72, 1.5 * u);
      if (l > 220 * u) {
        const d = (c.gem || 10) * u; ctx.fillStyle = st.bg; ctx.beginPath(); ctx.moveTo(mx - d * 1.9, my); ctx.lineTo(mx, my - d * 1.9); ctx.lineTo(mx + d * 1.9, my); ctx.lineTo(mx, my + d * 1.9); ctx.fill();
        ctx.fillStyle = o.color; ctx.beginPath(); ctx.moveTo(mx - d, my); ctx.lineTo(mx, my - d); ctx.lineTo(mx + d, my); ctx.lineTo(mx, my + d); ctx.fill();
      }
      if (c.ornament) for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(mx + s * tx * (h + 12 * u), my + s * ty * (h + 12 * u), 4 * u, 0, 7); ctx.fill(); }
      ctx.restore();
    };
  },
  // 斜切的粗條 (新聞包裝): 從左邊滑進來卡定
  slab: () => {
    const fb = LINE.vector({ cap: 'butt' });
    return (pts, p, o) => {
      if (!straight(pts)) return fb(pts, p, o);
      const e = ease.out(clamp(p)); if (e <= 0) return;
      const { a, l, tx, ty } = ends(pts), nx = -ty, ny = tx, h = Math.max(o.w, 8 * u) / 2, sk = h * 0.9, len = l * e;
      const pt = (d, s) => [a[0] + tx * (d + s * sk) + nx * h * s, a[1] + ty * (d + s * sk) + ny * h * s];
      ctx.save(); ctx.fillStyle = o.color; path([pt(0, -1), pt(len, -1), pt(len, 1), pt(0, 1)], true); ctx.fill(); ctx.restore();
    };
  },
  // 幾何線: 等粗方頭,末端一個圓 (包豪斯)
  geo: () => {
    const base = LINE.vector({ cap: 'butt' });
    return (pts, p, o) => {
      base(pts, p, o);
      if (p >= 1 && straight(pts) && ends(pts).l > 200 * u) { const b = pts[1]; ctx.save(); ctx.fillStyle = st.third || o.color; ctx.beginPath(); ctx.arc(b[0], b[1], Math.max(o.w * 1.3, 12 * u), 0, 7); ctx.fill(); ctx.restore(); }
    };
  },
};

// ═══ 填色引擎 ═══════════════════════════════════════════════════════
const zig = (x, y, w, h, gap, over = 0) => { const pts = []; let k = 0; for (let d = 0; d <= w; d += gap, k++) pts.push([x + d, k % 2 ? y + h + over : y - over]); return pts; };

export const FILL = {
  // 平塗。r 圓角 / lo 非重點的不透明度 / glow 重點發光 / track 底軌
  flat: (c = {}) => (x, y, w, h, p, o) => {
    const [X, Y, Wd, Hh] = grow(x, y, w, h, (c.ease || ease.outExpo)(clamp(p)), o.dir);
    ctx.save();
    if (c.track && o.full) { ctx.globalAlpha *= c.track; ctx.fillStyle = st.fg; rr(ctx, x, y, o.full, h, (c.r || 0) * u); ctx.fill(); ctx.globalAlpha /= c.track; }
    ctx.globalAlpha *= o.hi ? 1 : c.lo ?? 0.8; ctx.fillStyle = o.color;
    if (c.glow && o.hi) { ctx.shadowColor = o.color; ctx.shadowBlur = c.glow * u; }
    if (Wd > 0.5 && Hh > 0.5) { rr(ctx, X, Y, Wd, Hh, (c.r || 0) * u); ctx.fill(); }
    ctx.restore();
  },
  // 玻璃質感: 沿長度的漸層、頂端一條高光、重點發光 (科技發布)
  glass: () => (x, y, w, h, p, o) => {
    const ww = w * snap(clamp(p)); if (ww < 1) return;
    const g = ctx.createLinearGradient(x, 0, x + ww, 0); g.addColorStop(0, rgba(o.color, o.hi ? 0.35 : 0.12)); g.addColorStop(1, rgba(o.color, o.hi ? 1 : 0.5));
    ctx.save(); ctx.fillStyle = g; if (o.hi) { ctx.shadowColor = o.color; ctx.shadowBlur = 34 * u; }
    rr(ctx, x, y, ww, h, 8 * u); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x + 6 * u, y, Math.max(0, ww - 12 * u), 1.5 * u);
    ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha *= o.hi ? 1 : 0.5; ctx.fillRect(x + ww - 3 * u, y, 3 * u, h); ctx.restore();
  },
  // 斜切色塊 (新聞包裝)
  slant: () => (x, y, w, h, p, o) => {
    const ww = w * ease.outBack(clamp(p)) , sk = h * 0.32; if (ww < 2) return;
    ctx.save(); ctx.fillStyle = o.hi ? o.color : '#3A4048';
    path([[x, y], [x + ww + sk, y], [x + ww, y + h], [x, y + h]], true); ctx.fill();
    ctx.fillStyle = o.hi ? 'rgba(0,0,0,.28)' : st.accent; path([[x + ww + sk - 14 * u, y], [x + ww + sk, y], [x + ww, y + h], [x + ww - 14 * u, y + h]], true); ctx.fill(); ctx.restore();
  },
  // 幾何: 方頭色條加一個圓形端點 (包豪斯)
  geo: () => (x, y, w, h, p, o) => {
    const ww = w * snap(clamp(p)); if (ww < 1) return;
    ctx.save(); ctx.fillStyle = o.color; ctx.fillRect(x, y + h * 0.2, ww, h * 0.6);
    ctx.fillStyle = o.hi ? o.color : [st.second, st.third][o.i % 2] || o.color; ctx.beginPath(); ctx.arc(x + ww, y + h / 2, h / 2, 0, 7); ctx.fill(); ctx.restore();
  },
  // 裝飾藝術的柱: 金線外框、直紋、階梯形的頂 (像摩天樓)。向上長
  deco: () => (x, y, w, h, p, o) => {
    const hh = h * ease.inOut(clamp(p)), top = y + h - hh, bot = y + h; if (hh < 6 * u) return;
    const s = Math.min(20 * u, hh / 6), n = w * 0.14;
    const shape = () => path([[x, bot], [x, top + s * 2], [x + n, top + s * 2], [x + n, top + s], [x + n * 2, top + s], [x + n * 2, top], [x + w - n * 2, top], [x + w - n * 2, top + s], [x + w - n, top + s], [x + w - n, top + s * 2], [x + w, top + s * 2], [x + w, bot]], true);
    ctx.save(); ctx.fillStyle = ctx.strokeStyle = o.color;
    ctx.save(); ctx.globalAlpha *= o.hi ? 1 : 0.14; shape(); ctx.fill(); ctx.restore();
    ctx.lineWidth = 3 * u; shape(); ctx.stroke();
    shape(); ctx.clip(); ctx.strokeStyle = o.hi ? st.bg : o.color; ctx.globalAlpha *= o.hi ? 0.5 : 0.7; ctx.lineWidth = 1.5 * u; ctx.beginPath();
    for (let k = 1; k < 6; k++) { ctx.moveTo(x + (w * k) / 6, top); ctx.lineTo(x + (w * k) / 6, bot); } ctx.stroke(); ctx.restore();
  },
  // 剪紙色條: 兩端是歪斜的刀口 (60 年代片頭)
  cutfill: () => (x, y, w, h, p, o) => {
    const ww = w * ease.out(clamp(p)), sd = o.seed * 5; if (ww < 2) return;
    const j = (k) => (hsh(k, sd) - 0.5) * h * 0.3;
    ctx.save(); ctx.fillStyle = o.color; path([[x + j(1), y + j(2) * 0.3], [x + ww + j(3) + h * 0.2, y + j(4) * 0.3], [x + ww + j(5), y + h + j(6) * 0.3], [x + j(7), y + h + j(8) * 0.3]], true); ctx.fill(); ctx.restore();
  },
  // 單位圖示: 一顆圓代表一個單位,數量代表數值 (象形圖形 / Isotype)
  units: (c = {}) => (x, y, w, h, p, o) => {
    const N = c.n || 10, full = o.full || w, step = full / N, cnt = Math.max(1, Math.round((w / full) * N)), r = Math.min(h * 0.46, step * 0.44);
    ctx.save();
    for (let k = 0; k < N; k++) {
      const q = clamp(clamp(p) * (cnt + 2) - k), cx = x + step * (k + 0.5), cy = y + h / 2;
      if (k >= cnt) { ctx.globalAlpha = 0.16 * clamp(p * 3); ctx.fillStyle = st.fg; ctx.beginPath(); ctx.arc(cx, cy, r * 0.32, 0, 7); ctx.fill(); ctx.globalAlpha = 1; continue; }
      if (q <= 0) continue;
      ctx.fillStyle = o.color; ctx.beginPath(); ctx.arc(cx, cy, r * snap(q), 0, 7); ctx.fill();
    }
    ctx.restore();
  },
  // 手畫的框加上斜線塗滿。line = 用哪支筆;gap 斜線間距;shadow = 灰色陰影 (視覺筆記);lo = 非重點也塗 (較疏)
  scribble: (c) => (x, y, w, h, p, o) => {
    const pw = (c.pen || 6) * u, sd = o.seed * 11;
    if (c.shadow) { const q = clamp((p - 0.3) / 0.5); if (q > 0) { ctx.save(); ctx.globalAlpha *= 0.5 * q; ctx.fillStyle = st.second; ctx.fillRect(x + 12 * u, y + h, w, 12 * u); ctx.fillRect(x + w, y + 12 * u, 12 * u, h); ctx.restore(); } }
    if (o.hi || c.lo) {
      const gap = (o.hi ? c.gap || 18 : (c.gap || 18) * 2.4) * u;
      c.line(zig(x + 6 * u, y + 5 * u, w - 12 * u, h - 10 * u, gap, c.over ? c.over * u : 0), clamp((p - 0.3) / 0.7), { color: o.color, w: pw * (c.hk || 1.6), seed: sd + 3 });
    }
    const box = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
    c.line(box, clamp(p / 0.45), { color: c.outline === 'fg' ? st.fg : o.color, w: pw, seed: sd });
  },
  // 粉筆側塗: 把粉筆橫過來抹出一片,再用筆尖描邊
  chalkside: () => {
    const side = LINE.chalk({ wob: 0, grain: 3, tooth: 0.3 }), tip = LINE.chalk({ wob: 2 });
    return (x, y, w, h, p, o) => {
      side([[x + h * 0.25, y + h / 2], [x + w - h * 0.2, y + h / 2]], clamp(p / 0.8), { color: o.color, w: h * 0.86, seed: o.seed * 3, cov: o.hi ? 0.5 : 0.2 });
      tip([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], clamp((p - 0.35) / 0.65), { color: o.color, w: 8 * u, seed: o.seed * 3 + 1 });
    };
  },
  // 馬克筆塗色: 幾道橫向的筆觸來回塗,重疊的地方顏色較深
  swath: () => (x, y, w, h, p, o) => {
    const n = 3, sw = (h / n) * 1.22;
    ctx.save(); mul(); ctx.strokeStyle = o.color; ctx.lineCap = 'butt'; ctx.lineWidth = sw; ctx.globalAlpha *= o.hi ? 0.86 : 0.5;
    for (let k = 0; k < n; k++) {
      const q = handEase(clamp(p * n - k)); if (q <= 0) continue;
      const cy = y + (h * (k + 0.5)) / n, j = (hsh(k, o.seed) - 0.5) * 14 * u, a = [x - 4 * u + j, cy], b = [x + w + 6 * u - j, cy];
      path(partial(handPath(k % 2 ? [b, a] : [a, b], { seed: o.seed + k, wobble: 2 * u }), q)); ctx.stroke();
    }
    ctx.restore();
  },
  // 製圖剖面線: 細線外框 + 45° 剖面線;下方一條尺寸線 (藍圖)
  hatch: (c) => (x, y, w, h, p, o) => {
    c.line([[x, y], [x + w, y]], clamp(p / 0.3), { color: o.color, w: 5 * u, seed: o.seed }); c.line([[x + w, y], [x + w, y + h]], clamp((p - 0.1) / 0.3), { color: o.color, w: 5 * u, seed: o.seed + 1 });
    c.line([[x + w, y + h], [x, y + h]], clamp((p - 0.2) / 0.3), { color: o.color, w: 5 * u, seed: o.seed + 2 });
    const q = clamp((p - 0.35) / 0.65); if (q <= 0) return;
    const gap = (o.hi ? 13 : 30) * u;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w * q, h); ctx.clip(); ctx.strokeStyle = o.color; ctx.lineWidth = (o.hi ? 2.2 : 1.5) * u; ctx.globalAlpha *= o.hi ? 1 : 0.7; ctx.beginPath();
    for (let d = -h; d < w; d += gap) { ctx.moveTo(x + d, y + h); ctx.lineTo(x + d + h, y); } ctx.stroke(); ctx.restore();
    if (q >= 1 || q > 0.5) {
      const yy = y + h + 22 * u, k = clamp((q - 0.5) * 2);
      ctx.save(); ctx.strokeStyle = st.second; ctx.globalAlpha *= 0.8 * k; ctx.lineWidth = 1.5 * u; ctx.beginPath();
      ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); for (const xx of [x, x + w]) { ctx.moveTo(xx, yy - 9 * u); ctx.lineTo(xx, yy + 9 * u); ctx.moveTo(xx - 6 * u, yy + 6 * u); ctx.lineTo(xx + 6 * u, yy - 6 * u); } ctx.stroke(); ctx.restore();
    }
  },
  // 繪圖儀填色: 筆來回畫平行線,一條一條填滿;重點畫得密
  plothatch: () => (x, y, w, h, p, o) => {
    const gap = (o.hi ? 6 : 13) * u, n = Math.floor(h / gap), m = clamp(p) * n;
    ctx.save(); mul(); ctx.strokeStyle = ctx.fillStyle = o.color; ctx.lineWidth = 1.7 * u; ctx.lineCap = 'round';
    for (let k = 0; k < n && k < m; k++) {
      const yy = y + gap * (k + 0.5), f = clamp(m - k), a = k % 2 ? x + w : x, b = k % 2 ? x : x + w;
      ctx.beginPath(); ctx.moveTo(a, yy); ctx.lineTo(lerp(a, b, f), yy); ctx.stroke();
      ctx.beginPath(); ctx.arc(a, yy, 2 * u, 0, 7); ctx.fill();
    }
    ctx.restore();
  },
  // 等角立體塊: 正面、頂面、側面 (說明書插畫)
  iso: () => (x, y, w, h, p, o) => {
    const ww = w * ease.out(clamp(p)), d = 22 * u, dy = d * 0.55; if (ww < 2) return;
    ctx.save(); ctx.strokeStyle = st.fg; ctx.lineWidth = 4 * u; ctx.lineJoin = 'round';
    const face = (pts, fill) => { path(pts, true); ctx.fillStyle = fill; ctx.fill(); ctx.stroke(); };
    face([[x, y], [x + d, y - dy], [x + ww + d, y - dy], [x + ww, y]], o.hi ? mix(st.accent, '#FFFFFF', 0.45) : '#FFFFFF');
    face([[x + ww, y], [x + ww + d, y - dy], [x + ww + d, y + h - dy], [x + ww, y + h]], o.hi ? mix(st.accent, '#000000', 0.18) : '#DAD6CC');
    face([[x, y], [x + ww, y], [x + ww, y + h], [x, y + h]], o.hi ? st.accent : st.bg);
    ctx.restore();
  },
  // 孔版疊印: 平塗的專色上有墨粒掉點;重點是兩個專色錯位疊印
  overprint: () => (x, y, w, h, p, o) => {
    const ww = w * snap(clamp(p)); if (ww < 2) return;
    ctx.save(); mul();
    if (o.hi) { ctx.fillStyle = st.second; ctx.fillRect(x + 9 * u, y + 9 * u, ww, h); }
    ctx.fillStyle = o.color; ctx.globalAlpha *= 0.92; ctx.fillRect(x, y, ww, h); ctx.restore();
    ctx.save(); ctx.fillStyle = st.bg; ctx.globalAlpha *= 0.55;
    for (let k = 0, n = Math.round((ww * h) / (260 * u * u)); k < n; k++) ctx.fillRect(x + hsh(k, o.seed) * ww, y + hsh(k, o.seed + 1) * h, (1.5 + 2.5 * hsh(k, 3)) * u, (1.5 + 2.5 * hsh(k, 4)) * u);
    ctx.restore();
  },
  // 網點: 非重點是由大到小的網點,重點是實色加網點陰影
  dots: () => (x, y, w, h, p, o) => {
    const ww = w * ease.outBack(clamp(p)), s = 20 * u; if (ww < 2) return;
    const screen = (ox, oy, k0, k1) => {
      ctx.beginPath();
      for (let j = 0, yy = y + oy + s / 2; yy < y + oy + h; yy += s * 0.87, j++) for (let xx = x + ox + ((j % 2) * s) / 2 + s / 2; xx < x + ox + ww; xx += s) {
        const r = s * 0.6 * Math.sqrt(lerp(k0, k1, (xx - x - ox) / w)); ctx.moveTo(xx + r, yy); ctx.arc(xx, yy, r, 0, 7);
      }
      ctx.fill();
    };
    ctx.save(); ctx.beginPath(); ctx.rect(x - 2 * u, y - 2 * u, ww + 16 * u, h + 16 * u); ctx.clip();
    if (o.hi) { ctx.fillStyle = st.fg; screen(12 * u, 12 * u, 0.5, 0.5); ctx.fillStyle = o.color; ctx.fillRect(x, y, ww, h); } else { ctx.fillStyle = o.color; screen(0, 0, 0.95, 0.3); }
    ctx.restore();
  },
  // 漫畫色塊: 黑框、錯位陰影、班戴網點,砸下來時會回彈 (波普藝術)
  comic: () => (x, y, w, h, p, o) => {
    const ww = w * ease.outBack(clamp(p)); if (ww < 4) return;
    ctx.save(); ctx.fillStyle = '#111111'; ctx.fillRect(x + 12 * u, y + 12 * u, ww, h);
    ctx.fillStyle = o.color; ctx.fillRect(x, y, ww, h);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, ww, h); ctx.clip(); ctx.fillStyle = o.hi ? 'rgba(255,255,255,.3)' : st.second; const s = 22 * u; ctx.beginPath();
    for (let j = 0, yy = y; yy < y + h + s; yy += s * 0.87, j++) for (let xx = x + ((j % 2) * s) / 2; xx < x + ww + s; xx += s) { ctx.moveTo(xx + 6 * u, yy); ctx.arc(xx, yy, 6 * u, 0, 7); }
    ctx.fill(); ctx.restore();
    ctx.strokeStyle = '#111111'; ctx.lineWidth = 8 * u; ctx.lineJoin = 'miter'; ctx.strokeRect(x, y, ww, h); ctx.restore();
  },
  // 分段儀表: 一格一格點亮,沒亮的格子只有外框。cells 格數 / skew 斜切 / glow
  segments: (c = {}) => (x, y, w, h, p, o) => {
    const full = o.full || w, n = c.cells || 20, cw = full / n, lit = Math.round((w / full) * n * clamp(p)), g = (c.gap || 5) * u, sk = (c.skew || 0) * u;
    ctx.save();
    for (let k = 0; k < n; k++) {
      const X = x + k * cw + g / 2, cell = [[X + sk, y], [X + cw - g + sk, y], [X + cw - g, y + h], [X, y + h]];
      if (k < lit) { ctx.fillStyle = o.color; ctx.shadowColor = o.color; ctx.shadowBlur = (c.glow || 0) * u * (o.hi ? 1.4 : 0.6); ctx.globalAlpha = o.hi ? 1 : 0.75; path(cell, true); ctx.fill(); }
      else { ctx.shadowBlur = 0; ctx.globalAlpha = 0.3 * clamp(p * 4); ctx.strokeStyle = c.off || st.dim; ctx.lineWidth = 1.5 * u; path(cell, true); ctx.stroke(); }
    }
    ctx.restore();
  },
  // 字元方塊: 像終端機用 █ 和 ░ 畫的長條
  blocks: () => (x, y, w, h, p, o) => {
    const full = o.full || w, cw = h * 0.5, n = Math.floor(full / cw), lit = Math.round((w / full) * n * stepped(p, n));
    ctx.save();
    for (let k = 0; k < n; k++) {
      const X = x + k * cw;
      if (k < lit) { ctx.fillStyle = o.color; ctx.shadowColor = o.color; ctx.shadowBlur = 12 * u; ctx.fillRect(X, y, cw - 4 * u, h); }
      else { ctx.shadowBlur = 0; ctx.fillStyle = st.fg; ctx.globalAlpha = 0.28 * clamp(p * 4); for (let a = 0; a < 2; a++) for (let b = 0; b < 4; b++) ctx.fillRect(X + cw * (0.15 + a * 0.42), y + h * (0.08 + b * 0.25), 5 * u, 5 * u); ctx.globalAlpha = 1; }
    }
    ctx.restore();
  },
  // RPG 血條: 白框、黑底,裡面的色條有亮部和暗部,一格一格長
  hpbar: () => (x, y, w, h, p, o) => {
    const full = o.full || w, g = 8 * u, k = clamp(p * 4);
    ctx.save(); ctx.globalAlpha *= k; ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x, y, full, h); ctx.fillStyle = '#0B0E2E'; ctx.fillRect(x + g, y + g, full - 2 * g, h - 2 * g); ctx.globalAlpha /= k || 1;
    const ww = Math.round(((w - 4 * g) * stepped(p, 14)) / g) * g, ih = h - 4 * g; if (ww > 0) {
      ctx.fillStyle = o.color; ctx.fillRect(x + 2 * g, y + 2 * g, ww, ih);
      ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.fillRect(x + 2 * g, y + 2 * g, ww, g);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(x + 2 * g, y + 2 * g + ih - g, ww, g);
    }
    ctx.restore();
  },
  // 1-bit 圖樣: 黑框,非重點用灰階 (後製會變成點陣圖樣),重點全黑
  pattern: () => (x, y, w, h, p, o) => {
    const ww = w * stepped(p, 12); if (ww < 2) return;
    ctx.save(); ctx.fillStyle = o.hi ? st.fg : mix(st.fg, st.bg, [0.5, 0.72, 0.6][o.i % 3]); ctx.fillRect(x, y, ww, h);
    ctx.strokeStyle = st.fg; ctx.lineWidth = 8 * u; ctx.strokeRect(x, y, ww, h); ctx.restore();
  },
  // 霓虹燈管彎成的框,重點的框裡多一圈光
  tubebox: () => {
    const tube = LINE.tube();
    return (x, y, w, h, p, o) => {
      if (p <= 0) return; const r = h * 0.3, y0 = y + h * 0.12, hh = h * 0.76, pts = [];
      for (const [cx, cy, a0] of [[x + w - r, y0 + r, -Math.PI / 2], [x + w - r, y0 + hh - r, 0], [x + r, y0 + hh - r, Math.PI / 2], [x + r, y0 + r, Math.PI]]) for (let k = 0; k <= 6; k++) { const a = a0 + (k / 6) * (Math.PI / 2); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      pts.push([x + w - r - 26 * u, y0]);
      if (o.hi) { ctx.save(); ctx.globalAlpha *= 0.2 * flick(clamp(p)); ctx.fillStyle = o.color; ctx.shadowColor = o.color; ctx.shadowBlur = 40 * u; rr(ctx, x + 14 * u, y0 + 14 * u, w - 28 * u, hh - 28 * u, r * 0.6); ctx.fill(); ctx.restore(); }
      tube(pts, p, { color: o.color, w: 11 * u });
    };
  },
  // LED 燈條: 一排方形焊盤,底下一條走線;重點是點亮的琥珀色
  leds: () => (x, y, w, h, p, o) => {
    const full = o.full || w, n = 16, cw = full / n, s = Math.min(h * 0.62, cw * 0.72), lit = Math.round((w / full) * n * clamp(p)), cy = y + h / 2;
    ctx.save(); ctx.globalAlpha *= clamp(p * 4); ctx.strokeStyle = st.second; ctx.globalAlpha *= 0.55; ctx.lineWidth = 5 * u; ctx.beginPath(); ctx.moveTo(x, cy); ctx.lineTo(x + full, cy); ctx.stroke(); ctx.globalAlpha /= 0.55;
    for (let k = 0; k < n; k++) {
      const cx = x + cw * (k + 0.5), on = k < lit;
      ctx.shadowBlur = 0; ctx.fillStyle = '#0B3A28'; ctx.fillRect(cx - s / 2 - 3 * u, cy - s / 2 - 3 * u, s + 6 * u, s + 6 * u);
      ctx.fillStyle = on ? o.color : '#1C6B4B'; if (on && o.hi) { ctx.shadowColor = o.color; ctx.shadowBlur = 24 * u; }
      ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
    }
    ctx.restore();
  },
  // 銅版雕刻: 外框加平行的雕刻線;重點是實心 (默片字卡)
  engrave: () => (x, y, w, h, p, o) => {
    const ww = w * ease.inOut(clamp(p)); if (ww < 2) return;
    ctx.save(); ctx.strokeStyle = ctx.fillStyle = o.color; ctx.lineWidth = 3 * u;
    if (o.hi) { ctx.fillRect(x, y, ww, h); ctx.strokeStyle = st.bg; ctx.lineWidth = 2 * u; ctx.strokeRect(x + 8 * u, y + 8 * u, Math.max(0, ww - 16 * u), h - 16 * u); }
    else { ctx.strokeRect(x, y, ww, h); ctx.globalAlpha *= 0.7; ctx.lineWidth = 1.5 * u; ctx.beginPath(); for (let yy = y + 9 * u; yy < y + h - 4 * u; yy += 9 * u) { ctx.moveTo(x + 6 * u, yy); ctx.lineTo(x + ww - 6 * u, yy); } ctx.stroke(); }
    ctx.restore();
  },
  // 錄像帶色塊: 紅藍邊緣錯位,邊上有每格都不同的橫向撕裂
  chroma: () => (x, y, w, h, p, o) => {
    const ww = w * stepped(p, 10); if (ww < 2) return;
    ctx.save(); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= 0.8;
    ctx.fillStyle = '#ff2a3a'; ctx.fillRect(x - 6 * u, y, ww, h); ctx.fillStyle = '#00d8ff'; ctx.fillRect(x + 6 * u, y, ww, h); ctx.restore();
    ctx.fillStyle = o.color; ctx.fillRect(x, y, ww, h);
    for (let k = 0; k < 2; k++) ctx.fillRect(x + ww, y + hsh(FR, o.i, k) * (h - 8 * u), (10 + 40 * hsh(FR, k, o.i + 5)) * u, 6 * u);
    ctx.restore();
  },
  // 墨柱: 不是色塊。一片下濃上淡、邊緣暈開的淡墨,再加一筆側鋒濃墨和一筆枯筆。向上長
  wash: () => {
    const brush = LINE.brush({ wob: 1.5, k: 1 });
    return (x, y, w, h, p, o) => {
      const hh = h * ease.out(clamp(p / 0.8)), top = y + h - hh, bot = y + h, sd = o.seed * 17 + 3, tone = o.hi ? 0.78 : 0.32; if (hh < 6 * u) return;
      const N = 12, L = [], R = [];
      for (let i = 0; i <= N; i++) { const yy = bot - (hh * i) / N, k = 1 - 0.55 * Math.pow(i / N, 1.6); L.push([x + w * (1 - k) * 0.42 + (noise1(i * 0.8, sd) - 0.5) * w * 0.24, yy]); R.push([x + w - w * (1 - k) * 0.58 + (noise1(i * 0.8, sd + 5) - 0.5) * w * 0.24, yy]); }
      const g = ctx.createLinearGradient(0, bot, 0, top); g.addColorStop(0, rgba(o.color, tone)); g.addColorStop(0.65, rgba(o.color, tone * 0.72)); g.addColorStop(1, rgba(o.color, tone * 0.2));
      ctx.save(); mul(); ctx.filter = `blur(${Math.max(1, w * 0.085).toFixed(1)}px)`; ctx.fillStyle = g; path([...L, ...R.reverse()], true); ctx.fill(); ctx.restore();
      const q = clamp((p - 0.15) / 0.85);
      brush([[x + w * 0.16, bot], [x + w * 0.13, top + hh * 0.03]], q, { color: o.color, w: w * 0.3, tone: o.hi ? 0.92 : 0.5, dry: 0.22, seed: sd });
      brush([[x + w * 0.72, bot - hh * 0.02], [x + w * 0.76, top + hh * 0.1]], clamp((p - 0.3) / 0.7), { color: o.color, w: w * 0.4, tone: o.hi ? 0.7 : 0.36, dry: 0.8, seed: sd + 2 });
    };
  },
  // 剪紙條: 紙片有影子,末端剪成波浪,重點的紙條中間鏤空一排菱形
  papercut: () => (x, y, w, h, p, o) => {
    const ww = w * ease.outBack(clamp(p)), r = h / 6; if (ww < r * 2) return;
    ctx.save(); ctx.fillStyle = o.color; ctx.shadowColor = 'rgba(90,20,10,.3)'; ctx.shadowOffsetY = 7 * u; ctx.shadowBlur = 6 * u;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ww - r, y);
    for (let k = 0; k < 3; k++) ctx.arc(x + ww - r, y + r * (2 * k + 1), r, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(x, y + h); ctx.closePath(); ctx.fill(); ctx.shadowColor = 'transparent';
    if (o.hi) {
      ctx.fillStyle = st.bg; const d = h * 0.2, cy = y + h / 2;
      for (let xx = x + h * 0.6; xx < x + ww - h * 0.7; xx += h * 0.72) { path([[xx - d, cy], [xx, cy - d * 1.25], [xx + d, cy], [xx, cy + d * 1.25]], true); ctx.fill(); ctx.beginPath(); ctx.arc(xx + h * 0.36, cy, d * 0.24, 0, 7); ctx.fill(); }
    }
    ctx.restore();
  },
  // 印在紙上的墨: 平塗,邊緣墨色較重 (數據紙感)
  inkbar: () => (x, y, w, h, p, o) => {
    const ww = w * ease.outExpo(clamp(p)); if (ww < 1) return;
    ctx.save(); mul(); ctx.fillStyle = ctx.strokeStyle = o.color; ctx.globalAlpha *= o.hi ? 0.92 : 0.55; ctx.fillRect(x, y, ww, h);
    ctx.globalAlpha *= 0.5; ctx.lineWidth = 2.5 * u; ctx.strokeRect(x + 1.25 * u, y + 1.25 * u, Math.max(0, ww - 2.5 * u), h - 2.5 * u); ctx.restore();
  },
  // 蠟筆塗色: 來回亂塗,會塗出框外一點;外框另外描
  crayonfill: (c) => (x, y, w, h, p, o) => {
    c.line(zig(x + 4 * u, y + 6 * u, w - 8 * u, h - 12 * u, (o.hi ? 15 : 34) * u, 5 * u), clamp(p / 0.75), { color: o.color, w: (o.hi ? 13 : 9) * u, seed: o.seed * 7 });
    c.line([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], clamp((p - 0.4) / 0.6), { color: st.fg, w: 7 * u, seed: o.seed * 7 + 2 });
  },
};

// ═══ 編號記號 ═══════════════════════════════════════════════════════
function txt(s, cx, cy, size, color, fontFn, w = 900, o = {}) {
  ctx.save(); ctx.font = fontFn(w, size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  if (o.glow) { ctx.shadowColor = color; ctx.shadowBlur = o.glow * u; }
  if (o.outline) { ctx.strokeStyle = o.outline; ctx.lineWidth = o.ow * u; ctx.strokeText(s, cx, cy + size * 0.04); }
  ctx.fillStyle = color; ctx.fillText(s, cx, cy + size * 0.04); ctx.restore();
}
const pop = (cx, cy, p, f, back = true) => { ctx.save(); ctx.globalAlpha *= clamp(p * 3); const s = back ? 0.55 + 0.45 * ease.outBack(clamp(p)) : 1; ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy); f(); ctx.restore(); };
const circlePts = (cx, cy, r, turns = 1.06, a0 = -2.2, N = 40) => { const pts = []; for (let i = 0; i <= N; i++) { const a = a0 + (i / N) * turns * Math.PI * 2; pts.push([cx + Math.cos(a) * r * (1 + 0.04 * (i / N)), cy + Math.sin(a) * r]); } return pts; };
const pad2 = (n) => String(n).padStart(2, '0');
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'], CJKN = ['', '一', '二', '三', '四', '五', '六', '七', '八'];

export const BULLET = {
  // 實心圓,數字反白
  disc: (c = {}) => (n, cx, cy, s, p) => pop(cx, cy, p, () => { const col = st[c.color || 'accent']; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, s * 0.42, 0, 7); ctx.fill(); txt(n, cx, cy, s * 0.52, onColor(col), st.head); }, c.back !== false),
  // 實心方塊 (r 圓角 / color / skew 斜切)
  square: (c = {}) => (n, cx, cy, s, p) => pop(cx, cy, p, () => {
    const col = st[c.color || 'accent'], h = s * 0.42, sk = (c.skew || 0) * h; ctx.fillStyle = col;
    if (sk) { path([[cx - h + sk, cy - h], [cx + h + sk, cy - h], [cx + h - sk, cy + h], [cx - h - sk, cy + h]], true); ctx.fill(); } else { rr(ctx, cx - h, cy - h, h * 2, h * 2, (c.r || 0) * u); ctx.fill(); }
    txt(n, cx, cy, s * 0.56, c.ink || onColor(col), st.head);
  }, c.back !== false),
  // 用筆畫的圈,裡面寫數字。shadow = 灰色陰影
  ring: (c) => (n, cx, cy, s, p) => {
    if (c.shadow) { ctx.save(); ctx.globalAlpha *= 0.5 * clamp(p * 2); ctx.strokeStyle = st.second; ctx.lineWidth = 9 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx + 5 * u, cy + 6 * u, s * 0.44, 0.1, 2.3); ctx.stroke(); ctx.restore(); }
    c.line(circlePts(cx, cy, s * 0.44), p, { color: st[c.color || 'fg'], w: (c.pen || 6) * u, seed: n * 7 + 2 });
    ctx.save(); ctx.globalAlpha *= clamp((p - 0.3) * 3); txt(n, cx, cy, s * 0.56, st.fg, st.body, 700); ctx.restore();
  },
  // 圓、方、三角輪流,紅藍黃 (包豪斯)
  geo: () => (n, cx, cy, s, p) => pop(cx, cy, p, () => {
    const k = (n - 1) % 3, col = [st.accent, st.second, st.third][k], r = s * 0.44; ctx.fillStyle = col;
    if (k === 0) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); } else if (k === 1) ctx.fillRect(cx - r, cy - r, r * 2, r * 2); else { path([[cx, cy - r * 1.15], [cx + r * 1.15, cy + r], [cx - r * 1.15, cy + r]], true); ctx.fill(); }
    txt(n, cx, cy + (k === 2 ? r * 0.3 : 0), s * 0.48, onColor(col), st.head, 700);
  }, false),
  // 金線菱形 (裝飾藝術)
  diamond: () => (n, cx, cy, s, p) => pop(cx, cy, p, () => {
    const r = s * 0.52; ctx.strokeStyle = st.accent; ctx.lineWidth = 3 * u; path([[cx - r, cy], [cx, cy - r], [cx + r, cy], [cx, cy + r]], true); ctx.stroke();
    ctx.lineWidth = 1.5 * u; const q = r * 0.78; path([[cx - q, cy], [cx, cy - q], [cx + q, cy], [cx, cy + q]], true); ctx.stroke(); txt(n, cx, cy, s * 0.44, st.fg, st.head, 700);
  }, false),
  // 標號圓圈加引線 (藍圖)
  balloon: () => (n, cx, cy, s, p) => {
    const e = clamp(p); ctx.save(); ctx.strokeStyle = st.fg; ctx.lineWidth = 2.5 * u; ctx.beginPath(); ctx.arc(cx, cy, s * 0.42, -Math.PI / 2, -Math.PI / 2 + e * Math.PI * 2); ctx.stroke();
    if (e >= 1) { ctx.beginPath(); ctx.moveTo(cx + s * 0.42, cy); ctx.lineTo(cx + s * 0.62, cy); ctx.stroke(); ctx.fillStyle = st.fg; ctx.beginPath(); ctx.arc(cx + s * 0.62, cy, 4 * u, 0, 7); ctx.fill(); }
    ctx.globalAlpha *= clamp((p - 0.4) * 3); txt(n, cx, cy, s * 0.5, st.fg, st.small, 700); ctx.restore();
  },
  // 爆炸星形 (波普藝術)
  burst: () => (n, cx, cy, s, p) => pop(cx, cy, p, () => {
    const pts = []; for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2 - 0.2, r = s * (i % 2 ? 0.36 : 0.6); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
    ctx.save(); ctx.translate(7 * u, 7 * u); ctx.fillStyle = '#111111'; path(pts, true); ctx.fill(); ctx.restore();
    ctx.fillStyle = st.accent; path(pts, true); ctx.fill(); ctx.strokeStyle = '#111111'; ctx.lineWidth = 6 * u; ctx.lineJoin = 'round'; ctx.stroke();
    txt(n, cx, cy, s * 0.5, '#FFFFFF', st.body, 900, { outline: '#111111', ow: 6 });
  }),
  // 文字型記號: fmt(n) 回傳字串。key = 顏色 / font / glow / blink 重點項閃爍
  text: (c) => (n, cx, cy, s, p, o) => {
    ctx.save(); ctx.globalAlpha *= clamp(p * 3) * (c.blink && o.hi && Math.floor(T * 3) % 2 ? 0.25 : 1);
    txt(c.fmt(n), cx, cy, s * (c.size || 0.5), o.hi && c.hiKey ? st[c.hiKey] : st[c.key || 'accent'], st[c.font || 'small'], c.w || 700, { glow: c.glow }); ctx.restore();
  },
  // 霓虹圈
  tubering: () => { const tube = LINE.tube(); return (n, cx, cy, s, p) => { tube(circlePts(cx, cy, s * 0.42, 0.94, -1.2), p, { color: st.accent, w: 9 * u }); ctx.save(); ctx.globalAlpha *= flick(clamp(p)); txt(n, cx, cy, s * 0.5, '#FFFFFF', st.head, 700, { glow: 22 }); ctx.restore(); }; },
  // 金色焊盤,旁邊一小段走線 (電路板)
  pad: () => (n, cx, cy, s, p) => pop(cx, cy, p, () => {
    const h = s * 0.4; ctx.strokeStyle = st.second; ctx.lineWidth = 7 * u; ctx.beginPath(); ctx.moveTo(cx - h - 40 * u, cy); ctx.lineTo(cx - h, cy); ctx.stroke();
    ctx.fillStyle = st.second; rr(ctx, cx - h, cy - h, h * 2, h * 2, 8 * u); ctx.fill(); txt(n, cx, cy, s * 0.5, st.bg, st.head, 700);
  }, false),
  // 花瓣邊的紙圓片 (剪紙)
  coin: () => (n, cx, cy, s, p) => pop(cx, cy, p, () => {
    ctx.save(); ctx.fillStyle = st.fg; ctx.shadowColor = 'rgba(90,20,10,.3)'; ctx.shadowOffsetY = 6 * u; ctx.shadowBlur = 5 * u; ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; ctx.moveTo(cx + Math.cos(a) * s * 0.36 + s * 0.15, cy + Math.sin(a) * s * 0.36); ctx.arc(cx + Math.cos(a) * s * 0.36, cy + Math.sin(a) * s * 0.36, s * 0.15, 0, 7); }
    ctx.arc(cx, cy, s * 0.4, 0, 7); ctx.fill(); ctx.restore(); txt(n, cx, cy, s * 0.5, st.bg, st.head, 700);
  }),
  // 蠟筆塗的色塊
  blob: (c) => (n, cx, cy, s, p) => {
    const pts = []; for (let i = 0; i <= 60; i++) { const a = i * 0.9, r = s * 0.4 * (i / 60); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
    c.line(pts, p, { color: st.accent, w: 16 * u, seed: n * 5 }); ctx.save(); ctx.globalAlpha *= clamp((p - 0.5) * 3); txt(n, cx, cy, s * 0.56, st.bg, st.head, 700); ctx.restore();
  },
  // 一、二、三 (水墨): 楷書數字帶墨暈,重點項多一點朱紅
  cjk: () => (n, cx, cy, s, p, o) => {
    ctx.save(); ctx.globalAlpha *= clamp(p * 2);
    ctx.save(); ctx.filter = `blur(${(6 * u).toFixed(1)}px)`; ctx.globalAlpha *= 0.35; txt(CJKN[n] || n, cx, cy, s * 0.78, st.fg, st.head, 400); ctx.restore();
    txt(CJKN[n] || n, cx, cy, s * 0.78, st.fg, st.head, 400);
    if (o.hi) { ctx.fillStyle = st.accent; ctx.beginPath(); ctx.arc(cx - s * 0.5, cy - s * 0.3, 9 * u, 0, 7); ctx.fill(); }
    ctx.restore();
  },
  // 黑底大數字 (說明書的步驟編號)
  step: () => (n, cx, cy, s, p) => pop(cx, cy, p, () => { const h = s * 0.5; ctx.fillStyle = st.fg; rr(ctx, cx - h, cy - h, h * 2, h * 2, 14 * u); ctx.fill(); txt(n, cx, cy, s * 0.72, st.bg, st.head, 700); }, false),
};
BULLET.roman = () => BULLET.text({ fmt: (n) => `${ROMAN[n] || n}.`, key: 'fg', font: 'head', size: 0.62 });

// ═══ 箭頭 ═══════════════════════════════════════════════════════════
export const HEAD = {
  // 兩筆畫出來的箭頭
  two: (line, c = {}) => (x, y, a, p, o) => {
    const hd = Math.max(o.w * 5, 40 * u) * (c.k || 1);
    for (const s of [-1, 1]) line([[x, y], [x + Math.cos(a + Math.PI + s * 0.5) * hd, y + Math.sin(a + Math.PI + s * 0.5) * hd]], p, { ...o, seed: o.seed + 5 + s });
  },
  // 實心三角。k 大小 / outline 外框色 / wide 寬扁
  tri: (c = {}) => (x, y, a, p, o) => {
    const e = clamp(p); if (e <= 0) return;
    const L = Math.max(o.w * 4.5, 38 * u) * (c.k || 1) * (c.pop ? ease.outBack(e) : e), wd = L * (c.wide || 0.55), tx = x + Math.cos(a) * L * 0.35, ty = y + Math.sin(a) * L * 0.35;
    const bx = tx - Math.cos(a) * L, by = ty - Math.sin(a) * L, nx = -Math.sin(a), ny = Math.cos(a);
    ctx.save(); ctx.fillStyle = o.color; if (c.glow) { ctx.shadowColor = o.color; ctx.shadowBlur = c.glow * u; }
    path([[tx, ty], [bx + nx * wd, by + ny * wd], [bx - nx * wd, by - ny * wd]], true); ctx.fill();
    if (c.outline) { ctx.strokeStyle = c.outline; ctx.lineWidth = (c.ow || 6) * u; ctx.lineJoin = 'round'; ctx.stroke(); }
    ctx.restore();
  },
  // 開口的 V 形,可以連續兩個 (全息 / 科技)
  chev: (c = {}) => (x, y, a, p, o) => {
    const e = clamp(p); if (e <= 0) return; const hd = Math.max(o.w * 4, 30 * u);
    ctx.save(); ctx.globalAlpha *= e; ctx.strokeStyle = o.color; ctx.lineWidth = Math.max(3 * u, o.w * 0.5); ctx.lineCap = c.cap || 'butt'; ctx.lineJoin = 'miter';
    if (c.glow) { ctx.shadowColor = o.color; ctx.shadowBlur = c.glow * u; }
    for (let k = 0; k < (c.n || 1); k++) {
      const ox = x - Math.cos(a) * hd * 0.55 * k, oy = y - Math.sin(a) * hd * 0.55 * k;
      ctx.beginPath(); ctx.moveTo(ox + Math.cos(a + Math.PI + 0.6) * hd, oy + Math.sin(a + Math.PI + 0.6) * hd); ctx.lineTo(ox, oy); ctx.lineTo(ox + Math.cos(a + Math.PI - 0.6) * hd, oy + Math.sin(a + Math.PI - 0.6) * hd); ctx.stroke();
    }
    ctx.restore();
  },
  // 一撇: 毛筆由外往箭尖帶一筆 (水墨)
  flick: (line) => (x, y, a, p, o) => {
    const hd = Math.max(o.w * 6, 70 * u), b = a + Math.PI - 0.55;
    line([[x + Math.cos(b) * hd, y + Math.sin(b) * hd], [x + Math.cos(b) * hd * 0.3 + Math.cos(a) * 4 * u, y + Math.sin(b) * hd * 0.3], [x, y]], p, { ...o, w: o.w * 1.2, dry: 0.5, seed: o.seed + 9 });
  },
};

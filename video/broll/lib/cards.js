// cards.js — 通用圖卡引擎: 封面 + 5 種圖卡 × 30 種風格,含鏡頭運動 (camera) 與圖像 (icons.js)。
// 用法 (clip 的 index.html):  import { play } from '/lib/cards.js'; await play(await (await fetch('card.json')).json());
// card.json: { "style": "swiss", "type": "number|keyword|compare|list|bars", "dur": 4, ...內容 }
import * as B from './broll.js';
import { snap, wipeOut } from './styles.js';
import { pick } from './presets.js';
import * as M from './media.js';
import { KITS } from './kits.js';
import * as BT from './brushtext.js';
import { ICONS, drawIcon } from './icons.js';

let cv, ctx, W, H, A, u, alpha, st, T, FR, MUL, kit;
const { clamp, lerp, seg } = B;

const rgb = (hex) => { const h = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const lum = (hex) => { if (!/^#[0-9a-f]{6}$/i.test(hex)) return 0.5; const [r, g, b] = rgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
const onColor = (c) => (lum(c) > 0.55 ? '#111111' : '#FFFFFF');
const boil = () => (st.boil ? Math.floor(T * 6) : 0);

// ═══ 文字 ═══════════════════════════════════════════════════════════
function glyph(str, x, y, size, color) {
  const f = st.fx;
  ctx.save();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  const big = size >= 120 * u;
  if (f.off && big) {
    const k = clamp(size / (170 * u), 0.5, 1.2);
    ctx.save();
    if (f.mul && MUL) ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = f.off[2]; ctx.fillText(str, x + f.off[0] * u * k, y + f.off[1] * u * k);
    ctx.restore();
  }
  if (f.chroma) {
    const c = f.chroma * u * clamp(size / (100 * u), 0.6, 1.6);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= 0.85;
    ctx.fillStyle = '#ff2a3a'; ctx.fillText(str, x - c, y);
    ctx.fillStyle = '#00d8ff'; ctx.fillText(str, x + c, y);
    ctx.restore();
  }
  if (f.shadow) { ctx.shadowColor = f.shadow[1]; ctx.shadowOffsetX = ctx.shadowOffsetY = f.shadow[0] * u * 0.6; ctx.shadowBlur = f.shadow[0] * u * 0.4; }
  if (f.glow || (f.glowAccent && color === st.accent)) { ctx.shadowColor = color; ctx.shadowBlur = (f.glow || f.glowAccent) * u; }
  if (f.bleed) { ctx.save(); ctx.filter = `blur(${(f.bleed * u * clamp(size / (120 * u), 0.5, 2.4)).toFixed(1)}px)`; ctx.globalAlpha *= 0.4; ctx.fillStyle = color; ctx.fillText(str, x, y); ctx.restore(); }
  if (f.tube) {
    ctx.strokeStyle = color; ctx.shadowColor = color;
    ctx.lineWidth = Math.max(3 * u, size * 0.05); ctx.shadowBlur = 46 * u; ctx.strokeText(str, x, y);
    ctx.shadowBlur = 14 * u; ctx.strokeText(str, x, y);
    ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.2 * u, size * 0.014); ctx.strokeText(str, x, y);
  } else if (f.hollow && big) {
    ctx.strokeStyle = color; ctx.lineWidth = f.hollow * u * 1.6; ctx.strokeText(str, x, y);
  } else {
    if (f.outline && big) { ctx.strokeStyle = f.outline[1]; ctx.lineWidth = f.outline[0] * u * 2; ctx.strokeText(str, x, y); }
    ctx.fillStyle = color; ctx.fillText(str, x, y);
    if (st.bold) { ctx.shadowBlur = 0; ctx.strokeStyle = color; ctx.lineWidth = st.bold * u * clamp(size / (100 * u), 0.5, 3); ctx.strokeText(str, x, y); }
  }
  ctx.restore();
}

const SCR = '#%&@$<>/\\=+*';
function reveal(str, x0, y, size, w, p, color) {
  if (p <= 0) return;
  p = clamp(p);
  // 毛筆字: 不是整段淡入,而是照筆順一筆一筆寫出來 (brushtext.js)
  if (st.reveal === 'write') { BT.write(ctx, str, x0, y, size, p, color, glyph, { dry: st.fx.dry, ...kit.text, boil: st.boil ? Math.floor(T * 6) % 4 : 0 }); return; }
  const e = st.ease(p), cx = x0 + w / 2, cy = y - size * 0.35, a0 = ctx.globalAlpha;
  const zoom = (s) => { ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy); };
  ctx.save();
  switch (st.reveal) {
    case 'rise':
      ctx.beginPath(); ctx.rect(x0 - size, y - size * 1.08, w + size * 2, size * 1.36); ctx.clip();
      ctx.translate(0, (1 - snap(p)) * size * 1.3); break;
    case 'wipe':
      ctx.beginPath(); ctx.rect(x0 - size * 0.15, y - size * 1.2, (w + size * 0.3) * p, size * 1.7); ctx.clip(); break;
    case 'type': {
      const ch = [...str], n = Math.round(ch.length * p);
      str = ch.slice(0, n).join('') + (st.cursor && p < 1 ? '█' : ''); break;
    }
    case 'pop': ctx.globalAlpha = a0 * clamp(p * 3); zoom(0.5 + 0.5 * B.ease.outBack(p)); break;
    case 'stamp': ctx.globalAlpha = a0 * clamp(p * 4); zoom(1.35 - 0.35 * B.ease.out(p)); break;
    case 'flicker': ctx.globalAlpha = a0 * (p < 0.14 ? 1 : p < 0.3 ? 0.08 : p < 0.45 ? 0.7 : p < 0.56 ? 0.12 : 1); break;
    case 'unfold': {
      const k = B.ease.inOut(p);
      ctx.beginPath(); ctx.rect(cx - (w / 2 + size * 0.2) * k, y - size * 1.2, (w + size * 0.4) * k, size * 1.7); ctx.clip(); break;
    }
    case 'scramble': {
      const ch = [...str], n = Math.floor(ch.length * p);
      str = ch.map((c, i) => (i < n || c === ' ' ? c : SCR[Math.floor(B.mulberry(FR * 131 + i * 17 + 3)() * SCR.length)])).join('');
      ctx.globalAlpha = a0 * clamp(p * 4); break;
    }
    case 'blur': ctx.filter = `blur(${((1 - B.ease.out(p)) * 16 * u).toFixed(2)}px)`; ctx.globalAlpha = a0 * clamp(p * 1.6); break;
    case 'slide': ctx.globalAlpha = a0 * clamp(p * 4); ctx.translate(-(1 - e) * 140 * u, 0); break;
    default: ctx.globalAlpha = a0 * B.ease.out(p); ctx.translate(0, (1 - e) * 28 * u);
  }
  glyph(str, x0, y, size, color);
  ctx.restore();
}

const DURS = { rise: 0.5, pop: 0.45, stamp: 0.3, flicker: 0.55, unfold: 0.55, blur: 0.7, slide: 0.4 };
// 畫一段文字: 處理對齊、進場、強調記號。回傳文字框 { x, y, w, h, base, size }
function label(str, x, y, size, t0, o = {}) {
  str = String(str); if (st.upper) str = str.toUpperCase();
  const font = (o.font || st.body)(o.w || 700, size);
  ctx.font = font;
  const w = ctx.measureText(o.ref != null ? (st.upper ? String(o.ref).toUpperCase() : String(o.ref)) : str).width;
  const al = o.align || st.align;
  const x0 = al === 'center' ? x - w / 2 : al === 'right' ? x - w : x;
  const n = [...str].length;
  const dur = st.reveal === 'write' ? BT.dur(n, size >= 200 * u) : o.dur || { wipe: clamp(n * 0.07, 0.35, 0.9), type: clamp(n * 0.06, 0.3, 1), scramble: clamp(n * 0.08, 0.5, 1) }[st.reveal] || DURS[st.reveal] || 0.45;
  let color = o.color || st.fg;
  const box = { x: x0, y: y - size * 0.9, w, h: size * 1.1, base: y, size };
  if (o.mark) color = markPre(box, seg(T, t0 - 0.15, t0 + 0.2), color);
  ctx.font = font;
  reveal(str, x0, y, size, w, seg(T, t0, t0 + dur), color);
  if (o.mark) markPost(box, seg(T, t0 + dur * 0.7, t0 + dur * 0.7 + 0.45));
  return box;
}

function fitOne(str, fontFn, w, maxW, max, min) {
  str = st.upper ? String(str).toUpperCase() : String(str);
  let s = max;
  for (; s > min; s -= 4 * u) { ctx.font = fontFn(w, s); if (ctx.measureText(str).width <= maxW) break; }
  return Math.max(s, min);
}

// ═══ 強調記號 ═══════════════════════════════════════════════════════
function markPre(b, p, color) {
  const m = st.mark, pad = Math.min(b.size * 0.14, 26 * u), e = snap(p);
  if (m !== 'block' && m !== 'invert' && m !== 'banner') return color;
  if (p <= 0) return m === 'invert' ? st.bg : m === 'banner' ? st.bg : onColor(st.accent);
  ctx.save();
  const x = b.x - pad * 1.6, y = b.base - b.size * 0.86 - pad * 0.4, w = b.w + pad * 3.2, h = b.size * 1.02 + pad * 1.2;
  if (m === 'banner') {
    const cx = x + w / 2, hw = (w / 2 + pad * 2.2) * e, t = pad * 1.6;
    ctx.fillStyle = st.fg; ctx.shadowColor = 'rgba(90,20,10,.3)'; ctx.shadowOffsetY = 8 * u; ctx.shadowBlur = 6 * u;
    ctx.beginPath();
    ctx.moveTo(cx - hw, y); ctx.lineTo(cx + hw, y); ctx.lineTo(cx + hw - t, y + h / 2); ctx.lineTo(cx + hw, y + h);
    ctx.lineTo(cx - hw, y + h); ctx.lineTo(cx - hw + t, y + h / 2); ctx.closePath(); ctx.fill();
  } else {
    ctx.fillStyle = m === 'invert' ? st.fg : st.accent;
    if (st.fx.glow) { ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = st.fx.glow * u; }
    ctx.fillRect(x, y, w * e, h);
  }
  ctx.restore();
  return m === 'block' ? onColor(st.accent) : st.bg;
}

function markPost(b, p) {
  if (p <= 0) return;
  const m = st.mark, pad = b.size * 0.14, e = snap(p), cx = b.x + b.w / 2;
  const center = st.align === 'center';
  const th = clamp(b.size * 0.09, 8 * u, 36 * u), yu = b.base + b.size * 0.17;
  ctx.save();
  if (m === 'bar') {
    ctx.fillStyle = st.accent;
    const w = b.w * e; ctx.fillRect(center ? cx - w / 2 : b.x, yu, w, th);
  } else if (m === 'tubebar') {
    ctx.strokeStyle = st.accent; ctx.shadowColor = st.accent; ctx.shadowBlur = 30 * u; ctx.lineWidth = 7 * u; ctx.lineCap = 'round';
    const w = b.w * e; ctx.beginPath(); ctx.moveTo(cx - w / 2, yu + 10 * u); ctx.lineTo(cx + w / 2, yu + 10 * u); ctx.stroke(); ctx.stroke();
  } else if (m === 'hand') {
    kit.line([[b.x - pad, yu + 6 * u], [b.x + b.w + pad, yu - 4 * u]], p, { color: st.accent, w: (st.pen || 8) * u * 1.2, seed: 21 });
  } else if (m === 'brush') {
    // 一筆枯墨橫過主字下方,朱紅印章落在筆畫收尾處
    kit.line([[b.x - pad * 2, yu + 20 * u], [b.x + b.w * 0.55, yu + 30 * u], [b.x + b.w + pad * 3, yu + 8 * u]], clamp(p / 0.7), { color: st.fg, w: clamp(b.size * 0.16, 22 * u, 60 * u), seed: 21, dry: 0.62, tone: 0.8 });
    if (!sealDone) seal(Math.min(b.x + b.w + pad * 2, A.x + A.w - 84 * u), yu + 50 * u, 84 * u, clamp((p - 0.6) / 0.4));
  } else if (m === 'hl') {
    if (MUL) ctx.globalCompositeOperation = 'multiply'; else ctx.globalAlpha *= 0.45;
    ctx.fillStyle = st.accent; ctx.fillRect(b.x - pad, b.y + b.h * 0.38, (b.w + pad * 2) * e, b.h * 0.56);
  } else if (m === 'box' || m === 'stamp') {
    const x = b.x - pad * 1.6, y = b.y - pad * 0.3, w = b.w + pad * 3.2, h = b.h + pad;
    ctx.strokeStyle = st.accent; ctx.lineJoin = 'round';
    if (m === 'stamp') {
      ctx.globalAlpha *= clamp(p * 4) * 0.9; if (MUL) ctx.globalCompositeOperation = 'multiply';
      const s = 1.5 - 0.5 * B.ease.out(clamp(p * 2.5));
      ctx.translate(cx, y + h / 2); ctx.rotate(-0.07); ctx.scale(s, s); ctx.translate(-cx, -(y + h / 2));
      ctx.lineWidth = 10 * u; B.rr(ctx, x, y, w, h, 18 * u); ctx.stroke();
      ctx.lineWidth = 3 * u; B.rr(ctx, x + 14 * u, y + 14 * u, w - 28 * u, h - 28 * u, 10 * u); ctx.stroke();
    } else {
      if (st.fx.glow) { ctx.shadowColor = st.accent; ctx.shadowBlur = st.fx.glow * u; }
      const L = 2 * (w + h); ctx.lineWidth = 5 * u; ctx.setLineDash([L * e, L]); ctx.strokeRect(x, y, w, h);
    }
  } else if (m === 'rule2') {
    ctx.fillStyle = st.accent;
    const w1 = b.w * 1.05 * e, w2 = b.w * 0.6 * e;
    ctx.fillRect(cx - w1 / 2, yu + 6 * u, w1, 5 * u); ctx.fillRect(cx - w2 / 2, yu + 24 * u, w2, 2.5 * u);
  } else if (m === 'seal') {
    const s = clamp(b.size * 0.4, 60 * u, 130 * u);
    seal(Math.min(b.x + b.w + pad * 1.4, A.x + A.w - s), b.base - s * 0.2, s, p);
  }
  ctx.restore();
}

// ═══ 線條 ═══════════════════════════════════════════════════════════
function line(x0, y0, x1, y1, p, color, width, seed = 1, extra) {
  if (p <= 0) return;
  kit.line([[x0, y0], [x1, y1]], p, { color, w: width, seed, ...extra });
}
function arrow(x0, y0, x1, y1, p, color, width, seed = 1) {
  if (p <= 0) return;
  (kit.arrowLine || kit.line)([[x0, y0], [x1, y1]], clamp(p / 0.75), { color, w: width, seed });
  const q = clamp((p - 0.75) / 0.25); if (q <= 0) return;
  kit.head(x1, y1, Math.atan2(y1 - y0, x1 - x0), q, { color, w: width, seed });
}
function ring(b, p, color, width, seed = 11) {
  if (p <= 0) return;
  const cx = b.x + b.w / 2, cy = b.base - b.size * 0.32, rx = b.w / 2 + 70 * u, ry = b.size * 0.95;
  const pts = [], N = 72;
  for (let i = 0; i <= N; i++) { const s = i / N, a = -2.3 + s * 1.07 * Math.PI * 2, r = 1 + 0.05 * s; pts.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]); }
  kit.line(pts, p, { color, w: width, seed, ...kit.ringO });
}
// 朱紅印章 (白文: 紅底上留出紙色的筆畫),邊緣略不規則、有印泥斑點
let sealDone = false;
function seal(x, y, s, p) {
  if (p <= 0) return; sealDone = true;
  ctx.save(); ctx.globalAlpha *= clamp(p * 2.5); const k = 1.25 - 0.25 * B.ease.out(clamp(p * 2));
  ctx.translate(x + s / 2, y + s / 2); ctx.rotate(-0.04); ctx.scale(k, k); ctx.translate(-s / 2, -s / 2);
  if (MUL) ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = st.accent; ctx.beginPath();
  const N = 28; for (let i = 0; i < N; i++) { const t = i / N * 4, e = Math.floor(t), f = t - e, j = (M.hsh(i, 91) - 0.5) * s * 0.035;
    const pt = e === 0 ? [f * s, j] : e === 1 ? [s + j, f * s] : e === 2 ? [s - f * s, s + j] : [j, s - f * s]; i ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1]); }
  ctx.closePath(); ctx.fill();
  ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = st.bg; const w = s * 0.075;
  ctx.fillRect(s * 0.18, s * 0.2, s * 0.64, w); ctx.fillRect(s * 0.18, s * 0.46, s * 0.64, w); ctx.fillRect(s * 0.18, s * 0.74, s * 0.64, w);
  ctx.fillRect(s * 0.46, s * 0.2, w, s * 0.6); ctx.fillRect(s * 0.18, s * 0.2, w, s * 0.3); ctx.fillRect(s * 0.75, s * 0.2, w, s * 0.3);
  for (let i = 0; i < 26; i++) ctx.fillRect(M.hsh(i, 5) * s, M.hsh(i, 6) * s, (1 + 3 * M.hsh(i, 7)) * u, (1 + 3 * M.hsh(i, 8)) * u);
  ctx.restore();
}
// 直書: 一個字一個字往下排。回傳最後一個字的下緣
function vcol(str, cx, y0, size, t0, color, fontFn, wgt = 700) {
  const ch = [...String(str)].filter((c) => c.trim()); let y = y0 + size;
  ch.forEach((c, i) => { label(c, cx, y, size, t0 + i * 0.08, { align: 'center', font: fontFn || st.body, w: wgt, color, dur: 0.5 }); y += size * 1.16; });
  return y - size * 0.9;
}

// ═══ 背景紋理 ═══════════════════════════════════════════════════════
const DYNAMIC = new Set(['shapes', 'circles', 'hud', 'osd']);
let bgCache = null;
function vignette(g, a, r0 = 0.45) {
  const gr = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * r0, W / 2, H / 2, Math.hypot(W, H) * 0.62);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${a})`);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
}
function texStatic(g) {
  const r = B.mulberry(77);
  g.fillStyle = st.bg; g.fillRect(0, 0, W, H);
  switch (st.tex) {
    case 'grid6': {
      const m = A.x, c = 6, w = (W - 2 * m) / c; g.fillStyle = st.grid;
      for (let i = 0; i <= c; i++) g.fillRect(Math.round(m + i * w), 0, Math.max(1, 1.5 * u), H); break;
    }
    case 'sheen': {
      const gr = g.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(0.45, 'rgba(255,255,255,0)');
      gr.addColorStop(0.62, 'rgba(255,255,255,.75)'); gr.addColorStop(0.8, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H); break;
    }
    case 'dots': {
      g.fillStyle = 'rgba(40,35,30,.14)'; const s = 54 * u;
      for (let y = s / 2; y < H; y += s) for (let x = s / 2; x < W; x += s) g.fillRect(x, y, 2.5 * u, 2.5 * u); break;
    }
    case 'slate': {
      for (let i = 0; i < 9; i++) {
        const x = r() * W, y = r() * H, rad = (200 + r() * 420) * u;
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, 'rgba(255,255,255,.055)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      }
      vignette(g, 0.3); break;
    }
    case 'bluegrid': {
      const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#2A58A6'); gr.addColorStop(1, '#18336B');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      const s = 54 * u;
      for (let i = 0, x = 0; x < W; x += s, i++) { g.fillStyle = `rgba(231,240,249,${i % 5 ? 0.07 : 0.16})`; g.fillRect(x, 0, u, H); }
      for (let i = 0, y = 0; y < H; y += s, i++) { g.fillStyle = `rgba(231,240,249,${i % 5 ? 0.07 : 0.16})`; g.fillRect(0, y, W, u); }
      g.strokeStyle = 'rgba(231,240,249,.5)'; g.lineWidth = 3 * u; g.strokeRect(36 * u, 36 * u, W - 72 * u, H - 72 * u); break;
    }
    case 'lamp': {
      const gr = g.createRadialGradient(W * 0.4, H * 0.4, W * 0.2, W / 2, H / 2, H * 0.75);
      gr.addColorStop(0, 'rgba(255,250,235,.5)'); gr.addColorStop(1, 'rgba(70,50,20,.22)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H); break;
    }
    case 'frame': g.strokeStyle = st.fg; g.lineWidth = 3 * u; g.strokeRect(44 * u, 44 * u, W - 88 * u, H - 88 * u); break;
    case 'riso': {
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = st.second; g.beginPath(); g.arc(W * 0.8, A.y + 120 * u, 330 * u, 0, 7); g.fill();
      g.fillStyle = st.accent; g.globalAlpha = 0.85; g.fillRect(0, H * 0.86, W, H * 0.14);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; break;
    }
    case 'halftone': {
      g.fillStyle = st.second; const s = 30 * u;
      for (let j = 0, y = H * 0.6; y < H + s; y += s * 0.87, j++) for (let x = (j % 2) * s / 2; x < W + s; x += s) {
        const k = clamp((y - H * 0.6) / (H * 0.4) * 0.8 + (x / W) * 0.35 - 0.1); if (k <= 0.02) continue;
        g.beginPath(); g.arc(x, y, s * 0.52 * Math.sqrt(k), 0, 7); g.fill();
      }
      break;
    }
    case 'benday': {
      g.fillStyle = st.accent; const s = 34 * u;
      for (let j = 0, y = 0; y < H; y += s * 0.87, j++) for (let x = (j % 2) * s / 2; x < W + s; x += s) {
        if (x / W + (1 - y / H) * 1.1 < 1.5) continue; g.beginPath(); g.arc(x, y, 9.5 * u, 0, 7); g.fill();
      }
      g.fillStyle = st.second; g.fillRect(0, H * 0.9, W, H * 0.1); g.fillStyle = '#111'; g.fillRect(0, H * 0.9 - 10 * u, W, 10 * u); break;
    }
    case 'sunburst': {
      g.strokeStyle = st.accent; g.lineWidth = 2 * u; g.globalAlpha = 0.13;
      for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * 160 * u, A.cy + Math.sin(a) * 160 * u); g.lineTo(W / 2 + Math.cos(a) * H, A.cy + Math.sin(a) * H); g.stroke(); }
      g.globalAlpha = 0.9; g.lineWidth = 4 * u; g.strokeRect(46 * u, 46 * u, W - 92 * u, H - 92 * u);
      g.lineWidth = 1.5 * u; g.strokeRect(62 * u, 62 * u, W - 124 * u, H - 124 * u); g.globalAlpha = 1; break;
    }
    case 'slabs': {
      g.fillStyle = st.second; g.beginPath(); g.arc(W * 0.84, A.y + 40 * u, 150 * u, 0, 7); g.fill();
      g.fillStyle = st.accent; g.beginPath(); g.moveTo(0, H * 0.845); g.lineTo(W, H * 0.775); g.lineTo(W, H); g.lineTo(0, H); g.fill();
      g.fillStyle = st.fg; g.beginPath(); g.moveTo(0, H * 0.87); g.lineTo(W, H * 0.8); g.lineTo(W, H); g.lineTo(0, H); g.fill(); break;
    }
    case 'hairgrid': {
      const gr = g.createRadialGradient(W / 2, -H * 0.1, 0, W / 2, -H * 0.1, H * 0.8);
      const [a, b, c] = rgb(st.accent); gr.addColorStop(0, `rgba(${a},${b},${c},.28)`); gr.addColorStop(1, `rgba(${a},${b},${c},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(255,255,255,.045)'; const s = 108 * u;
      for (let x = s; x < W; x += s) g.fillRect(x, 0, u, H); for (let y = s; y < H; y += s) g.fillRect(0, y, W, u); break;
    }
    case 'news': {
      g.fillStyle = st.accent;
      for (const [o, w] of [[0, 46], [80, 18]]) { g.beginPath(); g.moveTo(W - (200 + o) * u, 0); g.lineTo(W - (200 + o - w) * u, 0); g.lineTo(W - (330 + o - w) * u, A.y * 0.8); g.lineTo(W - (330 + o) * u, A.y * 0.8); g.fill(); }
      g.fillStyle = '#22262C'; g.fillRect(0, H * 0.81, W, 120 * u); g.fillStyle = st.accent; g.fillRect(0, H * 0.81, 28 * u, 120 * u);
      g.fillStyle = st.second; g.fillRect(0, H * 0.81 + 120 * u, W, 8 * u); break;
    }
    case 'dialog': {
      for (let i = 0; i < 10; i++) { g.fillStyle = `rgb(${27 - i * 2},${31 - i * 2},${95 - i * 6})`; g.fillRect(0, (H / 10) * i, W, H / 10 + 1); }
      const x = A.x - 44 * u, y = A.y - 30 * u, w = A.w + 88 * u, h = A.h + 60 * u;
      g.fillStyle = 'rgba(14,18,70,.92)'; B.rr(g, x, y, w, h, 30 * u); g.fill();
      g.strokeStyle = '#FFFFFF'; g.lineWidth = 12 * u; B.rr(g, x, y, w, h, 30 * u); g.stroke();
      g.strokeStyle = '#8FA0C8'; g.lineWidth = 5 * u; B.rr(g, x + 16 * u, y + 16 * u, w - 32 * u, h - 32 * u, 18 * u); g.stroke(); break;
    }
    case 'onebit': {
      const gr = g.createLinearGradient(0, H * 0.72, 0, H); gr.addColorStop(0, 'rgba(22,22,26,0)'); gr.addColorStop(1, 'rgba(22,22,26,.85)');
      g.fillStyle = gr; g.fillRect(0, H * 0.72, W, H * 0.28);
      const g2 = g.createLinearGradient(0, 0, 0, A.y); g2.addColorStop(0, 'rgba(22,22,26,.5)'); g2.addColorStop(1, 'rgba(22,22,26,0)');
      g.fillStyle = g2; g.fillRect(0, 0, W, A.y); break;
    }
    case 'brick': {
      g.fillStyle = 'rgba(255,255,255,.035)'; const bh = 70 * u, bw = 210 * u;
      for (let j = 0, y = 0; y < H; y += bh, j++) { g.fillRect(0, y, W, 2 * u); for (let x = (j % 2) * bw / 2; x < W; x += bw) g.fillRect(x, y, 2 * u, bh); }
      vignette(g, 0.55, 0.3); break;
    }
    case 'pcb': {
      const s = 54 * u; g.lineCap = 'round'; g.lineJoin = 'round';
      for (let i = 0; i < 16; i++) {
        let x = Math.round(r() * W / s) * s, y = Math.round(r() * H / s) * s; const pts = [[x, y]];
        for (let k = 0; k < 4; k++) { const d = Math.floor(r() * 4), len = (2 + Math.floor(r() * 6)) * s; x += [len, 0, len, -len][d]; y += [0, len, len, len][d]; pts.push([x, y]); }
        g.strokeStyle = '#1C6B4B'; g.lineWidth = 11 * u; g.beginPath(); pts.forEach(([a, b], k) => (k ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke();
        for (const [a, b] of [pts[0], pts[pts.length - 1]]) { g.fillStyle = st.second; g.beginPath(); g.arc(a, b, 15 * u, 0, 7); g.fill(); g.fillStyle = st.bg; g.beginPath(); g.arc(a, b, 6 * u, 0, 7); g.fill(); }
      }
      g.fillStyle = 'rgba(15,74,51,.55)'; g.fillRect(A.x - 30 * u, A.y, A.w + 60 * u, A.h); break;
    }
    case 'cardframe': {
      g.strokeStyle = st.fg; g.globalAlpha = 0.8; g.lineWidth = 5 * u; g.strokeRect(64 * u, 64 * u, W - 128 * u, H - 128 * u);
      g.lineWidth = 1.5 * u; g.strokeRect(84 * u, 84 * u, W - 168 * u, H - 168 * u);
      g.fillStyle = st.fg;
      for (const [x, y] of [[74, 74], [W / u - 74, 74], [74, H / u - 74], [W / u - 74, H / u - 74]]) { g.save(); g.translate(x * u, y * u); g.rotate(Math.PI / 4); g.fillRect(-16 * u, -16 * u, 32 * u, 32 * u); g.restore(); }
      g.globalAlpha = 1; break;
    }
    case 'rice': {
      g.strokeStyle = 'rgba(120,95,60,.07)'; g.lineWidth = 1.2 * u;
      for (let i = 0; i < 700; i++) { const x = r() * W, y = r() * H, a = r() * 6.28, l = (10 + r() * 40) * u; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
      for (const [x, y, rad, al] of [[W * 0.86, H * 0.84, 520, 0.2], [W * 0.1, H * 0.1, 380, 0.1], [W * 0.62, H * 0.9, 300, 0.16]]) {
        const gr = g.createRadialGradient(x, y, 0, x, y, rad * u); gr.addColorStop(0, `rgba(40,38,36,${al})`); gr.addColorStop(0.6, `rgba(40,38,36,${al * 0.45})`); gr.addColorStop(1, 'rgba(40,38,36,0)');
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      }
      break;
    }
    case 'scallop': {
      g.fillStyle = st.fg; g.shadowColor = 'rgba(90,20,10,.28)'; g.shadowOffsetY = 8 * u; g.shadowBlur = 6 * u;
      const rad = 46 * u;
      g.beginPath(); for (let x = rad; x < W + rad; x += rad * 2) { g.moveTo(x + rad, 0); g.arc(x, 0, rad, 0, Math.PI); } g.fill();
      g.shadowOffsetY = -4 * u;
      g.beginPath(); for (let x = rad; x < W + rad; x += rad * 2) { g.moveTo(x + rad, H); g.arc(x, H, rad, Math.PI, 0); } g.fill();
      g.shadowColor = 'transparent'; g.fillStyle = st.bg;
      for (let x = rad; x < W + rad; x += rad * 2) { g.beginPath(); g.arc(x, 14 * u, 9 * u, 0, 7); g.fill(); g.beginPath(); g.arc(x, H - 14 * u, 9 * u, 0, 7); g.fill(); }
      break;
    }
  }
}
function texDynamic(t) {
  switch (st.tex) {
    case 'shapes': {
      const e = snap(seg(t, 0, 0.7));
      ctx.fillStyle = st.accent; ctx.beginPath(); ctx.arc(W * 0.93 + (1 - e) * 500 * u, A.y - 70 * u, 190 * u, 0, 7); ctx.fill();
      ctx.fillStyle = st.second; ctx.fillRect(-60 * u, H * 0.84 + (1 - e) * 500 * u, 330 * u, 330 * u);
      ctx.fillStyle = st.third; ctx.beginPath(); const bx = W * 0.62, by = H * 0.99 + (1 - e) * 500 * u;
      ctx.moveTo(bx, by); ctx.lineTo(bx + 360 * u, by); ctx.lineTo(bx + 180 * u, by - 310 * u); ctx.fill(); break;
    }
    case 'circles': {
      const s = 135 * u; ctx.fillStyle = st.second; ctx.globalAlpha = 0.2;
      for (let j = 0, y = s / 2; y < H + s; y += s, j++) {
        const off = ((t * 14 * u * (j % 2 ? 1 : -1)) % s + s) % s;
        for (let i = -1, x = -s + off; x < W + s; x += s, i++) {
          const k = (i * 7 + j * 13) & 3; ctx.beginPath();
          if (k === 0) ctx.arc(x, y, s * 0.42, 0, 7); else if (k === 1) ctx.arc(x, y, s * 0.42, 0, Math.PI); else if (k === 2) ctx.arc(x, y, s * 0.42, Math.PI / 2, Math.PI * 1.5); else ctx.arc(x, y, s * 0.16, 0, 7);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1; break;
    }
    case 'hud': {
      ctx.fillStyle = 'rgba(63,214,194,.06)'; const s = 90 * u;
      for (let x = 0; x < W; x += s) ctx.fillRect(x, 0, u, H); for (let y = 0; y < H; y += s) ctx.fillRect(0, y, W, u);
      ctx.strokeStyle = st.second; ctx.lineWidth = 4 * u; ctx.shadowColor = st.second; ctx.shadowBlur = 14 * u;
      const L = 70 * u, x0 = A.x - 30 * u, y0 = A.y - 20 * u, x1 = A.x + A.w + 30 * u, y1 = A.y + A.h + 20 * u;
      for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { ctx.beginPath(); ctx.moveTo(x + sx * L, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * L); ctx.stroke(); }
      ctx.globalAlpha = 0.6; ctx.lineWidth = 3 * u;
      ctx.beginPath(); ctx.arc(x1 - 90 * u, y1 - 90 * u, 54 * u, t * 1.6, t * 1.6 + 4.2); ctx.stroke();
      ctx.beginPath(); ctx.arc(x1 - 90 * u, y1 - 90 * u, 36 * u, -t * 2.4, -t * 2.4 + 2.2); ctx.stroke();
      ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.fillStyle = st.dim; ctx.font = st.small(400, 28 * u); ctx.textAlign = 'left';
      ctx.fillText(`SCAN ${String(Math.floor(t * 30)).padStart(4, '0')}`, x0 + 16 * u, y0 - 18 * u); break;
    }
    case 'osd': {
      const gr = ctx.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#161C3D'); gr.addColorStop(1, '#0B0E20'); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = st.fg; ctx.font = st.small(700, 46 * u); ctx.textAlign = 'left';
      ctx.fillText('PLAY ▶', A.x, A.y - 50 * u);
      const s = Math.floor(t), fr = Math.floor((t - s) * 30);
      ctx.fillText(`SP 0:00:${String(s).padStart(2, '0')}:${String(fr).padStart(2, '0')}`, A.x, A.y + A.h + 90 * u); break;
    }
  }
}
function paintBg(t) {
  if (!bgCache) { bgCache = document.createElement('canvas'); bgCache.width = W; bgCache.height = H; const g = bgCache.getContext('2d'); g.save(); texStatic(g); g.restore(); }
  ctx.drawImage(bgCache, 0, 0);
  if (DYNAMIC.has(st.tex)) { ctx.save(); texDynamic(t); ctx.restore(); }
}

// ═══ 後製 ═══════════════════════════════════════════════════════════
const tiles = {};
function noiseTile(key, color, density, dot) {
  if (tiles[key]) return tiles[key];
  const c = document.createElement('canvas'); c.width = c.height = 320; const g = c.getContext('2d'), r = B.mulberry(key.length * 97 + 5);
  g.fillStyle = color;
  for (let i = 0; i < 320 * 320 * density; i++) { g.globalAlpha = 0.25 + r() * 0.75; g.fillRect(r() * 320, r() * 320, dot * (0.5 + r()), dot * (0.5 + r())); }
  return (tiles[key] = ctx.createPattern(c, 'repeat'));
}
let tmp = null;
function small(k) {
  const w = Math.ceil(W / k), h = Math.ceil(H / k);
  if (!tmp || tmp.width !== w) { tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h; }
  const g = tmp.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.clearRect(0, 0, w, h); g.drawImage(cv, 0, 0, w, h);
  return g;
}
function post(t) {
  ctx.save(); ctx.globalAlpha = 1; ctx.filter = 'none'; ctx.shadowBlur = 0;
  const r = B.mulberry(FR * 7919 + 13);
  switch (st.post) {
    case 'grain': ctx.globalAlpha = 0.16; ctx.fillStyle = noiseTile('grain', '#1a1408', 0.06, 2); ctx.fillRect(0, 0, W, H); break;
    case 'speckle': ctx.globalAlpha = 0.6; ctx.fillStyle = noiseTile('speckle' + st.id, st.bg, 0.11, 2.6); ctx.fillRect(0, 0, W, H); break;
    case 'crt': {
      ctx.fillStyle = 'rgba(0,0,0,.28)'; for (let y = 0; y < H; y += 4 * u) ctx.fillRect(0, y, W, 1.6 * u);
      vignette(ctx, 0.6, 0.3); ctx.fillStyle = `rgba(0,0,0,${r() * 0.06})`; ctx.fillRect(0, 0, W, H); break;
    }
    case 'vhs': {
      ctx.fillStyle = 'rgba(0,0,0,.2)'; for (let y = 0; y < H; y += 4 * u) ctx.fillRect(0, y, W, 1.5 * u);
      const y0 = H * (0.9 + 0.012 * Math.sin(t * 3));
      for (let i = 0; i < 46; i++) { ctx.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.5})`; ctx.fillRect(r() * W, y0 + r() * 70 * u, (40 + r() * 320) * u, (2 + r() * 4) * u); }
      const yt = r() * H; ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(0, yt, W, (6 + r() * 16) * u);
      ctx.globalAlpha = 0.1; ctx.fillStyle = noiseTile('vhs', '#ffffff', 0.05, 2); ctx.translate(r() * 300, r() * 300); ctx.fillRect(-320, -320, W + 640, H + 640); break;
    }
    case 'film': {
      ctx.fillStyle = 'rgba(150,120,70,.1)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = `rgba(0,0,0,${r() * 0.16})`; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 2; i++) if (r() < 0.55) { ctx.fillStyle = `rgba(255,250,235,${0.12 + r() * 0.2})`; ctx.fillRect(r() * W, 0, (1 + r() * 2) * u, H); }
      for (let i = 0; i < 7; i++) { ctx.fillStyle = `rgba(255,250,235,${0.2 + r() * 0.4})`; ctx.beginPath(); ctx.arc(r() * W, r() * H, (1 + r() * 4) * u, 0, 7); ctx.fill(); }
      vignette(ctx, 0.7, 0.28); break;
    }
    case 'pixel': { const k = Math.max(2, Math.round(5 * u)); small(k); ctx.imageSmoothingEnabled = false; ctx.drawImage(tmp, 0, 0, tmp.width * k, tmp.height * k); break; }
    case 'dither': {
      const k = Math.max(2, Math.round(4 * u)), g = small(k), im = g.getImageData(0, 0, tmp.width, tmp.height), d = im.data;
      const F = rgb(st.fg), Bg = rgb(st.bg), lf = lum(st.fg), lb = lum(st.bg), M = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      for (let y = 0, i = 0; y < tmp.height; y++) for (let x = 0; x < tmp.width; x++, i += 4) {
        const l = ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255 - lf) / (lb - lf);
        const c = l > (M[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? Bg : F; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
      }
      g.putImageData(im, 0, 0); ctx.imageSmoothingEnabled = false; ctx.drawImage(tmp, 0, 0, tmp.width * k, tmp.height * k); break;
    }
  }
  ctx.restore();
}

// ═══ 五種圖卡 ═══════════════════════════════════════════════════════
const left = () => st.align === 'left';
const lab = () => (st.labelSecond ? st.second : st.dim);
const pen = () => (st.pen || 8) * u;
const lay = () => kit.lay || {};
const key = (k) => st[k] || k;
const barCol = (hi) => (kit.barFg ? st.fg : hi ? st.accent : kit.lo ? key(kit.lo) : st.fg);
const inkCol = (hi) => (kit.barFg ? st.fg : hi ? st.accent : st.fg);
const noteCol = () => (kit.noteKey ? key(kit.noteKey) : kit.barFg || st.second === st.fg ? st.fg : st.second);
const up = (s) => (st.upper ? String(s).toUpperCase() : String(s));

// 直書的引言或標題,寫在畫面右側,下方落一個印章。回傳右側被佔掉的寬度
function sideColumn(text, t0, size = 58 * u) {
  const cx = A.x + A.w - size * 0.6;
  const yb = vcol(text, cx, A.y, size, t0, st.fg, st.small, 600);
  seal(cx - 36 * u, yb + 26 * u, 72 * u, seg(T, t0 + 0.9, t0 + 1.3));
  return size * 1.2 + 50 * u;
}

// 圖像: card.json 的 "icon" (icons.js 的名稱)。用該風格自己的線條引擎一筆一筆畫在文字區塊上方
const iconH = (c) => (c.icon ? 430 * u : 0);
function iconDraw(c, ax, yTop) {
  const s = 360 * u;
  drawIcon(kit.line, c.icon, left() ? A.x + s / 2 : ax, yTop + s / 2, s, seg(T, 0, 1.2), { fg: st.fg, accent: st.accent, w: Math.max(pen() * 1.25, 9 * u) });
}

// 場景: 比圖像大、會動的畫面,由 scene.js 描述 (clip 自己的,或 lib/scenes/ 裡的)。場景只說「畫哪些線、填哪些面、什麼時候出現」,
// 實際用哪支筆由風格決定,所以同一個場景換風格不用改。合約見 lib/scenes/README.md
let sceneMod = null;
const sceneH = (c) => (c.scene ? 520 * u : 0);
function sceneBox(x, y, w, h, t0) {
  const [gw, gh] = sceneMod.size || [100, 70], k = Math.min(w / gw, h / gh), ox = x + (w - gw * k) / 2, oy = y + (h - gh * k) / 2;
  const p = seg(T, t0, t0 + (sceneMod.dur || 1.8)), map = (pts) => pts.map((q) => [ox + q[0] * k, oy + q[1] * k]);
  const col = (c) => ({ fg: st.fg, accent: st.accent, second: st.second || st.accent, dim: st.dim, bg: st.bg }[c] || c);
  let n = 0;
  sceneMod.draw({
    p, t: T, w: gw, h: gh,
    stroke(pts, o = {}) { const [a, b] = o.at || [0, 1], q = seg(p, a, b); n++; if (q > 0 && pts.length > 1) kit.line(map(pts), q, { color: col(o.color || (o.accent ? 'accent' : 'fg')), w: Math.max(pen() * 1.25, 9 * u) * (o.w || 1), seed: 500 + n * 7 }); },
    fill(pts, o = {}) {
      const [a, b] = o.at || [0, 1], q = seg(p, a, b); if (q <= 0 || pts.length < 3) return;
      ctx.save(); ctx.globalAlpha *= q * (o.alpha ?? 1); ctx.fillStyle = col(o.color || 'accent'); ctx.beginPath();
      map(pts).forEach((m, i) => (i ? ctx.lineTo(m[0], m[1]) : ctx.moveTo(m[0], m[1]))); ctx.closePath(); ctx.fill(); ctx.restore();
    },
  });
}
// 文字上方的插圖: 有 scene 用場景,否則用 icon。回傳佔掉的高度
const artH = (c) => sceneH(c) || iconH(c);
function artDraw(c, ax, yTop, AW) {
  if (c.scene) { const w = Math.min(AW, 760 * u); sceneBox(left() ? A.x : ax - w / 2, yTop, w, 470 * u, 0); } else iconDraw(c, ax, yTop);
}
// 場景圖卡: { scene, caption, sub }   畫面上方是場景,下方一句話
function cardScene(c) {
  const ax = left() ? A.x : A.cx, w = A.w, [gw, gh] = sceneMod.size || [100, 70], h = Math.min(w * gh / gw, 860 * u);
  const cf = c.caption ? B.fit(ctx, up(c.caption), A.w, 300 * u, { max: 120 * u, min: 64 * u, font: (s) => st.head(900, s), lh: 1.25 }) : { size: 0, lines: [] };
  const sf = c.sub ? B.fit(ctx, up(c.sub), A.w, 160 * u, { max: 60 * u, min: 44 * u, font: (s) => st.body(600, s) }) : { size: 0, lines: [] };
  const hC = cf.lines.length * cf.size * 1.25, hS = sf.lines.length ? 40 * u + sf.lines.length * sf.size * 1.35 : 0;
  let y = A.cy - (h + 80 * u + hC + hS) / 2;
  sceneBox(A.x, y, w, h, 0); y += h + 80 * u;
  cf.lines.forEach((ln, i) => label(ln, ax, y + cf.size * 0.9 + i * cf.size * 1.25, cf.size, 1.3 + i * 0.18, { font: st.head, w: 900, mark: i === cf.lines.length - 1 }));
  y += hC + 40 * u;
  sf.lines.forEach((ln, i) => label(ln, ax, y + sf.size + i * sf.size * 1.35, sf.size, 1.9 + i * 0.15, { font: st.body, w: 600, color: st.dim }));
}

// ═══ 鏡頭 ═══════════════════════════════════════════════════════════
// 整個畫面不是靜止的: 鏡頭會緩慢推近、橫移、上移,或像手持一樣微微晃動。背景移動得比前景少 (視差)。
// 每個風格的預設在 kits.js 的 cam;card.json 的 "cam" 可覆寫: push 推近 / pull 拉遠 / pan 橫移 / rise 上移 / hand 手持 / punch 重點處頓一下 / none 不動
function camera(move, t, D) {
  const e = clamp(t / D), n = (k, s) => M.noise1(t * k, s) - 0.5;
  switch (move) {
    case 'push': return { s: 1 + 0.065 * e, dx: 0, dy: 0 };
    case 'pull': return { s: 1 + 0.07 * (1 - B.ease.out(clamp(t / Math.max(D - 0.7, 0.5)))), dx: 0, dy: 0 };
    case 'pan': return { s: 1.04, dx: (left() ? lerp(0.03, 0, B.ease.inOut(e)) : lerp(0.015, -0.015, B.ease.inOut(e))) * W, dy: 0 };
    case 'rise': return { s: 1.04, dx: 0, dy: lerp(0.02, -0.02, B.ease.inOut(e)) * H * 0.6 };
    case 'hand': return { s: 1.03 + 0.02 * e, dx: n(0.55, 11) * 0.016 * W, dy: n(0.47, 23) * 0.012 * W, r: n(0.4, 37) * 0.006 };
    case 'punch': return { s: 1 + 0.02 * e + 0.045 * B.ease.outBack(seg(t, 1.15, 1.5)), dx: 0, dy: 0 };
    default: return { s: 1, dx: 0, dy: 0 };
  }
}
// px = 縮放的支點。靠左排版的風格以左邊界為支點,推近時左邊的字才不會被推出畫面
function applyCam(c, k, px = W / 2) {
  if (c.s === 1 && !c.dx && !c.dy) return;
  ctx.translate(px + c.dx * k, H / 2 + c.dy * k); if (c.r) ctx.rotate(c.r * k); const s = 1 + (c.s - 1) * (0.5 + 0.5 * k); ctx.scale(s, s); ctx.translate(-px, -H / 2);
}

// 大數字: { kicker, number, unit, decimals, line }
function cardNumber(c) {
  const dec = c.decimals || 0, unit = c.unit || '';
  const fin = Number(c.number).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + unit;
  const counting = !['type', 'scramble', 'write'].includes(st.reveal);
  const vk = lay().vk && c.kicker, AW = A.w - (vk ? sideColumn(c.kicker, 0) : 0), ax = left() ? A.x : A.x + AW / 2;
  const size = fitOne(fin, st.head, 900, AW * 0.96, (c.icon || c.scene ? 320 : 420) * u, 150 * u);
  const lf = c.line ? B.fit(ctx, up(c.line), AW, 300 * u, { max: 84 * u, min: 56 * u, font: (s) => st.body(700, s) }) : { size: 0, lines: [] };
  const ih = artH(c), total = ih + 54 * u + 50 * u + size * 0.9 + size * 0.3 + 70 * u + lf.lines.length * lf.size * 1.3;
  let y = A.cy - total / 2 + 54 * u + (lay().dy || 0) * A.h;
  if (ih) { artDraw(c, ax, y - 54 * u, AW); y += ih; }
  if (c.kicker && !vk) label(c.kicker, ax, y, 54 * u, 0, { font: st.small, w: 600, color: st.dim });
  y += 50 * u + size * 0.82;
  const str = counting ? B.count(Number(c.number), seg(T, 0.25, 1.5), dec) + unit : fin;
  label(str, ax, y, size, 0.25, { font: st.head, w: 900, color: st.bigAccent ? st.accent : st.fg, mark: true, ref: fin });
  y += size * 0.34 + 70 * u + lf.size;
  lf.lines.forEach((ln, i) => label(ln, ax, y + i * lf.size * 1.3, lf.size, 1.3 + i * 0.2));
}

// 關鍵字: { index, kicker, big, lines[], note }
function cardKeyword(c) {
  const lines = c.lines || [];
  const vk = lay().vk && c.kicker, AW = A.w - (vk ? sideColumn(c.kicker, 0) : 0), ax = left() ? A.x : A.x + AW / 2;
  const size = fitOne(c.big, st.head, 900, AW * 0.96, (c.icon || c.scene ? 310 : 400) * u, 130 * u);
  const ls = lines.length ? Math.min(...lines.map((l) => fitOne(l, st.body, 700, AW, 116 * u, 60 * u))) : 0;
  const ih = artH(c), total = ih + 44 * u + 60 * u + size * 0.9 + size * 0.32 + 70 * u + lines.length * ls * 1.3;
  let y = A.cy - total / 2 + 44 * u + (lay().dy || 0) * A.h;
  if (ih) { artDraw(c, ax, y - 44 * u, AW); y += ih; }
  const k = (vk ? [c.index] : [c.index, c.kicker]).filter(Boolean).join('  —  ');
  if (k) label(k, ax, y, 44 * u, 0, { font: st.small, w: 600, color: st.dim });
  y += 60 * u + size * 0.82;
  label(c.big, ax, y, size, 0.25, { font: st.head, w: 900, color: st.bigAccent ? st.accent : st.fg, mark: true });
  y += size * 0.36 + 70 * u + ls;
  lines.forEach((ln, i) => label(ln, ax, y + i * ls * 1.3, ls, 0.95 + i * 0.22));
  if (c.note) label(c.note, ax, A.y + A.h - 10 * u, 32 * u, 1.5, { font: st.small, w: 600, color: st.dim });
}

// 板擦抹過: 字被抹成一片粉霧
function smear(b, p) {
  if (p <= 0) return;
  const w = (b.w + 90 * u) * B.ease.out(p), x = b.x - 45 * u, cy = b.base - b.size * 0.36;
  ctx.save(); ctx.filter = `blur(${(12 * u).toFixed(1)}px)`; ctx.globalAlpha *= 0.55; ctx.fillStyle = st.bg; ctx.fillRect(x, cy - b.size * 0.6, w, b.size * 1.2); ctx.restore();
  kit.line([[x, cy + 4 * u], [x + w, cy - 6 * u]], 1, { color: st.fg, w: b.size * 1.0, seed: 3, cov: 0.05 });
}

// 對比: { fromLabel, from, toLabel, to }
function cardCompare(c) {
  const o = { align: 'center' }, lf = st.hand ? st.body : st.small;
  const y1 = A.cy - 300 * u, s1 = fitOne(c.from, st.body, 700, A.w, 120 * u, 64 * u);
  if (c.fromLabel) label(c.fromLabel, A.cx, y1 - s1 - 60 * u, 60 * u, 0, { ...o, font: lf, w: 600, color: lab() });
  const b1 = label(c.from, A.cx, y1, s1, 0.25, o);
  if (kit.strike === 'smear') smear(b1, seg(T, 1.2, 1.7));
  else line(b1.x - 30 * u, y1 - s1 * 0.28, b1.x + b1.w + 30 * u, y1 - s1 * 0.42, seg(T, 1.2, 1.55), inkCol(true), pen() * 1.2, 3, kit.strikeO);
  arrow(A.cx, y1 + 90 * u, A.cx, A.cy + 40 * u, seg(T, 1.55, 2.05), st.labelSecond ? st.second : st.fg, pen(), 7);
  const y2 = A.cy + 330 * u, s2 = fitOne(c.to, st.body, 700, A.w - 100 * u, 128 * u, 64 * u);
  if (c.toLabel) label(c.toLabel, A.cx, y2 - s2 * 1.35 - 50 * u, 60 * u, 2.0, { ...o, font: lf, w: 600, color: lab() });
  const b2 = label(c.to, A.cx, y2, s2, 2.15, { ...o, mark: !kit.ring });
  if (kit.ring) ring(b2, seg(T, 2.95, 3.5), inkCol(true), pen() * 1.1);
  if (kit.hiDot) seal(Math.min(b2.x + b2.w + 30 * u, A.x + A.w - 80 * u), b2.base + s2 * 0.7, 80 * u, seg(T, 3.4, 3.8));
}

// 清單/步驟: { title, items[], hi }   hi = 要強調的那一項 (從 1 算)
function cardList(c) {
  const items = c.items || [], n = items.length, rowH = 170 * u;
  const vt = lay().vt && c.title, AW = A.w - (vt ? sideColumn(c.title, 0, 70 * u) : 0), ax = left() ? A.x : A.x + AW / 2;
  const tf = c.title && !vt ? B.fit(ctx, up(c.title), AW, 230 * u, { max: 84 * u, min: 56 * u, font: (s) => st.head(900, s) }) : { size: 0, lines: [] };
  const is = Math.min(...items.map((s) => fitOne(s, st.body, 700, AW - 140 * u, 72 * u, 44 * u)));
  const head = tf.lines.length ? tf.lines.length * tf.size * 1.3 + 70 * u : 0;
  let y = A.cy - (head + n * rowH) / 2;
  if (tf.lines.length) {
    y += tf.size;
    tf.lines.forEach((ln, i) => label(ln, ax, y + i * tf.size * 1.3, tf.size, i * 0.12, { font: st.head, w: 900 }));
    y += (tf.lines.length - 1) * tf.size * 1.3 + 50 * u;
    line(A.x, y, A.x + AW, y, seg(T, 0.3, 0.9), st.fg, Math.max(3 * u, pen() * 0.5), 5);
  }
  items.forEach((s, i) => {
    const t0 = 0.9 + i * 0.45, by = y + 40 * u + i * rowH + 100 * u, hi = c.hi === i + 1;
    if (kit.bullet) kit.bullet(i + 1, A.x + 50 * u, by - 34 * u, 96 * u, seg(T, t0, t0 + 0.4), { hi });
    else label(String(i + 1), A.x, by, 96 * u, t0, { align: 'left', font: st.head, w: 900, color: st.mark === 'invert' ? st.fg : st.accent, dur: 0.3 });
    label(s, A.x + 130 * u, by - 12 * u, is, t0 + 0.1, { align: 'left', mark: hi });
    if (kit.rowRule && i < n - 1) line(A.x, by + 44 * u, A.x + AW, by + 44 * u, seg(T, t0 + 0.2, t0 + 0.7), st.dim, 2 * u, 40 + i);
  });
}

const fmtV = (v, p = 1) => (Number.isInteger(v) ? Math.round(v * p) : (v * p).toFixed(1));

// 長條圖: { title, unit, rows:[{label, v, hi}], note, source }
function cardBars(c) {
  if (kit.bars === 'v') return cardBarsV(c);
  const rows = c.rows || [], X = A.x, vmax = Math.max(...rows.map((r) => r.v)), unit = c.unit || '';
  const tf = B.fit(ctx, up(c.title), A.w, 220 * u, { max: 84 * u, min: 56 * u, font: (s) => st.head(700, s) });
  const rowH = 240 * u, barH = kit.barH * u, pad = (kit.valPad || 0) * u;
  const total = tf.lines.length * tf.size * 1.3 + 130 * u + rows.length * rowH + (c.note ? 150 * u : 0);
  let y = Math.max(A.y + tf.size, A.cy - total / 2 + tf.size);
  tf.lines.forEach((ln, i) => label(ln, X, y + i * tf.size * 1.3, tf.size, i * 0.12, { align: 'left', font: st.head, w: 700 }));
  y += (tf.lines.length - 1) * tf.size * 1.3 + 48 * u;
  line(X, y, X + A.w, y, seg(T, 0.3, 0.9), st.fg, 3 * u, 5);
  const y0 = y + 80 * u, yEnd = y0 + rows.length * rowH - 40 * u, maxW = A.w * (kit.valFull ? 0.62 : 0.72) - pad;
  if (kit.axis) for (let k = 1; k <= 4; k++) line(X + (maxW * k) / 4, y0, X + (maxW * k) / 4, yEnd, seg(T, 0.7 + k * 0.06, 1.2 + k * 0.06), st.dim, 2 * u, 30 + k);
  line(X, y0, X, yEnd, seg(T, 0.6, 1.1), st.fg, Math.max(4 * u, pen() * 0.6), 9);
  let hi = null;
  rows.forEach((r, i) => {
    const t0 = 1.0 + i * 0.35, p = seg(T, t0, t0 + 0.9), e = B.ease.outExpo(p), ry = y0 + i * rowH, w = maxW * (r.v / vmax);
    label(r.label, X + 28 * u, ry + 54 * u, 54 * u, t0 - 0.15, { align: 'left', w: 400 });
    if (p > 0) kit.fill(X + 3 * u, ry + 84 * u, w, barH, p, { color: barCol(r.hi), hi: !!r.hi, seed: i + 1, dir: 'r', full: maxW, frac: r.v / vmax, i });
    if (p > 0) {
      ctx.save(); ctx.font = st.small(700, 60 * u); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = kit.valFg ? st.fg : inkCol(r.hi);
      if (kit.drawn) ctx.globalAlpha *= seg(p, 0.5, 0.9);
      const vx = X + (kit.drawn ? (kit.valFull ? maxW : w) : w * e) + 24 * u + pad, vy = ry + 84 * u + barH / 2;
      if (st.reveal === 'write') { ctx.textBaseline = 'alphabetic'; ctx.globalAlpha /= kit.drawn ? (seg(p, 0.5, 0.9) || 1) : 1; reveal(fmtV(r.v) + unit, vx, vy + 21 * u, 60 * u, 0, seg(p, 0.45, 1), ctx.fillStyle); }
      else ctx.fillText(fmtV(r.v, kit.drawn ? 1 : e) + unit, vx, vy);
      ctx.restore();
    }
    if (r.hi) hi = ry + 84 * u + barH;
  });
  const tn = 1.0 + rows.length * 0.35 + 0.7;
  if (c.note && hi != null) {
    const ny = yEnd + 170 * u, ax = X + maxW + (kit.valFull ? 200 : 100) * u + pad;
    label(c.note, X + A.w, ny, 64 * u, tn, { align: 'right', font: st.note || st.body, w: 400, color: noteCol() });
    arrow(ax + 30 * u, ny - 90 * u, ax, hi + 30 * u, seg(T, tn + 0.35, tn + 0.95), noteCol(), Math.max(4 * u, pen() * 0.6), 9);
  }
  if (c.source) { ctx.save(); ctx.globalAlpha *= seg(T, 1.2, 1.6); ctx.fillStyle = st.dim; ctx.font = st.small(400, 30 * u); ctx.textAlign = 'left'; ctx.fillText(c.source, X, A.y + A.h - 6 * u); ctx.restore(); }
}

// 直柱版長條圖: 柱子站在一條地線上,類別寫在下方,數值寫在柱頂 (水墨的墨柱、裝飾藝術的摩天樓)
function cardBarsV(c) {
  const rows = c.rows || [], n = rows.length, vmax = Math.max(...rows.map((r) => r.v)), unit = c.unit || '', X = A.x;
  const vt = lay().vt, AW = A.w - (vt ? sideColumn(c.title, 0, 70 * u) : 0), ax = left() ? X : X + AW / 2;
  let top = A.y + 20 * u;
  if (!vt) {
    const tf = B.fit(ctx, up(c.title), AW, 220 * u, { max: 84 * u, min: 56 * u, font: (s) => st.head(700, s) });
    tf.lines.forEach((ln, i) => label(ln, ax, A.y + tf.size + i * tf.size * 1.3, tf.size, i * 0.12, { font: st.head, w: 700 }));
    top = A.y + tf.lines.length * tf.size * 1.3 + 50 * u;
    line(X, top, X + AW, top, seg(T, 0.3, 0.9), st.fg, 3 * u, 5); top += 40 * u;
  }
  const base = A.y + A.h - (c.note ? 290 : 170) * u, maxH = base - top - 130 * u, gap = AW / n, colW = Math.min(190 * u, gap * 0.52);
  line(X - 10 * u, base + 8 * u, X + AW + 10 * u, base + 2 * u, seg(T, 0.3, 1.0), st.fg, pen() * 1.5, 5, { dry: 0.5 });
  const ls = Math.min(...rows.map((r) => fitOne(r.label, st.body, 400, gap - 20 * u, 50 * u, 30 * u)));
  rows.forEach((r, i) => {
    const cx = X + gap * (i + 0.5), t0 = 1.0 + i * 0.4, p = seg(T, t0, t0 + 1.1), h = maxH * (r.v / vmax);
    if (p > 0) kit.fill(cx - colW / 2, base - h, colW, h, p, { color: barCol(r.hi), hi: !!r.hi, seed: i + 1, dir: 'u', full: maxH, frac: r.v / vmax, i });
    const vb = label(fmtV(r.v) + unit, cx, base - h - 34 * u, 64 * u, t0 + 0.6, { align: 'center', font: st.small, w: 700, color: inkCol(r.hi) });
    if (r.hi && kit.hiDot) { const q = seg(T, t0 + 1.0, t0 + 1.25); if (q > 0) { ctx.save(); ctx.globalAlpha *= q; ctx.fillStyle = st.accent; ctx.beginPath(); ctx.arc(vb.x + vb.w + 24 * u, vb.base - 44 * u, 11 * u, 0, 7); ctx.fill(); ctx.restore(); } }
    label(r.label, cx, base + 78 * u, ls, t0 - 0.15, { align: 'center', w: 400 });
  });
  const tn = 1.0 + n * 0.4 + 0.8;
  if (c.note) label(c.note, ax, base + 210 * u, 62 * u, tn, { font: st.note || st.body, w: 400, color: noteCol() });
  if (c.source) { ctx.save(); ctx.globalAlpha *= seg(T, 1.2, 1.6); ctx.fillStyle = st.dim; ctx.font = st.small(400, 30 * u); ctx.textAlign = 'left'; ctx.fillText(c.source, X, A.y + A.h - 6 * u); ctx.restore(); }
}

// 封面: { kicker, title, hi, sub, tag }   title 是影片主題;hi = 標題裡要強調的詞 (那一行會加上該風格的強調記號)
// 主要內容排在畫面中央的正方形內: 個人頁的格狀縮圖會把 9:16 裁成接近正方形
function cardCover(c) {
  const vk = lay().vk && c.kicker, AW = A.w - (vk ? sideColumn(c.kicker, 0, 64 * u) : 0), ax = left() ? A.x : A.x + AW / 2;
  const tf = B.fit(ctx, up(c.title), AW * 0.98, (c.icon || c.scene ? 540 : 760) * u, { max: (c.icon || c.scene ? 190 : 232) * u, min: 104 * u, font: (s) => st.head(900, s), lh: 1.22 });
  const sf = c.sub ? B.fit(ctx, up(c.sub), AW, 200 * u, { max: 64 * u, min: 46 * u, font: (s) => st.body(600, s) }) : { size: 0, lines: [] };
  const hK = c.kicker && !vk ? 120 * u : 0, hT = tf.lines.length * tf.size * 1.22, hS = sf.lines.length ? 80 * u + sf.lines.length * sf.size * 1.35 : 0;
  const ih = artH(c) * 0.95; let y = H / 2 - (ih + hK + hT + hS) / 2;
  if (ih) { artDraw(c, ax, y, AW); y += ih; }
  if (hK) {
    label(c.kicker, ax, y + 50 * u, 54 * u, 0, { font: st.small, w: 600, color: lab() });
    const x0 = left() ? A.x : ax - 100 * u; line(x0, y + 84 * u, x0 + 200 * u, y + 84 * u, seg(T, 0.15, 0.6), st.accent, pen() * 0.6, 4);
    y += hK;
  }
  const hi = c.hi ? up(c.hi) : null; let mi = hi ? tf.lines.findIndex((l) => l.includes(hi)) : -1; if (mi < 0) mi = tf.lines.length - 1;
  // 強調記號畫在那一行下方,後面還有字的話多留一點空間,免得壓到下一行
  const gap = mi < tf.lines.length - 1 ? tf.size * (st.mark === 'brush' ? 0.36 : 0.12) : 0; y -= gap / 2;
  tf.lines.forEach((ln, i) => label(ln, ax, y + tf.size * 0.9 + i * tf.size * 1.22 + (i > mi ? gap : 0), tf.size, 0.2 + i * 0.18, { font: st.head, w: 900, mark: i === mi, color: i === mi && st.bigAccent ? st.accent : st.fg }));
  y += hT + gap + 80 * u;
  sf.lines.forEach((ln, i) => label(ln, ax, y + sf.size + i * sf.size * 1.35, sf.size, 0.9 + i * 0.15, { font: st.body, w: 600 }));
  if (c.tag) label(c.tag, left() ? A.x : A.cx, Math.max(y + hS, H / 2 + 440 * u) + 60 * u, 44 * u, 1.2, { align: left() ? 'left' : 'center', font: st.small, w: 700, color: st.dim });
}

// Aprico 短影音: 一般句子的濃縮大字卡 { caption, sub }
function cardSay(c) {
  const ax = left() ? A.x : A.cx;
  const cf = B.fit(ctx, up(c.caption || ''), A.w, 560 * u, { max: 150 * u, min: 80 * u, font: (s) => st.head(900, s), lh: 1.25 });
  const sf = c.sub ? B.fit(ctx, up(c.sub), A.w, 160 * u, { max: 60 * u, min: 44 * u, font: (s) => st.body(600, s) }) : { size: 0, lines: [] };
  const hC = cf.lines.length * cf.size * 1.25, hS = sf.lines.length ? 40 * u + sf.lines.length * sf.size * 1.35 : 0;
  let y = A.cy - (hC + hS) / 2 - 80 * u;
  cf.lines.forEach((ln, i) => label(ln, ax, y + cf.size * 0.9 + i * cf.size * 1.25, cf.size, 0.15 + i * 0.18, { font: st.head, w: 900, mark: i === cf.lines.length - 1 }));
  y += hC + 40 * u;
  sf.lines.forEach((ln, i) => label(ln, ax, y + sf.size + i * sf.size * 1.35, sf.size, 0.8 + i * 0.15, { font: st.body, w: 600, color: st.dim }));
}
// Aprico 短影音: 下方逐句字幕 subs = [{ a, b, text }] (秒,這張卡內的時間)
function subtitle(subs, t) {
  const s = (subs || []).find((x) => t >= x.a && t < x.b);
  if (!s) return;
  ctx.save();
  const size = 54 * u, font = st.body(700, size);
  ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = Math.min(ctx.measureText(s.text).width + 64 * u, W - 80 * u), y = H - 330 * u;
  ctx.globalAlpha = 0.78; ctx.fillStyle = st.bg;
  ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, y - size * 0.95, w, size * 1.9, 18 * u); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = st.fg;
  ctx.fillText(s.text, W / 2, y, W - 120 * u);
  ctx.restore();
}

const CARDS = { say: cardSay, scene: cardScene, cover: cardCover, number: cardNumber, keyword: cardKeyword, compare: cardCompare, list: cardList, bars: cardBars };
const defDur = (c) => ({ scene: 5, cover: 3.4, number: 4, keyword: 4, compare: 4.6, list: 0.9 + (c.items || []).length * 0.45 + 2, bars: 1.7 + (c.rows || []).length * 0.4 + 2.8 }[c.type] || 4);

export async function play(card) {
  st = pick(card);
  kit = KITS[st.id] || KITS.dark;
  ({ cv, ctx, W, H, alpha } = B.stage());
  A = B.safe(W, H); u = W / 1080; MUL = lum(st.bg) > 0.5;
  const env = { ctx, W, H, A, u, st, MUL }; M.use(env); BT.env(env);
  const draw = CARDS[card.type];
  if (!draw) throw new Error(`card.json 的 type 必須是 ${Object.keys(CARDS).join(' / ')}`);
  if (card.icon && !ICONS[card.icon]) throw new Error(`card.json 的 icon "${card.icon}" 不存在。可用: ${Object.keys(ICONS).join(' ')}`);
  if (card.type === 'scene' && !card.scene) throw new Error('type 是 scene 時要有 "scene" 欄位 (true = 這個 clip 的 scene.js,或 lib/scenes 裡的名稱)');
  if (card.scene) {
    sceneMod = await import(card.scene === true ? '/scene.js' : `/lib/scenes/${card.scene}.js`);
    if (typeof sceneMod.draw !== 'function') throw new Error('scene.js 要 export function draw(s)');
  }
  const D = card.dur || defDur(card);
  const move = card.cam || (card.type === 'cover' ? 'pull' : kit.cam) || 'none';
  window.DUR = D;
  window.render = (t) => {
    FR = Math.round(t * 30);
    T = st.twos ? Math.floor(t * 12 + 1e-6) / 12 : t;
    M.tick(T, FR); sealDone = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    const cm = camera(move, st.twos ? T : t, D);
    if (!alpha) { ctx.save(); applyCam(cm, 0.35); paintBg(t); ctx.restore(); }
    ctx.save(); applyCam(cm, 1, left() ? A.x : W / 2);
    ctx.globalAlpha = st.exit === 'fade' ? 1 - B.ease.in(seg(t, D - 0.35, D)) : 1;
    draw(card);
    ctx.restore();
    if (st.exit === 'wipe') wipeOut(ctx, st, W, H, snap(seg(t, D - 0.4, D)), alpha);
    if (!alpha && st.post) post(t);
    if (card.subs) subtitle(card.subs, t);
  };
  await B.ready();
  if (st.reveal === 'write') await BT.preload(JSON.stringify(card));
  window.render(0);
  window.READY = true;
}

// kits.js — 30 種風格各自的「畫法組合」。presets.js 管顏色與字體,這裡管東西怎麼畫:
//   line     線、分隔線、刪除線、箭身用哪支筆
//   fill     長條 / 色塊怎麼填
//   bullet   清單的編號長什麼樣 (null = 直接用大數字)
//   head     箭頭怎麼收
//   ring     對比圖卡的結論是否用筆圈起來 (否則用該風格的強調記號)
//   bars     'h' 橫條 / 'v' 直柱        barH 條的高度        drawn 條是「畫出來」的 (數值標在終點)
//   valPad   數值標籤離條尾多遠    valFull 數值標在滿刻度的位置    valFg 數值一律用 fg (強調色太淺時)
//   noteKey  手寫註記用哪個顏色    strike 'smear' = 用板擦抹掉而不是劃線
//   lo       非重點條的顏色 (預設用 fg)   barFg 所有條都用 fg (只靠濃淡區分)
//   text     文字用哪支筆照筆順寫 (風格的 reveal 要是 'write'): { pen 線條引擎, w 筆粗佔字高的比例, min 最細幾 u, pad 留邊 }。不設 = 毛筆字或字型
//   cam      鏡頭怎麼動 (見檔尾的 CAM 表): push 推近 / pull 拉遠 / pan 橫移 / rise 上移 / hand 手持微晃 / punch 重點處頓一下 / none
//   lay      構圖: vk 直書的引言 / vt 直書的標題 / dy 主體往下移 (佔安全區高度的比例)
// 要調整某個風格的筆觸,改這裡的參數;要新增畫法,到 media.js 加引擎。
import { ease } from './broll.js';
import { LINE as L, FILL as F, BULLET as B, HEAD as Hd } from './media.js';

export const KITS = {};
const K = (id, o) => { KITS[id] = { bars: 'h', barH: 92, bullet: null, ...o }; };
const pad2 = (n) => String(n).padStart(2, '0');

// ── 通用 ──────────────────────────────────────────────────────────
{ const line = L.vector({ cap: 'round', ease: ease.out });
  K('dark', { line, fill: F.flat({ r: 46, track: 0.08, glow: 26, lo: 0.55 }), bullet: B.disc(), head: Hd.tri({ pop: true }) }); }
{ const line = L.hair();
  K('keynote', { line, fill: F.glass(), barH: 44, bullet: B.text({ fmt: pad2, key: 'accent', font: 'small', size: 0.52 }), head: Hd.chev({ n: 2, glow: 18, cap: 'round' }) }); }
{ const line = L.slab();
  K('news', { line, fill: F.slant(), barH: 84, valPad: 34, bullet: B.square({ skew: 0.28, ink: '#111111', back: false }), head: Hd.tri({ k: 1.2, wide: 0.6 }) }); }

// ── 平面排版 ──────────────────────────────────────────────────────
{ const line = L.vector({ cap: 'butt' });
  K('swiss', { line, fill: F.flat({ lo: 1, ease: ease.inOut }), barH: 56, rowRule: true, head: Hd.tri({ k: 0.8, wide: 0.5 }) }); }
{ const line = L.geo();
  K('bauhaus', { line, fill: F.geo(), valPad: 50, bullet: B.geo(), head: Hd.tri({ k: 1.3, wide: 0.7 }) }); }
{ const line = L.double();
  K('artdeco', { line, fill: F.deco(), bars: 'v', lo: 'fg', bullet: B.diamond(), head: Hd.tri({ k: 0.8, wide: 0.45 }) }); }
{ const line = L.cut({ rough: 0.36, facet: 80 });
  K('spy', { line, fill: F.cutfill(), valPad: 34, bullet: B.disc({ back: false }), head: Hd.tri({ k: 1.2, wide: 0.75 }) }); }
{ const line = L.vector({ cap: 'round', join: 'round', k: 2.2 });
  K('pictogram', { line, fill: F.units({ n: 10 }), barH: 84, drawn: true, valFull: true, bullet: B.disc({ back: false }), head: Hd.tri({ k: 1.3, wide: 0.6 }) }); }

// ── 手寫板書 ──────────────────────────────────────────────────────
{ const line = L.hand({ wob: 3, starve: 0.55 }), dry = L.hand({ wob: 2 });
  K('whiteboard', { line, fill: F.scribble({ line: dry, pen: 7, gap: 22, hk: 1.2 }), drawn: true, ring: true, bullet: B.ring({ line: dry, color: 'second', pen: 7 }), head: Hd.two(line),
    text: { pen: L.hand({ wob: 0.8 }), w: 0.075, min: 3 } }); }
{ const line = L.chalk({ wob: 2.5, cov: 0.62, min: 9 });
  K('chalkboard', { line, fill: F.chalkside(), drawn: true, ring: true, strike: 'smear', bullet: B.ring({ line, color: 'fg', pen: 12 }), head: Hd.two(line),
    text: { pen: L.chalk({ wob: 0.8, cov: 0.95, grain: 2.4, tooth: 0.06 }), w: 0.11, min: 6.5 } }); }
{ const line = L.hand({ wob: 2, passes: 2 }), one = L.hand({ wob: 2 });
  K('sketchnote', { line, fill: F.scribble({ line: one, pen: 5, gap: 15, hk: 3.2, shadow: true, outline: 'fg' }), drawn: true, valFg: true, bullet: B.ring({ line: one, color: 'fg', pen: 5, shadow: true }), head: Hd.two(one, { k: 1.2 }),
    text: { pen: L.hand({ wob: 0.7 }), w: 0.06, min: 3 } }); }
{ const line = L.chisel({ ang: -0.75, k: 1.35 });
  K('marker', { line, fill: F.swath(), drawn: true, ring: true, head: Hd.two(line),
    text: { pen: L.chisel({ ang: -0.75, k: 1.15, wob: 0.6 }), w: 0.1, min: 4 } }); }
{ const line = L.crayon({ wob: 4 });
  K('crayon', { line, fill: F.crayonfill({ line }), drawn: true, ring: true, bullet: B.blob({ line }), head: Hd.two(line),
    text: { pen: L.crayon({ wob: 1.2 }), w: 0.095, min: 4.5 } }); }

// ── 線稿圖解 ──────────────────────────────────────────────────────
{ const line = L.draft({ over: 16 });
  K('blueprint', { line, fill: F.hatch({ line }), drawn: true, bullet: B.balloon(), head: Hd.tri({ k: 0.9, wide: 0.3 }),
    text: { pen: L.vector({ cap: 'round', join: 'round', ease: ease.out }), w: 0.036, min: 2.5 } }); }
{ const line = L.plot();
  K('plotter', { line, fill: F.plothatch(), drawn: true, ring: true, head: Hd.two(line),
    text: { pen: L.plot(), w: 0.045, min: 5 } }); }
{ const line = L.vector({ cap: 'round', join: 'round', ease: ease.out });
  K('manual', { line, arrowLine: L.vector({ cap: 'butt', dash: [18, 12], ease: ease.out }), fill: F.iso(), barH: 84, valPad: 30, valFg: true, bullet: B.step(), head: Hd.tri({ k: 1.3, wide: 0.6 }) }); }

// ── 印刷版畫 ──────────────────────────────────────────────────────
{ const line = L.print({ off: [6, 6, '#FF4F8B'] });
  K('riso', { line, fill: F.overprint(), noteKey: 'fg', valPad: 12, bullet: B.disc({ back: false }), head: Hd.tri({ k: 1.1 }) }); }
{ const line = L.print({ double: true });
  K('halftone', { line, fill: F.dots(), noteKey: 'fg', valPad: 14, bullet: B.disc({ color: 'fg' }), head: Hd.tri({ k: 1.1, pop: true }) }); }
{ const line = L.vector({ cap: 'butt', k: 1.5 });
  K('popart', { line, fill: F.comic(), valPad: 20, valFg: true, lo: '#FFFFFF', bullet: B.burst(), head: Hd.tri({ k: 1.4, wide: 0.7, outline: '#111111', pop: true }) }); }

// ── 螢幕介面 ──────────────────────────────────────────────────────
{ const line = L.scan();
  K('hud', { line, fill: F.segments({ cells: 22, glow: 16, skew: 10 }), lo: 'second', drawn: true, valFull: true, bullet: B.text({ fmt: (n) => `[${pad2(n)}]`, key: 'second', hiKey: 'accent', font: 'small', size: 0.46, glow: 14 }), head: Hd.chev({ n: 2, glow: 14 }) }); }
{ const line = L.step({ grid: 6, dash: [16, 6], glow: 12, steps: 14 });
  K('crt', { line, fill: F.blocks(), drawn: true, valFull: true, bullet: B.text({ fmt: (n) => `${pad2(n)}>`, key: 'fg', font: 'head', size: 0.46, glow: 12 }), head: Hd.chev({ glow: 12 }) }); }
{ const line = L.step({ grid: 8, steps: 8 });
  K('pixel', { line, fill: F.hpbar(), drawn: true, valFull: true, bullet: B.square({ back: false }), head: Hd.tri({ k: 1.1, wide: 0.7 }) }); }
{ const line = L.step({ grid: 8, steps: 8 });
  K('onebit', { line, fill: F.pattern(), bullet: B.square({ color: 'fg', back: false }), head: Hd.tri({ k: 1.1, wide: 0.7 }) }); }

// ── 發光線條 ──────────────────────────────────────────────────────
{ const line = L.tube();
  K('neon', { line, fill: F.tubebox(), drawn: true, ring: true, bullet: B.tubering(), head: Hd.two(line, { k: 0.8 }),
    text: { pen: L.tube({ min: 3, glow: 22, ends: false }), w: 0.085, min: 4, pad: 30 } }); }
{ const line = L.trace();
  K('circuit', { line, fill: F.leds(), lo: 'second', drawn: true, valFull: true, bullet: B.pad(), head: Hd.tri({ k: 0.9, glow: 12 }) }); }

// ── 膠片錄像 ──────────────────────────────────────────────────────
{ const line = L.double({ single: true, ornament: true, gem: 7 });
  K('silent', { line, fill: F.engrave(), bullet: B.roman(), head: Hd.tri({ k: 0.75, wide: 0.45 }) }); }
{ const line = L.osd();
  K('vhs', { line, fill: F.chroma(), valPad: 26, bullet: B.text({ fmt: pad2, key: 'accent', font: 'head', size: 0.52 }), head: Hd.tri({ k: 1.1, wide: 0.7 }) }); }

// ── 傳統工藝 ──────────────────────────────────────────────────────
{ const line = L.brush({ dry: 0.34, k: 1.6, wob: 2.5 });
  K('ink', { line, fill: F.wash(), bars: 'v', barFg: true, hiDot: true, ring: true, ringO: { dry: 0.42, k: 1.5 }, strikeO: { dry: 0.85, k: 2.2 }, bullet: B.cjk(), head: Hd.flick(line),
    lay: { vk: true, vt: true, dy: 0.05 } }); }
{ const line = L.cut({ rough: 0.18, facet: 90, shadow: 'rgba(90,20,10,.28)', ease: ease.outBack });
  K('papercut', { line, fill: F.papercut(), lo: '#DFA094', bullet: B.coin(), head: Hd.tri({ k: 1.2, wide: 0.65, pop: true }) }); }

// ── 數據 ──────────────────────────────────────────────────────────
{ const line = L.hand({ wob: 1, passes: 2, k: 0.75 });
  K('paper', { line, fill: F.inkbar(), axis: true, ring: true, head: Hd.two(line) }); }

// ── 鏡頭: 每個風格預設的鏡頭運動。螢幕像素類不動 (縮放會糊掉像素格) ──────────
const CAM = {
  dark: 'push', keynote: 'push', news: 'punch', swiss: 'pan', bauhaus: 'pan', artdeco: 'rise', spy: 'punch', pictogram: 'push',
  whiteboard: 'hand', chalkboard: 'hand', sketchnote: 'hand', marker: 'hand', crayon: 'hand',
  blueprint: 'pan', plotter: 'pan', manual: 'push', riso: 'push', halftone: 'punch', popart: 'punch',
  hud: 'push', crt: 'none', pixel: 'none', onebit: 'none', neon: 'push', circuit: 'pan',
  silent: 'push', vhs: 'hand', ink: 'rise', papercut: 'push', paper: 'push',
};
for (const [id, v] of Object.entries(CAM)) KITS[id].cam = v;

// 手機滑短影音: 一支手機,畫面裡的影片卡片不停往上滑,旁邊一根手指上下撥。
import { rr, L, cv } from '../icons.js';

export const size = [100, 70];
export const dur = 1.8;

export function draw(s) {
  // 影片卡片 (先填,手機外框壓在上面)。卡片一直往上捲,超出螢幕的部分裁掉
  const top = 10, bot = 62, hgt = 14, gap = 4, pitch = hgt + gap, sc = s.t * 9, off = sc % pitch, k = Math.floor(sc / pitch);
  for (let i = 0; i < 4; i++) {
    const y0 = Math.max(top, top + i * pitch - off), y1 = Math.min(bot, top + i * pitch - off + hgt);
    if (y1 - y0 < 2) continue;
    s.fill([[38, y0], [62, y0], [62, y1], [38, y1]], { at: [0.35, 0.6], color: (i + k) % 3 === 0 ? 'accent' : 'dim', alpha: 0.8 });
  }
  s.stroke(rr(34, 2, 32, 66, 5), { at: [0, 0.4] });
  s.stroke(L([46, 6.5], [54, 6.5]), { at: [0.35, 0.45] });
  // 手指: 上下撥動
  const ty = 44 - 9 * Math.sin(s.t * 2.4);
  s.stroke(cv([[93, ty + 17], [76, ty + 5], [72.5, ty + 0.5], [74.5, ty - 3], [79, ty - 1.5], [96, ty + 11]]), { at: [0.6, 1], accent: true });
  // 往上滑的速度線
  s.stroke(L([20, 40], [20, 24]), { at: [0.7, 0.9], w: 0.7 });
  s.stroke(L([14, 46], [14, 34]), { at: [0.75, 0.95], w: 0.7 });
  s.stroke(L([26, 46], [26, 34]), { at: [0.8, 1], w: 0.7 });
}

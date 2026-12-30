// 錄短影音 (sv_)：提詞畫面。字往上捲，唸到的那行變亮；速度可以邊錄邊調。
import { SV_CPM, svCount, svLineAt, svLines } from './sv-rec-model.js';

export function svPrompter(script, { cpm = SV_CPM, onEnd } = {}) {
  const lines = svLines(script);
  const total = svCount(script);
  const box = document.createElement('div');
  box.className = 'sv-pr';
  const roll = document.createElement('div');
  roll.className = 'sv-pr-roll';
  const rows = lines.map((t) => {
    const p = document.createElement('p');
    p.textContent = t;
    roll.append(p);
    return p;
  });
  box.append(roll);
  let chars = 0, last = 0, raf = 0, on = -1, speed = cpm;
  function show() {
    const i = svLineAt(lines, chars);
    if (i === on) return;
    rows[on]?.classList.remove('on');
    rows[i]?.classList.add('on');
    on = i;
    if (rows[i]) roll.style.transform = `translateY(${-rows[i].offsetTop}px)`;
  }
  function tick(now) {
    // 切到別的 app 回來時，不把離開的時間算進去。
    chars += (Math.min(250, now - last) / 60000) * speed;
    last = now;
    show();
    if (chars >= total) return ((raf = 0), onEnd?.());
    raf = requestAnimationFrame(tick);
  }
  show();
  return {
    el: box,
    play() {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    },
    pause() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
    speed: (v) => (speed = v),
    /** 字級改了，重新對齊正在唸的那行。 */
    fit: () => rows[on] && (roll.style.transform = `translateY(${-rows[on].offsetTop}px)`),
  };
}

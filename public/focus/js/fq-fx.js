// LadyS 專注試煉 — 畫面演出:結算數字跳動、寶箱、升階大演出(依序播放)
const fq_reveals = [];
let fq_revealing = false;

// 結算數字由 0 跳到目標值;進度條從舊值長到新值
export function fqCountUp(root, ms = 900) {
  const nums = [...root.querySelectorAll("[data-fq-count]")];
  const t0 = performance.now();
  const tick = (now) => {
    const u = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - u, 3);
    nums.forEach((n) => { n.textContent = `+${Math.round(Number(n.dataset.fqCount) * e)}`; });
    if (u < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  setTimeout(() => root.querySelectorAll("[data-fq-bar]").forEach((b) => { b.style.width = `${b.dataset.fqBar}%`; }), 250);
}

// 寶箱(開箱動畫靠 CSS)
export const fqChest = () => `<div class="fq-chest"><i class="fq-chest-glow"></i><i class="fq-chest-lid"></i><i class="fq-chest-box"></i></div>`;

// 升階大演出:{ fq_img, fq_title, fq_sub };一次播一個,點一下換下一個
export function fqRevealQueue(item) {
  fq_reveals.push(item);
}

export function fqRevealFlush() {
  if (fq_revealing || !fq_reveals.length) return;
  const el = document.getElementById("fq-reveal");
  const r = fq_reveals.shift();
  fq_revealing = true;
  el.innerHTML = `<div class="fq-reveal-rays"></div><div class="fq-reveal-body">
    ${r.fq_img ? `<img src="${r.fq_img}" alt="">` : ""}<h3>${r.fq_title}</h3><p>${r.fq_sub}</p><small>點一下繼續</small></div>`;
  el.classList.add("on");
  if (navigator.vibrate) navigator.vibrate([40, 30, 80]);
  el.onclick = () => {
    el.classList.remove("on");
    fq_revealing = false;
    setTimeout(fqRevealFlush, 250);
  };
}

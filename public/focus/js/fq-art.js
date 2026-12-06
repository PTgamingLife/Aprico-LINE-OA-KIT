// LadyS 專注試煉 — AI 美術圖(img/);沒有圖的心魔沿用程式繪製
// 檔名:fq-hero-<主角key>-t<階>.webp、fq-demon-<心魔序號>-t<階>.webp、fq-bg-0.webp
import { fqDrawDemon, fqDemonHeight } from "./fq-demons.js";

const FQ_ART_LIST = {
  fq_bg: "img/fq-bg-0.webp",
  fq_heroes: Object.fromEntries(["shi_shen", "zheng_cai", "zheng_guan", "zheng_yin", "bi_jian"].map((k) => [k, [0, 1, 2, 3, 4]])),
  // 心魔:各自已完成的階段圖(其餘階沿用最近一階圖,再疊程式效果)
  fq_demons: { 0: [0, 1, 2, 3, 4], 1: [0, 1, 2, 3, 4], 2: [0, 1, 2, 3], 3: [0], 4: [0], 5: [0], 6: [0],
    7: [0, 1, 2, 3, 4], 8: [0], 9: [0] },
};

const fq_imgs = {};
function fqLoad(src) {
  if (!(src in fq_imgs)) {
    const im = new Image();
    fq_imgs[src] = null;
    im.onload = () => { fq_imgs[src] = im; window.dispatchEvent(new Event("fq-art-loaded")); };
    im.src = src;
  }
  return fq_imgs[src];
}

// 取得 ≤ 指定階的最高一張圖;還沒載入或沒有圖時回傳 null
function fqPick(prefix, id, tiers, tier) {
  const have = (tiers || []).filter((t) => t <= tier);
  if (!have.length) return null;
  return fqLoad(`img/${prefix}-${id}-t${Math.max(...have)}.webp`);
}

export const fqArtBg = () => fqLoad(FQ_ART_LIST.fq_bg);
export const fqArtHero = (key, tier) => fqPick("fq-hero", key, FQ_ART_LIST.fq_heroes[key], tier);
export const fqArtDemon = (idx, tier) => fqPick("fq-demon", idx, FQ_ART_LIST.fq_demons[idx], tier);
// 圖片網址(升階大演出用):≤ 指定階的最高一張
export function fqArtSrc(kind, id, tier) {
  const tiers = (kind === "hero" ? FQ_ART_LIST.fq_heroes[id] : FQ_ART_LIST.fq_demons[id]) || [];
  const have = tiers.filter((t) => t <= tier);
  return have.length ? `img/fq-${kind}-${id}-t${Math.max(...have)}.webp` : "";
}
// 這一階有沒有獨立圖(有就不再用程式疊光暈、冠飾)
export const fqArtHeroExact = (key, tier) => (FQ_ART_LIST.fq_heroes[key] || []).includes(tier);
const fqArtDemonExact = (idx, tier) => (FQ_ART_LIST.fq_demons[idx] || []).includes(tier);

// 心魔:有 AI 圖就畫圖,再依階段疊上氣場、金冠;沒有圖就用程式繪製
export function fqDrawDemonAny(ctx, idx, tier, x, y, s = 1, t = 0, flash = false) {
  const art = fqArtDemon(idx, tier);
  const h = fqDemonHeight(tier, s);
  if (art) {
    const ah = h * (s > 1 ? 1.05 : 1.25), aw = ah * art.width / art.height, bob = Math.sin(t * 4) * 1.5;
    const fx = !fqArtDemonExact(idx, tier) || tier === 0;
    ctx.save();
    if (fx && tier >= 2) { // 魔化以上:暗色氣場;真身:外圍火光
      ctx.fillStyle = tier >= 4 ? "rgba(227,190,43,.18)" : "rgba(30,30,30,.14)";
      ctx.beginPath(); ctx.ellipse(x, y - ah / 2, aw * 0.62, ah * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = flash ? 0.5 : tier === 0 ? 0.8 : 1;
    ctx.drawImage(art, x - aw / 2, y - ah + bob, aw, ah);
    ctx.globalAlpha = 1;
    if (fx && tier >= 3) { // 魔王以上:頭頂金冠
      const cy = y - ah + bob - 2;
      ctx.fillStyle = "#E3BE2B"; ctx.beginPath();
      ctx.moveTo(x - 7, cy); ctx.lineTo(x - 7, cy - 7); ctx.lineTo(x - 3.5, cy - 3); ctx.lineTo(x, cy - 9);
      ctx.lineTo(x + 3.5, cy - 3); ctx.lineTo(x + 7, cy - 7); ctx.lineTo(x + 7, cy); ctx.fill();
    }
    ctx.restore();
  } else fqDrawDemon(ctx, idx, tier, x, y, s, t, flash);
}

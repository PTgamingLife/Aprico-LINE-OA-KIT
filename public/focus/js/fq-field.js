// LadyS 專注試煉 — 戰場(canvas):主角們走在山水路上,心魔從右邊來
import { fqDemonHeight } from "./fq-demons.js";
import { fqArtBg, fqArtHero, fqArtHeroExact, fqDrawDemonAny } from "./fq-art.js";
import { FQ_DEMONS, FQ_HERO_BY_KEY, fqTierOf } from "./fq-data.js";

const FQ_W = 390, FQ_H = 300, FQ_GROUND = 238;
const FQ_LEAD_X = 205, FQ_GAP = 43; // 隊伍最前面主角的位置、主角間距
const FQ_SPAWN_S = 2.5, FQ_HIT_S = 0.3, FQ_ENEMY_SPEED = 42;
const FQ_KILL_SEC = 2, FQ_BOSS_SEC = 10; // 心魔約 2 秒倒下、頭目約 10 秒

export function fqCreateField(canvas, hooks) {
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = FQ_W * dpr; canvas.height = FQ_H * dpr;
  canvas.style.width = "100%"; canvas.style.aspectRatio = `${FQ_W} / ${FQ_H}`;
  ctx.scale(dpr, dpr);

  const f = {
    fq_model: null, fq_running: false, fq_boss_phase: false, fq_t: 0, fq_scroll: 0,
    fq_enemies: [], fq_fx: [], fq_spawn_cd: 0.5, fq_hit_cd: 0,
    fq_finale: null, fq_parts: [], fq_shake: 0, fq_slow: 0, fq_join: [],
  };

  const team = () => f.fq_model?.fq_team || [];
  const heroX = (i) => FQ_LEAD_X - i * FQ_GAP;
  const totalPower = () => team().reduce((s, k) => s + (f.fq_model.fq_powers[k] || 0), 0);
  const dps = () => Math.max(1, totalPower() / 10);

  function spawn(boss = false) {
    const m = f.fq_model;
    const theme = FQ_DEMONS.indexOf(m.fq_demon);
    const idx = boss || Math.random() < 0.4 ? theme : Math.floor(Math.random() * FQ_DEMONS.length);
    const hp = dps() * (boss ? FQ_BOSS_SEC : FQ_KILL_SEC);
    f.fq_enemies.push({ x: FQ_W + 30, hp, max: hp, idx, boss, flash: 0, wob: Math.random() * 6 });
  }

  function kill(e) {
    if (e.boss) { fqStartFinale(e); return; }
    hooks.fq_onKill(e.idx);
    for (let k = 0; k < 6; k++) { // 小墨點
      const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 60;
      f.fq_parts.push({ x: e.x, y: FQ_GROUND - 18, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, t: 0, life: 0.5, r: 1.5 + Math.random() * 2, c: "#1E1E1E" });
    }
  }

  // 擊敗頭目:慢動作、震動、墨色爆散與金光,1.6 秒後才結算
  function fqStartFinale(e) {
    const y = FQ_GROUND - 40;
    f.fq_finale = { t: 0, idx: e.idx, x: e.x, y };
    f.fq_shake = 0.6; f.fq_slow = 0.7;
    for (let k = 0; k < 70; k++) {
      const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 190, gold = k % 3 === 0;
      f.fq_parts.push({ x: e.x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, t: 0, life: 0.9 + Math.random() * 0.9,
        r: gold ? 1.5 + Math.random() * 2 : 2 + Math.random() * 5, c: gold ? "#E3BE2B" : "#1E1E1E" });
    }
    if (navigator.vibrate) navigator.vibrate([60, 40, 140]);
  }

  const frontX = (i) => FQ_LEAD_X + 44 + i * 36;

  function step(dt) {
    if (f.fq_finale) {
      f.fq_finale.t += dt;
      if (f.fq_finale.t >= 1.6) { const idx = f.fq_finale.idx; f.fq_finale = null; f.fq_boss_phase = false; hooks.fq_onBossDead(idx); }
    }
    f.fq_shake = Math.max(0, f.fq_shake - dt);
    if (f.fq_slow > 0) { f.fq_slow -= dt; dt *= 0.3; }
    f.fq_parts.forEach((p) => { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; p.vx *= 0.98; });
    f.fq_parts = f.fq_parts.filter((p) => p.t < p.life);
    f.fq_join.forEach((j) => { j.t += dt; });
    f.fq_join = f.fq_join.filter((j) => j.t < 2.5);
    f.fq_t += dt;
    const blocked = f.fq_enemies.some((e) => e.x < frontX(0) + 2);
    f.fq_walking = !blocked;
    f.fq_scroll += (blocked ? 0 : f.fq_running ? 60 : 24) * dt;
    if (f.fq_running && !f.fq_boss_phase) {
      f.fq_spawn_cd -= dt;
      if (f.fq_spawn_cd <= 0 && f.fq_enemies.length < 6) { spawn(); f.fq_spawn_cd = FQ_SPAWN_S; }
    }
    f.fq_enemies.forEach((e, i) => {
      e.x = Math.max(frontX(i) + (e.boss ? 16 : 0), e.x - FQ_ENEMY_SPEED * dt);
      e.flash = Math.max(0, e.flash - dt);
    });
    // 主角輪流攻擊最前面的心魔
    const front = f.fq_enemies[0];
    f.fq_hit_cd -= dt;
    if (front && front.x < FQ_W - 20 && f.fq_hit_cd <= 0 && team().length) {
      f.fq_hit_cd = FQ_HIT_S;
      const i = Math.floor(Math.random() * team().length), key = team()[i];
      const dmg = Math.max(1, Math.round(dps() * FQ_HIT_S * (0.8 + Math.random() * 0.4)));
      front.hp -= dmg; front.flash = 0.12;
      const c = FQ_HERO_BY_KEY[key].fq_color;
      f.fq_fx.push({ k: "shot", x0: heroX(i) + 8, y0: FQ_GROUND - 22, x1: front.x, y1: FQ_GROUND - fqDemonHeight(f.fq_model.fq_demon_tiers[front.idx], front.boss ? 1.5 : 1) * 0.6, t: 0, c });
      f.fq_fx.push({ k: "num", x: front.x + (Math.random() * 30 - 15), y: FQ_GROUND - 60, t: 0, v: dmg, c });
      if (front.hp <= 0) { f.fq_enemies.shift(); kill(front); }
    }
    f.fq_fx.forEach((x) => { x.t += dt; });
    f.fq_fx = f.fq_fx.filter((x) => x.t < (x.k === "num" ? 0.9 : 0.25));
  }

  // ---- 繪製 ----
  function drawBg() {
    ctx.clearRect(0, 0, FQ_W, FQ_H);
    const bg = fqArtBg();
    if (bg) { // 水墨山水圖:左右鏡像交替平鋪
      const w = FQ_H * bg.width / bg.height, off = (f.fq_scroll * 0.3) % (w * 2);
      for (let x = -off, k = 0; x < FQ_W; x += w, k++) {
        ctx.save();
        if (k % 2) { ctx.translate(x + w, 0); ctx.scale(-1, 1); ctx.drawImage(bg, 0, 0, w, FQ_H); }
        else ctx.drawImage(bg, x, 0, w, FQ_H);
        ctx.restore();
      }
    } else {
      ctx.fillStyle = "#E6E7E4"; ctx.fillRect(0, 0, FQ_W, FQ_H);
    }
    // 小路:淡墨路面 + 路面紋
    ctx.fillStyle = "rgba(195,198,192,.85)"; ctx.fillRect(0, FQ_GROUND - 4, FQ_W, FQ_H - FQ_GROUND + 4);
    ctx.strokeStyle = "#9A9C97"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, FQ_GROUND - 4); ctx.lineTo(FQ_W, FQ_GROUND - 4); ctx.stroke();
    ctx.strokeStyle = "rgba(122,122,120,.4)";
    for (let x = -((f.fq_scroll * 1.2) % 40); x < FQ_W; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, FQ_GROUND + 18); ctx.lineTo(x + 14, FQ_GROUND + 18); ctx.stroke();
    }
  }

  function drawHero(key, i) {
    const m = f.fq_model, h = FQ_HERO_BY_KEY[key];
    const lv = m.fq_levels[key], tier = fqTierOf(lv);
    const x = heroX(i);
    // 跳著前進:每人節奏錯開;落地壓扁、騰空拉長、身體往右前傾;停下打怪時輕輕彈
    const walk = f.fq_walking, rate = walk ? 1.6 : 0.9, ph = (f.fq_t * rate + i * 0.37) % 1;
    const air = Math.sin(Math.PI * ph);
    const hop = walk ? air * 9 : air * 2.5;
    const sy = walk ? 1 + air * 0.06 - (ph < 0.12 ? (0.12 - ph) * 0.9 : 0) : 1 + air * 0.02;
    const sx = 2 - sy;
    const lean = walk ? 0.1 + Math.sin(Math.PI * 2 * ph) * 0.03 : 0.04;
    const join = f.fq_join.find((j) => j.key === key);
    ctx.save(); ctx.translate(x, FQ_GROUND);
    if (join) { // 新主角加入:金光
      ctx.fillStyle = `rgba(227,190,43,${0.5 * (1 - join.t / 2.5)})`;
      ctx.beginPath(); ctx.arc(0, -22, 26 + join.t * 8, 0, Math.PI * 2); ctx.fill();
    }
    // 影子:跳越高越小越淡
    ctx.fillStyle = `rgba(30,30,30,${0.18 - air * 0.08})`;
    ctx.beginPath(); ctx.ellipse(0, 2, 12 - air * 4, 3, 0, 0, Math.PI * 2); ctx.fill();
    // 落地墨煙:剛落地的 0.3 個循環內,在腳後方散開
    if (walk && ph < 0.3) {
      const u = ph / 0.3;
      ctx.fillStyle = `rgba(90,90,88,${0.35 * (1 - u)})`;
      [[-8, 0.9], [-13, 0.6], [-4, 0.5]].forEach(([dx, r]) => {
        ctx.beginPath(); ctx.arc(dx - u * 8, -1 - u * 4, (2 + u * 4) * r + 1, 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.save(); ctx.translate(0, -hop); ctx.rotate(lean); ctx.scale(sx, sy);
    const art = fqArtHero(key, tier);
    if (art) {
      const hh = 52, w = hh * art.width / art.height;
      if (!fqArtHeroExact(key, tier) && tier >= 4) { ctx.strokeStyle = "#E3BE2B"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, -24, 22, f.fq_t, f.fq_t + Math.PI * 1.5); ctx.stroke(); }
      ctx.drawImage(art, -w / 2, -hh + 5, w, hh); // 圖下緣有留白,往下貼地
    } else {
      ctx.fillStyle = h.fq_color; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(0, -26); ctx.lineTo(8, 0); ctx.fill();
      ctx.fillStyle = "#FBF6F0"; ctx.strokeStyle = h.fq_color; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, -30, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore(); // 名字不跟著跳
    ctx.fillStyle = h.fq_color; ctx.font = "bold 10px serif"; ctx.textAlign = "center";
    ctx.fillText(h.fq_name, 0, 14);
    ctx.fillStyle = "#3A3A38"; ctx.font = "9px serif"; ctx.fillText(`Lv${lv}`, 0, 25);
    ctx.restore();
  }

  function drawEnemy(e) {
    const s = e.boss ? 1.5 : 1, x = e.x, y = FQ_GROUND;
    const tier = f.fq_model.fq_demon_tiers[e.idx];
    const d = FQ_DEMONS[e.idx], h = fqDemonHeight(tier, s);
    fqDrawDemonAny(ctx, e.idx, tier, x, y, s, f.fq_t + e.wob, e.flash > 0);
    ctx.fillStyle = "#3A3A38"; ctx.font = `${e.boss ? "bold 11" : "8.5"}px serif`; ctx.textAlign = "center";
    ctx.fillText(e.boss ? `${d.fq_boss}・${d.fq_trait}` : `${d.fq_trait}之影`, x, e.boss ? y - h - 14 : y + 13);
    if (e.boss || e.hp < e.max) {
      ctx.fillStyle = "rgba(30,30,30,.15)"; ctx.fillRect(x - 16 * s, y - h - 8, 32 * s, 3);
      ctx.fillStyle = "#3A3A38"; ctx.fillRect(x - 16 * s, y - h - 8, 32 * s * Math.max(0, e.hp / e.max), 3);
    }
  }

  function drawFx() {
    f.fq_fx.forEach((x) => {
      if (x.k === "shot") {
        const u = x.t / 0.25;
        ctx.fillStyle = x.c; ctx.beginPath(); ctx.arc(x.x0 + (x.x1 - x.x0) * u, x.y0 + (x.y1 - x.y0) * u, 3, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.globalAlpha = 1 - x.t / 0.9; ctx.fillStyle = "#B8951A";
        ctx.font = "bold 13px serif"; ctx.textAlign = "center";
        ctx.fillText(fqFmt(x.v), x.x, x.y - x.t * 30); ctx.globalAlpha = 1;
      }
    });
  }

  function drawFinale() {
    f.fq_parts.forEach((p) => {
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.life); ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    const fin = f.fq_finale;
    if (!fin) return;
    if (fin.t < 0.35) {
      ctx.fillStyle = `rgba(255,236,170,${0.55 * (1 - fin.t / 0.35)})`; ctx.fillRect(-20, -20, FQ_W + 40, FQ_H + 40);
    }
    const s = Math.min(1, fin.t / 0.25), a = fin.t > 1.2 ? Math.max(0, 1 - (fin.t - 1.2) / 0.4) : 1;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(FQ_W * 0.62, FQ_H * 0.32); ctx.scale(0.6 + 0.4 * s, 0.6 + 0.4 * s);
    ctx.font = "bold 44px 'LXGW WenKai TC', serif"; ctx.textAlign = "center"; ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(250,250,248,.9)"; ctx.strokeText("擊退", 0, 0);
    ctx.fillStyle = "#1E1E1E"; ctx.fillText("擊退", 0, 0);
    ctx.font = "bold 14px serif"; ctx.fillStyle = "#B8951A"; ctx.fillText(FQ_DEMONS[fin.idx].fq_boss, 0, 24);
    ctx.restore();
  }

  function draw() {
    if (!f.fq_model) return;
    drawBg();
    ctx.save();
    if (f.fq_shake > 0) ctx.translate((Math.random() - 0.5) * 12 * f.fq_shake, (Math.random() - 0.5) * 12 * f.fq_shake);
    team().slice().reverse().forEach((k) => drawHero(k, team().indexOf(k)));
    f.fq_enemies.slice().reverse().forEach(drawEnemy);
    drawFx();
    drawFinale();
    ctx.restore();
  }

  return {
    fq_setModel(m) { f.fq_model = m; },
    fq_setRunning(on) { f.fq_running = on; if (!on) { f.fq_enemies = []; f.fq_boss_phase = false; f.fq_finale = null; } },
    fq_startBoss() { if (f.fq_boss_phase) return; f.fq_boss_phase = true; spawn(true); },
    fq_heroJoined(key) { f.fq_join.push({ key, t: 0 }); },
    fq_step(dt) { const n = Math.ceil(dt / 0.05); for (let i = 0; i < n; i++) step(dt / n); },
    fq_draw: draw,
  };
}

export function fqFmt(v) {
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}m`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

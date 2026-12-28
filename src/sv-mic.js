// 錄音測試頁 (sv-mic.html)：確認 LINE 頁面裡能不能看稿錄音，再決定錄短影音怎麼做。
// 只在這支手機上測，不登入、不上傳、不碰資料庫。測完按「複製結果」貼回來。
import './fresh.js';
import { SV_CPM, SV_CPM_MAX, SV_CPM_MIN, svDevice, svJudge, svMicError, svReport } from './sv-rec-model.js';
import { svDecode, svRecorder } from './sv-rec.js';
import { svPrompter } from './sv-prompt.js';

const LIFF_ID = '2012197506-Vmb4O5iT';
const SCRIPTS = [
  '很多人問我，每天要拍短影音，會不會很花時間？其實我一次就錄完半個月的量。第一步，先把稿子寫好，一次準備十篇，不要邊想邊錄。第二步，打開提詞機，字會自己往上捲，照著唸就好，唸錯了就重錄這一篇。第三步，錄完一篇，下一篇會自己跳出來，中間不用再找檔案。你可能會擔心，看稿會不會很不自然？我的做法是，把速度調慢一點，每一句唸完停半秒，聽起來就像在聊天。最後一個提醒，找一個安靜的房間，手機離嘴巴一個手掌遠，聲音會乾淨很多。今天就先錄三篇試試看，半小時就夠了。',
  '這是第二篇，錄完第一篇就自己跳過來了。請照著唸完這兩句，看看這次有沒有再問一次麥克風。',
  '這是第三篇，也是最後一篇。這次會重新打開麥克風，請留意有沒有再跳出允許的視窗。',
];
const root = document.getElementById('sv-mic');
const device = svDevice(navigator.userAgent);
const R = {
  rec: { name: '錄滿一篇（約 45 秒）' }, hear: { name: '播放聽得到自己的聲音' }, wake: { name: '錄音時螢幕沒有變暗' },
  two: { name: '第 2 篇接著錄（同一個麥克風）' }, three: { name: '第 3 篇重新打開麥克風' }, ask: { name: '第 2、3 篇沒有再問權限' },
  away: { name: '錄到一半切到別的 app' }, png: { name: '從相簿選透明圖' },
};
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((c) => c != null && c !== false));
  return el;
};
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: `sv-btn ${cls}`.trim(), onclick }, text);
let cpm = SV_CPM;
const keep = {}; // 錄好的檔（播放用），只留在這一頁
let busy = false; // 正在錄的時候再按一次不會重複開始

function set(key, ok, text) {
  Object.assign(R[key], { ok, text });
  draw();
}
const line = (key) =>
  R[key].text ? h('p', { class: `sv-res ${R[key].ok ? 'good' : 'bad'}`, role: 'status' }, `${R[key].ok ? '✅' : '❌'} ${R[key].text}`) : null;
/** 只有人知道答案的問題：兩個按鈕。 */
const ask = (key, q, good, bad) =>
  h('div', {}, h('p', { class: 'sv-soft' }, q),
    h('div', { class: 'sv-ask' },
      h('button', { type: 'button', class: 'sv-btn ghost', 'aria-pressed': String(R[key].ok === true), onclick: () => set(key, true, good) }, good),
      h('button', { type: 'button', class: 'sv-btn ghost', 'aria-pressed': String(R[key].ok === false), onclick: () => set(key, false, bad) }, bad)));

/** 錄一篇：倒數 3 秒、字往上捲、按停或唸完就結束。 */
async function take(rec, script, label, { hint, autoStop = true } = {}) {
  const count = h('div', { class: 'sv-count', role: 'status' }, '3');
  const bar = h('i');
  const clock = h('span', {}, '0 秒');
  const speed = h('output', {}, `${cpm} 字`);
  let finish;
  const ended = new Promise((ok) => (finish = ok));
  const pr = svPrompter(script, { cpm, onEnd: () => autoStop && setTimeout(() => finish(), 1200) });
  const stage = h('div', { class: 'sv-stage', role: 'dialog', 'aria-label': label },
    h('div', { class: 'sv-top' }, h('span', {}, label), clock), pr.el,
    h('div', { class: 'sv-tools' }, hint ? h('p', {}, hint) : null, h('div', { class: 'sv-meter', 'aria-hidden': 'true' }, bar),
      h('label', {}, '慢', h('input', { type: 'range', min: SV_CPM_MIN, max: SV_CPM_MAX, step: 10, value: cpm, 'aria-label': '字幕速度，每分鐘幾個字', oninput: (e) => { cpm = Number(e.target.value); pr.speed(cpm); speed.textContent = `${cpm} 字`; } }), h('span', {}, '快　', speed)),
      h('button', { type: 'button', class: 'sv-stop', onclick: () => finish() }, '完成')),
    count);
  document.body.append(stage);
  let timer = 0;
  try {
    for (const n of [3, 2, 1]) ((count.textContent = String(n)), await wait(1000));
    count.remove();
    rec.start();
    pr.play();
    const t0 = Date.now();
    timer = setInterval(() => {
      bar.style.width = Math.min(100, rec.level() * 160) + '%';
      clock.textContent = `${Math.floor((Date.now() - t0) / 1000)} 秒`;
    }, 100);
    await ended;
    const got = await rec.stop();
    const real = await svDecode(got.blob);
    const all = { ...got, sec: real.sec, peak: Math.max(real.peak, got.peak), size: got.blob.size };
    return { ...all, judge: svJudge(all) };
  } finally {
    clearInterval(timer);
    pr.pause();
    stage.remove();
  }
}
const say = (r) => `${r.judge.why}（錄 ${r.wall.toFixed(1)} 秒、檔案 ${r.sec.toFixed(1)} 秒、${r.type || '格式不明'}、${Math.round(r.size / 1024)} KB）`;
function hold(key, blob) {
  if (keep[key]) URL.revokeObjectURL(keep[key]);
  keep[key] = URL.createObjectURL(blob);
}

/** 測試 1：連錄三篇。前兩篇用同一個麥克風，第三篇關掉重開。 */
async function runThree() {
  if (busy) return;
  busy = true;
  const rec = svRecorder();
  let at = 'rec';
  let lock = null;
  try {
    await rec.open();
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    for (const [i, key] of ['rec', 'two', 'three'].entries()) {
      at = key;
      if (key === 'three') {
        rec.close();
        await rec.open();
      }
      const r = await take(rec, SCRIPTS[i], `第 ${i + 1} 篇，共 3 篇`);
      hold(key, r.blob);
      const short = key === 'rec' && r.judge.ok && r.wall < 40;
      set(key, r.judge.ok && !short, short ? `只錄了 ${r.wall.toFixed(0)} 秒，請唸完整篇再測一次` : say(r));
    }
  } catch (e) {
    set(at, false, `${svMicError(e)}（${e?.name || '不明原因'}）`);
  } finally {
    busy = false;
    rec.close();
    lock?.release?.().catch?.(() => {});
  }
}
/** 測試 2：錄到一半離開 10 秒再回來。 */
async function runAway() {
  if (busy) return;
  busy = true;
  const rec = svRecorder();
  try {
    await rec.open();
    const r = await take(rec, SCRIPTS[0], '切換測試', { autoStop: false, hint: '現在回到手機桌面等 10 秒，再回到 LINE，唸兩句後按「完成」。' });
    hold('away', r.blob);
    if (r.away < 3) return set('away', false, '這次沒有離開頁面，請再試一次');
    const ended = r.events.includes('ended');
    set('away', !ended && r.size > 0 && r.sec > 0, `離開 ${r.away.toFixed(0)} 秒，錄 ${r.wall.toFixed(0)} 秒、檔案 ${r.sec.toFixed(0)} 秒${ended ? '，麥克風被關掉了' : ''}`);
  } catch (e) {
    set('away', false, `${svMicError(e)}（${e?.name || '不明原因'}）`);
  } finally {
    busy = false;
    rec.close();
  }
}
/** 測試 3：相簿的透明圖選進來後，是不是還透明。 */
async function checkPng(f) {
  if (!f) return;
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const n = 128, c = Object.assign(document.createElement('canvas'), { width: n, height: n }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data;
    let clear = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 16) clear++;
    const pct = Math.round((clear / (n * n)) * 100);
    set('png', pct >= 5, `${pct >= 5 ? `還是透明的，透明佔 ${pct}%` : '背景不透明了'}（${f.type || '格式不明'}、${img.naturalWidth}×${img.naturalHeight}）`);
  } catch {
    set('png', false, `這張圖打不開（${f.type || '格式不明'}）`);
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function openOut(b) {
  b.disabled = true;
  const url = new URL('./sv-mic.html', location.href).href;
  try {
    if (!window.liff)
      await new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src: 'https://static.line-scdn.net/liff/edge/2/sdk.js', onload: ok, onerror: no })));
    await window.liff.init({ liffId: LIFF_ID });
    window.liff.openWindow({ url, external: true });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
  b.disabled = false;
}

function draw() {
  const report = svReport(device, Object.values(R));
  const area = h('textarea', { rows: '11', readonly: '', 'aria-label': '測試結果' });
  area.value = report;
  const copy = btn('複製結果', async () => {
    try {
      await navigator.clipboard.writeText(report);
      copy.textContent = '已複製，貼回來就好';
    } catch {
      area.focus();
      area.select();
      copy.textContent = '請長按上面的文字複製';
    }
  });
  const file = h('input', { type: 'file', accept: 'image/*', 'aria-label': '選一張透明背景的圖', onchange: (e) => checkPng(e.target.files?.[0]) });
  const play = (key) => (keep[key] ? h('audio', { controls: '', src: keep[key], preload: 'metadata' }) : null);
  root.replaceChildren(
    h('h1', {}, '錄音測試'),
    h('p', { class: 'sv-soft' }, `${[device.os, device.line, device.where].filter(Boolean).join('、')}。錄音只留在這支手機，不會上傳。`),
    h('section', { class: 'sv-card' },
      h('h2', {}, '1. 連錄三篇'),
      h('p', { class: 'sv-soft' }, '按下後允許麥克風，照著亮起來的字唸。第 1 篇約 45 秒，後面兩篇各約 10 秒，會自己跳下一篇。'),
      btn(R.rec.text ? '重新錄三篇' : '開始錄音', runThree), line('rec'), play('rec'), line('two'), line('three'),
      keep.rec ? ask('hear', '播放上面的錄音，聽得到自己的聲音嗎？', '聽得到', '聽不到') : null,
      keep.rec ? ask('wake', '錄第 1 篇時，螢幕有沒有自己變暗？', '沒有變暗', '有變暗') : null,
      keep.three ? ask('ask', '錄第 2、3 篇時，有沒有再問一次麥克風？', '沒有再問', '有再問') : null),
    h('section', { class: 'sv-card' },
      h('h2', {}, '2. 錄到一半離開'),
      h('p', { class: 'sv-soft' }, '開始錄之後回到手機桌面等 10 秒，再回來按「完成」。'),
      btn('開始切換測試', runAway, 'ghost'), line('away'), play('away')),
    h('section', { class: 'sv-card' },
      h('h2', {}, '3. 選一張透明背景的圖'),
      h('p', { class: 'sv-soft' }, '請 ChatGPT 畫一張透明背景的圖，存到相簿後從這裡選。'),
      h('div', { class: 'sv-btn ghost sv-pick' }, '從相簿選圖', file), line('png')),
    h('section', { class: 'sv-card' }, h('h2', {}, '4. 把結果貼回來'), area, copy),
    h('section', { class: 'sv-card' },
      h('h2', {}, '在 LINE 裡錄不了？'),
      h('p', { class: 'sv-soft' }, '用手機瀏覽器打開同一頁，再測一次。'),
      btn('用手機瀏覽器打開', (e) => openOut(e.currentTarget), 'ghost')),
  );
}
draw();

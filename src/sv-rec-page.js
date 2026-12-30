// 看稿錄音 (sv-rec.html，LIFF，程式代號 sv_rec_)：貼很多篇稿 → 看稿一篇一篇錄 → 勾選要做的 → 到會員中心確認。
// 錄音先留在手機（sv-rec-store.js），傳到了才刪；錄到一半離開或斷線，已經錄的都還在。
import './fresh.js';
import { relogin, tokenExpired } from './relogin.js';
import { APRICO_STUDIO_API } from './aprico-api.js';
import { SV_CPM, SV_CPM_MAX, SV_CPM_MIN, SV_REC_BATCH, SV_REC_HARD, svFit, svHalve, svMicError, svScripts, svWarn } from './sv-rec-model.js';
import { svDecode, svRecorder } from './sv-rec.js';
import { svPrompter } from './sv-prompt.js';
import { svDrop, svKeep, svKept } from './sv-rec-store.js';

const LIFF_ID = '2012197506-Vmb4O5iT';
const MEMBER = './member.html?tab=sv';
const root = document.getElementById('sv-rec');
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
};
const btn = (text, onclick, cls = '', more = {}) => h('button', { type: 'button', class: `sv-btn ${cls}`.trim(), onclick, ...more }, text);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const pref = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(`sv_rec_${k}`) ?? '';
    localStorage.setItem(`sv_rec_${k}`, v);
  } catch {
    // 不能存就用預設值
  }
  return '';
};
const clamp = (v, lo, hi, or) => (v >= lo && v <= hi ? v : or);

let cpm = clamp(Number(pref('cpm')), SV_CPM_MIN, SV_CPM_MAX, SV_CPM);
let size = clamp(Number(pref('size')), 20, 44, 27);
let data = null; // sv_rec_list
let takes = new Map(); // 還在手機裡的錄音
const failed = new Map(); // 上傳失敗的原因
const urls = new Map(); // 播放用的網址
const picked = new Set();
let recording = false; // 正在錄的時候不重新登入、不重畫
let editing = null; // { id, text }
let note = '', micNote = '', busy = false;

async function api(action, extra = {}) {
  const again = () => !recording && relogin(window.liff);
  if (tokenExpired(window.liff) && again()) return new Promise(() => {});
  const res = await fetch(APRICO_STUDIO_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, idToken: window.liff.getIDToken(), ...extra }),
  }).catch(() => {
    throw Error('網路不穩，請再試一次');
  });
  const out = await res.json().catch(() => ({}));
  if (res.status === 401 && again()) return new Promise(() => {});
  if (!res.ok) throw Error(typeof out.error === 'string' ? out.error : '暫時無法連線，請稍後再試');
  return out;
}
async function load() {
  data = await api('sv_rec_list');
  takes = await svKept();
  for (const id of [...picked]) if (!data.rows.some((r) => r.id === id && r.status === 'recorded')) picked.delete(id);
  draw();
}
const tell = (e) => ((note = '⚠️ ' + (e?.message ?? e)), draw());

// ── 上傳：一篇一篇傳，失敗會自己再試，重錄的蓋掉舊的 ──
const sending = new Set();
async function send(id) {
  if (sending.has(id)) return;
  sending.add(id);
  try {
    for (let n = 0; ; n++) {
      const t = takes.get(id);
      if (!t?.done) return;
      try {
        const body = new Blob(t.parts, { type: t.type });
        const { url } = await api('sv_rec_upload', { id, type: t.type });
        const up = await fetch(url, { method: 'PUT', headers: { 'content-type': t.type, 'x-upsert': 'true' }, body });
        if (!up.ok) throw Error('上傳失敗');
        await api('sv_rec_done', { id, type: t.type, seconds: t.sec });
        if (takes.get(id) !== t) {
          n = -1; // 上傳時又重錄了：再傳新的
          continue;
        }
        takes.delete(id);
        failed.delete(id);
        await svDrop(id);
        const row = data.rows.find((r) => r.id === id);
        if (row) Object.assign(row, { status: 'recorded', seconds: Math.round(t.sec), error: '', audioUrl: localUrl(t) });
        return;
      } catch (e) {
        if (n >= 3) return void failed.set(id, e.message);
        await wait([2000, 6000, 15000][n]);
      }
    }
  } finally {
    sending.delete(id);
    draw();
  }
}
const sendAll = () => {
  for (const t of takes.values()) if (t.done && data?.rows.some((r) => r.id === t.id)) (failed.delete(t.id), send(t.id));
  draw();
};
function localUrl(t) {
  const old = urls.get(t.id);
  if (old?.at === t.at) return old.url;
  if (old) URL.revokeObjectURL(old.url);
  const url = URL.createObjectURL(new Blob(t.parts, { type: t.type }));
  urls.set(t.id, { at: t.at, url });
  return url;
}

// ── 錄一篇 ──
/** 倒數、提詞、錄音。回錄到的東西；倒數時按離開回 null。 */
async function take(rec, hook, row, label) {
  const count = h('div', { class: 'sv-count', role: 'status' }, '3');
  const bar = h('i');
  const clock = h('span', {}, '0 秒');
  let finish, ended = false, cut = false, gone = false;
  const over = new Promise((ok) => (finish = ok));
  const pr = svPrompter(row.script, { cpm, onEnd: () => (ended = true) });
  pr.el.style.setProperty('--sv-size', size + 'px');
  const slide = (name, min, max, step, value, on) =>
    h('label', {}, name, h('input', { type: 'range', min, max, step, value, 'aria-label': name, oninput: (e) => on(Number(e.target.value)) }), h('output', {}, ''));
  const stop = h('button', { type: 'button', class: 'sv-stop', onclick: () => finish() }, '完成');
  const speed = slide('字幕速度', SV_CPM_MIN, SV_CPM_MAX, 10, cpm, (v) => (pr.speed((cpm = v)), pref('cpm', v), show()));
  const big = slide('字的大小', 20, 44, 1, size, (v) => (pr.el.style.setProperty('--sv-size', (size = v) + 'px'), pr.fit(), pref('size', v), show()));
  const show = () => ((speed.lastChild.textContent = `${cpm} 字`), (big.lastChild.textContent = `${size}`));
  show();
  const stage = h('div', { class: 'sv-stage', role: 'dialog', 'aria-label': label },
    h('div', { class: 'sv-top' }, h('button', { type: 'button', class: 'sv-leave', onclick: () => ((gone = cut = true), finish()) }, '離開'), h('span', {}, label), clock),
    pr.el, h('div', { class: 'sv-tools' }, h('div', { class: 'sv-meter', 'aria-hidden': 'true' }, bar), speed, big, stop), count);
  document.body.append(stage);
  let timer = 0, saved = 0;
  const at = Date.now();
  try {
    for (let n = 3; n > 0; n--) {
      count.textContent = String(n);
      await Promise.race([wait(1000), over]);
      if (gone) return null;
      if (document.hidden) {
        await new Promise((ok) => document.addEventListener('visibilitychange', ok, { once: true }));
        n = 4; // 倒數時離開：回來重新數
      }
    }
    count.remove();
    const old = takes.get(row.id); // 重錄時，新的至少錄到 3 秒才蓋掉舊的
    hook.onCut = () => ((cut = true), finish());
    hook.onChunk = (parts, type) => {
      if (parts.length < saved + 3) return;
      saved = parts.length;
      svKeep({ id: row.id, type, parts: [...parts], sec: 0, done: false, at });
    };
    rec.start();
    pr.play();
    const t0 = Date.now();
    let quiet = 0, heard = false;
    timer = setInterval(() => {
      const level = rec.level(), sec = (Date.now() - t0) / 1000;
      bar.style.width = Math.min(100, level * 160) + '%';
      clock.textContent = `${Math.floor(sec)} 秒`;
      heard ||= level > 0.05;
      // 字捲完而且停了 2 秒沒說話，就當作唸完；沒有音量可看時等 8 秒。
      quiet = ended && level < 0.04 ? quiet + 0.1 : 0;
      if (quiet >= (heard ? 2 : 8) || sec >= SV_REC_HARD) finish();
    }, 100);
    await over;
    clearInterval(timer);
    hook.onCut = hook.onChunk = null;
    const got = await rec.stop();
    const real = await svDecode(got.blob);
    const r = { id: row.id, type: got.type, parts: [got.blob], sec: real.sec || got.wall, done: false, at };
    if (!got.blob.size) (old ? await svKeep(old) : await svDrop(row.id));
    else (takes.set(row.id, r), await svKeep(r));
    if (!got.blob.size && old) takes.set(row.id, old);
    const warn = svWarn({ sec: real.sec, wall: got.wall, peak: Math.max(real.peak, got.peak), size: got.blob.size, cut: (cut && !gone) || got.muted > 1, script: row.script });
    return { r, size: got.blob.size, warn: warn || (gone ? '你按了離開，這段先幫你留著。' : '') };
  } finally {
    hook.onCut = hook.onChunk = null;
    clearInterval(timer);
    pr.pause();
    stage.remove();
  }
}
/** 錄完一篇：沒問題 2 秒後自動下一篇；有問題停下來讓會員選。回 'next' | 'again' | 'stop' | 'later'。 */
function ask({ r, size: bytes, warn }, label, more) {
  return new Promise((ok) => {
    let timer = 0;
    const end = (v) => (clearInterval(timer), box.remove(), ok(v));
    const hold = () => (clearInterval(timer), (tick.textContent = ''));
    const tick = h('p', { role: 'status' }, '');
    const again = (cls) => btn('重錄這一篇', () => end('again'), cls);
    const play = bytes ? h('audio', { controls: true, preload: 'metadata', src: localUrl(r), onplay: hold }) : null;
    const box = h('div', { class: 'sv-done', role: 'dialog', 'aria-label': label },
      h('h2', {}, warn ? '這一篇要不要重錄？' : `✅ ${label}錄好了，${Math.round(r.sec)} 秒`),
      warn ? h('p', { class: 'warn', role: 'alert' }, warn) : tick, play,
      warn
        ? [again(''), bytes ? btn(more ? '就用這段，錄下一篇' : '就用這段', () => end('next'), 'ghost') : null, btn('先離開，晚點再決定', () => end('later'), 'ghost')]
        : [btn(more ? '錄下一篇' : '完成', () => end('next')), again('ghost'), more ? btn('先停在這裡', () => end('stop'), 'ghost') : null]);
    document.body.append(box);
    if (!warn && more) {
      let n = 2;
      const say = () => (tick.textContent = `${n} 秒後錄下一篇`);
      say();
      timer = setInterval(() => (--n > 0 ? say() : end('next')), 1000);
    }
  });
}
async function accept(r) {
  const t = { ...r, done: true };
  takes.set(t.id, t);
  failed.delete(t.id);
  if (!(await svKeep(t))) note = '這支手機不能先存錄音，傳完前請不要關掉這一頁。';
  send(t.id);
}
async function session(rows) {
  if (recording || !rows.length) return;
  recording = true;
  note = micNote = '';
  const hook = {};
  const rec = svRecorder({ onCut: (w) => hook.onCut?.(w), onChunk: (p, t) => hook.onChunk?.(p, t) });
  let lock = null;
  try {
    for (let i = 0; i < rows.length; i++) {
      if (!rec.isOpen) {
        rec.close();
        await rec.open();
      }
      lock = await navigator.wakeLock?.request('screen').catch(() => null); // 離開頁面會自動放掉，每篇重新拿
      const label = rows.length > 1 ? `第 ${i + 1} 篇，共 ${rows.length} 篇` : '這一篇';
      const got = await take(rec, hook, rows[i], label);
      if (!got) break;
      const what = await ask(got, rows.length > 1 ? `第 ${i + 1} 篇` : '', i < rows.length - 1);
      if (what === 'later') break;
      if (what === 'again') {
        i--;
        continue;
      }
      await accept(got.r);
      if (what === 'stop') break;
    }
  } catch (e) {
    micNote = svMicError(e);
  } finally {
    rec.close();
    lock?.release?.().catch?.(() => {});
    recording = false;
    draw();
  }
}
function openOut() {
  const url = new URL('./sv-rec.html', location.href).href;
  try {
    window.liff.openWindow({ url, external: true });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

// ── 貼稿（只建一次，打字時不會被重畫打斷）──
function pasteCard() {
  const area = h('textarea', { class: 'sv-paste', 'aria-label': '貼上稿子', placeholder: '貼上第一篇稿子…\n---\n貼上第二篇稿子…', oninput: () => update() });
  area.value = pref('draft');
  const list = h('div', { class: 'sv-list' });
  const msg = h('p', { class: 'sv-res bad', role: 'alert' });
  const save = btn('存起來', async () => {
    save.disabled = true;
    msg.textContent = '';
    try {
      await api('sv_rec_save', { scripts: svScripts(area.value) });
      area.value = '';
      update();
      await load();
      document.getElementById('sv-todo')?.scrollIntoView({ behavior: 'smooth' });
    } catch (e) {
      msg.textContent = '⚠️ ' + e.message;
      save.disabled = false;
    }
  });
  function update() {
    pref('draft', area.value);
    const all = svScripts(area.value);
    let bad = 0;
    list.replaceChildren(...all.map((s, i) => {
      const f = svFit(s);
      const no = f.state === 'few' || f.state === 'many';
      if (no) bad++;
      const why = { few: '太短，至少 40 個字', many: '太長，最多 400 個字', short: '偏短，短影音至少 15 秒', long: '超過 60 秒，做的時候要刪掉幾句' }[f.state];
      const split = f.state === 'many' || f.state === 'long' ? btn('分成兩篇', () => {
        all.splice(i, 1, ...svHalve(s));
        area.value = all.join('\n---\n');
        update();
      }, 'ghost') : null;
      return h('div', { class: 'sv-row' + (why ? ' warn' : '') }, h('p', { class: 'sv-text' }, s),
        h('small', { class: no ? 'bad' : '' }, `第 ${i + 1} 篇・${f.n} 字・約 ${f.sec} 秒${why ? `・${why}` : ''}`), split ? h('div', { class: 'sv-acts' }, split) : null);
    }));
    const many = all.length > SV_REC_BATCH;
    msg.textContent = many ? `一次最多 ${SV_REC_BATCH} 篇，請先存一部分。` : '';
    save.disabled = !all.length || !!bad || many;
    save.textContent = all.length ? `存好這 ${all.length} 篇` : '存起來';
  }
  update();
  return h('section', { class: 'sv-card' }, h('h2', {}, '1. 貼上稿子'),
    h('p', { class: 'sv-soft' }, `一次最多 ${SV_REC_BATCH} 篇，每篇中間放一行 ---。每篇建議 65–260 個字，大約 15–60 秒。`), area, list, msg, save);
}
let paste = null;

// ── 畫面 ──
const clip = (row) => h('p', { class: 'sv-text' }, row.script);
const drop = (row) => btn('刪除', async () => {
  if (!confirm('確定刪除這一篇？稿子和錄音都會刪掉。')) return;
  try {
    await api('sv_delete', { id: row.id });
    takes.delete(row.id);
    await svDrop(row.id);
    await load();
  } catch (e) {
    tell(e);
  }
}, 'ghost');
const redo = (row, text = '重錄') => btn(text, () => session([row]), 'ghost');
function editBox(row) {
  const area = h('textarea', { rows: '6', 'aria-label': '修改稿子', oninput: (e) => (editing.text = e.target.value) });
  area.value = editing.text;
  const msg = h('p', { class: 'sv-res bad', role: 'alert' });
  return h('div', { class: 'sv-row' }, area, msg, h('div', { class: 'sv-acts' },
    btn('存起來', async () => {
      try {
        await api('sv_rec_edit', { id: row.id, script: editing.text });
        editing = null;
        await load();
      } catch (e) {
        msg.textContent = '⚠️ ' + e.message;
      }
    }),
    btn('取消', () => ((editing = null), draw()), 'ghost')));
}
function draw() {
  if (recording || editing || !data) return;
  if (!data.paid && !data.rows.length)
    return root.replaceChildren(h('h1', {}, '🎙️ 看稿錄音'), h('section', { class: 'sv-card' }, h('p', {}, '看著稿子錄音，皮可幫你做成短影音。這是會員功能。'), h('a', { class: 'sv-btn', href: './member.html?tab=member' }, '打開會員中心')));
  const part = data.rows.filter((r) => takes.get(r.id)?.done === false);
  const rest = data.rows.filter((r) => !part.includes(r));
  const has = (r) => r.status === 'recorded' || takes.has(r.id);
  const todo = rest.filter((r) => !has(r)), done = rest.filter(has);
  const edit = (r) => btn('改稿', () => {
    editing = { id: r.id, text: r.script };
    const box = editBox(r);
    document.getElementById(`sv-${r.id}`)?.replaceWith(box);
    box.querySelector('textarea').focus();
  }, 'ghost');
  paste ??= pasteCard();
  const n = picked.size;
  root.replaceChildren(...[
    h('h1', {}, '🎙️ 看稿錄音'),
    note ? h('p', { class: 'sv-res bad', role: 'alert' }, note) : null,
    micNote ? h('section', { class: 'sv-card' }, h('h2', {}, `⚠️ ${micNote}`),
      h('p', { class: 'sv-soft' }, '請到手機的「設定」→「LINE」，打開「麥克風」，再回來按一次。還是不行的話，改用手機瀏覽器錄。'), btn('用手機瀏覽器打開', openOut, 'ghost')) : null,
    part.length ? h('section', { class: 'sv-card' }, h('h2', {}, '上次沒錄完的'),
      h('p', { class: 'sv-soft' }, '錄到一半中斷了，已經錄的部分還在這支手機裡。建議重錄。'),
      h('div', { class: 'sv-list' }, part.map((r) => {
        const t = takes.get(r.id);
        return h('div', { class: 'sv-row warn' }, clip(r), h('audio', { controls: true, preload: 'metadata', src: localUrl(t) }),
          h('div', { class: 'sv-acts' }, btn('重錄', () => session([r])),
            btn('就用這段', async () => {
              const real = await svDecode(new Blob(t.parts, { type: t.type }));
              if (!(real.sec >= 1)) return tell('這段讀不出來，請重錄。');
              await accept({ ...t, sec: real.sec });
              draw();
            }, 'ghost'),
            btn('丟掉', async () => (takes.delete(r.id), await svDrop(r.id), draw()), 'ghost')));
      }))) : null,
    data.paid ? paste : null,
    todo.length ? h('section', { class: 'sv-card', id: 'sv-todo' }, h('h2', {}, `2. 看稿錄音（${todo.length} 篇）`),
      h('p', { class: 'sv-soft' }, '字會自己往上捲，錄完自動跳下一篇。請找安靜的地方，錄的時候不要切到別的 app。'),
      btn(`開始錄 ${todo.length} 篇`, () => session(todo)),
      h('div', { class: 'sv-list' }, todo.map((r) => h('div', { class: 'sv-row', id: `sv-${r.id}` }, clip(r), h('small', {}, `約 ${svFit(r.script).sec} 秒`),
        h('div', { class: 'sv-acts' }, redo(r, '只錄這篇'), edit(r), drop(r)))))) : null,
    done.length ? h('section', { class: 'sv-card' }, h('h2', {}, `3. 選要做成短影音的（錄好 ${done.length} 篇）`),
      h('p', { class: 'sv-soft' }, `還可以選 ${data.slots} 支${data.waiting ? `，另外 ${data.waiting} 支等你確認` : ''}。沒選的留 30 天。`),
      h('div', { class: 'sv-list' }, done.map((r) => {
        const t = takes.get(r.id);
        const state = !t ? '' : failed.has(r.id) ? '還沒傳上去，錄音在這支手機裡' : '上傳中…';
        return h('div', { class: 'sv-row' + (failed.has(r.id) ? ' warn' : '') },
          h('label', { class: 'sv-row-top' }, h('input', { type: 'checkbox', checked: picked.has(r.id), disabled: !!t, 'aria-label': '做成短影音', onchange: (e) => (e.target.checked ? picked.add(r.id) : picked.delete(r.id), draw()) }), clip(r)),
          h('small', { class: r.error || failed.has(r.id) ? 'bad' : '' }, [`${Math.round(t?.sec ?? r.seconds)} 秒`, state, t ? '' : r.error].filter(Boolean).join('・')),
          h('audio', { controls: true, preload: 'none', src: t ? localUrl(t) : r.audioUrl }),
          h('div', { class: 'sv-acts' }, failed.has(r.id) ? btn('再傳一次', () => (failed.delete(r.id), send(r.id), draw())) : null, redo(r), drop(r)));
      })),
      btn(n > data.slots ? `最多選 ${data.slots} 支` : n ? `製作選的 ${n} 支` : '先勾選要做的', make, '', { disabled: !n || n > data.slots || busy }),
      h('p', { class: 'sv-soft' }, '下一步確認字幕、選風格，確認後才會用掉支數。')) : null,
    h('a', { class: 'sv-link', href: MEMBER }, '看我的短影音 →'),
  ].filter(Boolean));
}
async function make() {
  busy = true;
  note = '';
  draw();
  try {
    const { ids } = await api('sv_rec_pick', { ids: [...picked] });
    location.href = ids.length === 1 ? `${MEMBER}&job=${ids[0]}` : MEMBER;
  } catch (e) {
    busy = false;
    await load().catch(() => {});
    tell(e);
  }
}

function loadSdk() {
  if (window.liff) return Promise.resolve();
  return new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src: 'https://static.line-scdn.net/liff/edge/2/sdk.js', onload: ok, onerror: () => no(Error('載入失敗，請關閉後再開一次。')) })));
}
(async () => {
  try {
    await loadSdk();
    await window.liff.init({ liffId: LIFF_ID });
    if (!window.liff.isLoggedIn()) return window.liff.login({ redirectUri: location.href });
    await load();
    sendAll();
    window.addEventListener('online', sendAll);
  } catch (e) {
    root.replaceChildren(h('h1', {}, '🎙️ 看稿錄音'), h('section', { class: 'sv-card' }, h('p', { role: 'alert' }, '⚠️ ' + (e?.message ?? '載入失敗')), btn('重新載入', () => location.reload())));
  }
})();

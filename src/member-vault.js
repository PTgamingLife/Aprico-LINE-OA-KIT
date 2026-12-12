// 🔐 常用個人資料 (the OA menu's fourth card): a vault encrypted on this phone (vault-crypto.js).
// Setup → password + recovery code; unlock → list (search, categories) → add / view / edit.
// The key is kept in memory only and forgotten on 上鎖, on leaving the page, and after 5 idle minutes.
import './member-vault.css';
import { newRecoveryCode, normCode, vaultSetup, vaultUnlock } from './vault-crypto.js';

export const VAULT_CATS = [
  ['login', '🔑', '帳號密碼'],
  ['card', '💳', '卡片'],
  ['id', '🪪', '證件'],
  ['health', '🩺', '醫療'],
  ['money', '🏦', '財務'],
  ['other', '📎', '其他'],
];
const IDLE_MS = 5 * 60 * 1000;
const SHOW_MS = 30 * 1000;
const catOf = (k) => VAULT_CATS.find((c) => c[0] === k) ?? VAULT_CATS[5];

export function vaultView(ctx) {
  const { h, panel, api } = ctx;
  let keys; // undefined: not loaded; null: not set up
  let sess = null; // unlocked session
  let items = []; // [{ id, updated_at, data }]
  let mode = 'list'; // list | edit | view | repass
  let cur = null; // item being viewed / edited
  let cat = 'all';
  let find = '';
  let setup = null; // { pw, code, step }
  let byCode = false;
  let idle = 0;
  let loadErr = '';
  const rerender = () => ctx.render();

  function lock(note) {
    sess?.lock();
    sess = null;
    items = [];
    cur = null;
    mode = 'list';
    clearTimeout(idle);
    if (note !== false) rerender();
  }
  const touch = () => {
    clearTimeout(idle);
    if (sess) idle = setTimeout(() => lock(), IDLE_MS);
  };
  addEventListener('pagehide', () => lock(false));
  ['pointerdown', 'keydown'].forEach((t) => addEventListener(t, touch, { passive: true }));

  async function load() {
    keys = (await api('vault_keys_get')).keys;
    rerender();
  }
  async function openAll() {
    const rows = (await api('vault_list')).items;
    items = [];
    for (const r of rows) {
      try {
        items.push({ id: r.id, updated_at: r.updated_at, data: await sess.decryptItem(r) });
      } catch {
        items.push({ id: r.id, updated_at: r.updated_at, data: { cat: 'other', name: '（無法解開的資料）', body: '' } });
      }
    }
  }

  const status = () => h('p', { class: 'muted', role: 'status' });
  const fail = (el, e) => ((el.className = 'error'), (el.textContent = e?.message || '發生錯誤，請再試一次'));
  const pwInput = (id, label) => {
    const i = h('input', { id, type: 'password', autocomplete: 'new-password', minlength: '8', maxlength: '64', class: 'vt-input' });
    return { i, row: h('label', { class: 'sec-field', for: id }, label, i) };
  };

  // ── 首次設定 ─────────────────────────────────────────
  function setupView() {
    if (!setup) setup = { step: 'pw', pw: '', code: '' };
    const intro = h('p', { class: 'muted' }, '卡號、證件、帳號密碼…在這支手機上加密後才存上去，Aprico、LINE、AI 都看不到內容。');
    if (setup.step === 'pw') {
      const a = pwInput('vt-pw1', '保險箱密碼（至少 8 碼）');
      const b = pwInput('vt-pw2', '再輸入一次');
      const msg = status();
      const go = h('button', { class: 'btn3d', type: 'button' }, '下一步');
      go.addEventListener('click', () => {
        if (a.i.value.length < 8) return fail(msg, { message: '密碼至少 8 碼' });
        if (/^\d{6}$/.test(a.i.value)) return fail(msg, { message: '請不要用 6 位數字（容易跟 PIN 搞混）' });
        if (a.i.value !== b.i.value) return fail(msg, { message: '兩次密碼不一樣' });
        setup = { step: 'code', pw: a.i.value, code: newRecoveryCode() };
        rerender();
      });
      return [panel(h('h2', {}, '🔐 設定常用個人資料'), intro, a.row, b.row, go, msg)];
    }
    if (setup.step === 'code') {
      const ok = h('input', { id: 'vt-wrote', type: 'checkbox', class: 'sec-switch' });
      const go = h('button', { class: 'btn3d', type: 'button', disabled: '' }, '我抄好了');
      ok.addEventListener('change', () => (go.disabled = !ok.checked));
      go.addEventListener('click', () => ((setup.step = 'check'), (setup.ask = Math.floor(Math.random() * 8)), rerender()));
      return [
        panel(
          h('h2', {}, '📝 救援碼'),
          h('p', {}, '忘記密碼時，用這組救援碼打開。請抄在紙上收好，不要截圖傳給別人。'),
          h('p', { class: 'vt-code', 'aria-label': '救援碼' }, ...setup.code.split('-').map((g, i) => h('span', {}, g + (i < 7 ? '-' : '')))),
          h('p', { class: 'error' }, '密碼和救援碼都忘記的話，資料就救不回來，Aprico 也沒辦法幫你重設。'),
          h('label', { class: 'sec-toggle', for: 'vt-wrote' }, ok, h('span', {}, '我已經抄下救援碼')),
          go,
        ),
      ];
    }
    const n = setup.ask;
    const want = setup.code.split('-')[n];
    const inp = h('input', { id: 'vt-check', class: 'vt-input', maxlength: '4', autocomplete: 'off', autocapitalize: 'characters' });
    const msg = status();
    const go = h('button', { class: 'btn3d', type: 'button' }, '完成設定');
    const back = h('button', { class: 'btn3d ghost', type: 'button' }, '再看一次救援碼');
    back.addEventListener('click', () => ((setup.step = 'code'), rerender()));
    go.addEventListener('click', async () => {
      if (normCode(inp.value) !== want) return fail(msg, { message: '不對喔，請對照你抄的救援碼' });
      go.disabled = true;
      msg.className = 'muted';
      msg.textContent = '加密中…（約 1–3 秒）';
      try {
        const r = await vaultSetup(setup.pw, setup.code);
        await api('vault_keys_set', { keys: r.keys });
        keys = r.keys;
        sess = r.session;
        setup = null;
        items = [];
        touch();
        rerender();
      } catch (e) {
        fail(msg, e);
        go.disabled = false;
      }
    });
    return [panel(h('h2', {}, '✅ 確認救援碼'), h('label', { class: 'sec-field', for: 'vt-check' }, `請輸入救援碼的第 ${n + 1} 組（4 個字）`, inp), go, back, msg)];
  }

  // ── 解鎖 ────────────────────────────────────────────
  function unlockView() {
    const id = byCode ? 'vt-code-in' : 'vt-pw';
    const inp = h('input', { id, class: 'vt-input', type: byCode ? 'text' : 'password', autocomplete: byCode ? 'off' : 'current-password', maxlength: byCode ? '48' : '64' });
    const msg = status();
    const go = h('button', { class: 'btn3d', type: 'button' }, '🔓 打開');
    const swap = h('button', { class: 'linkish', type: 'button' }, byCode ? '用密碼打開' : '忘記密碼？用救援碼');
    swap.addEventListener('click', () => ((byCode = !byCode), rerender()));
    const run = async () => {
      if (!inp.value) return;
      go.disabled = true;
      msg.className = 'muted';
      msg.textContent = '解鎖中…';
      try {
        sess = await vaultUnlock(keys, inp.value, byCode ? 'code' : 'password');
        await openAll();
        mode = byCode ? 'repass' : 'list';
        byCode = false;
        touch();
        rerender();
      } catch (e) {
        if (/不對/.test(e?.message)) api('vault_fail').catch(() => {});
        fail(msg, e);
        go.disabled = false;
      }
    };
    go.addEventListener('click', run);
    inp.addEventListener('keydown', (e) => e.key === 'Enter' && run());
    return [
      panel(
        h('h2', {}, '🔐 常用個人資料'),
        h('label', { class: 'sec-field', for: id }, byCode ? '救援碼' : '保險箱密碼', inp),
        go,
        swap,
        msg,
        h('p', { class: 'muted' }, '內容在這支手機上解開；5 分鐘沒動作會自動上鎖。'),
      ),
    ];
  }

  // ── 改密碼（救援碼打開後一定要設新的）────────────────────
  function repassView() {
    const a = pwInput('vt-np1', '新的保險箱密碼（至少 8 碼）');
    const b = pwInput('vt-np2', '再輸入一次');
    const msg = status();
    const go = h('button', { class: 'btn3d', type: 'button' }, '儲存新密碼');
    const later = h('button', { class: 'btn3d ghost', type: 'button' }, '先不要');
    later.addEventListener('click', () => ((mode = 'list'), rerender()));
    go.addEventListener('click', async () => {
      if (a.i.value.length < 8) return fail(msg, { message: '密碼至少 8 碼' });
      if (a.i.value !== b.i.value) return fail(msg, { message: '兩次密碼不一樣' });
      go.disabled = true;
      try {
        const w = await sess.rewrap(a.i.value, keys.iterations);
        await api('vault_keys_set', { repass: true, keys: w });
        keys = { ...keys, ...w };
        mode = 'list';
        rerender();
      } catch (e) {
        fail(msg, e);
        go.disabled = false;
      }
    });
    return [panel(h('h2', {}, '🔑 設定新密碼'), h('p', { class: 'muted' }, '救援碼不會變，請繼續收好。'), a.row, b.row, go, later, msg)];
  }

  // ── 清單 ────────────────────────────────────────────
  function listView() {
    const q = h('input', { id: 'vt-find', class: 'vt-input', type: 'search', placeholder: '搜尋名稱、內容', value: find, autocomplete: 'off' });
    q.addEventListener('input', () => {
      find = q.value;
      const pos = q.selectionStart;
      rerender();
      const again = document.getElementById('vt-find');
      again?.focus();
      again?.setSelectionRange(pos, pos);
    });
    const chips = h('div', { class: 'sec-layouts vt-cats', role: 'group', 'aria-label': '類別' },
      [['all', '', '全部'], ...VAULT_CATS].map(([k, icon, name]) =>
        h('button', { type: 'button', class: k === cat ? 'on' : '', 'aria-pressed': String(k === cat), onclick: () => ((cat = k), rerender()) }, `${icon} ${name}`.trim())));
    const words = find.trim().toLowerCase();
    const shown = items.filter((it) => (cat === 'all' || it.data.cat === cat) && (!words || [it.data.name, it.data.body, it.data.note, it.data.user].join(' ').toLowerCase().includes(words)));
    const rows = shown.length
      ? h('ul', { class: 'vt-list' }, shown.map((it) => h('li', {},
          h('button', { type: 'button', class: 'vt-item', onclick: () => ((cur = it), (mode = 'view'), rerender(), scrollTo(0, 0)) },
            h('span', { class: 'vt-icon', 'aria-hidden': 'true' }, catOf(it.data.cat)[1]),
            h('span', { class: 'vt-name' }, it.data.name),
            h('small', {}, String(it.updated_at).slice(0, 10))))))
      : h('p', { class: 'muted' }, items.length ? '沒有符合的資料。' : '還沒有資料，按「＋ 新增」開始。');
    const add = h('button', { class: 'btn3d', type: 'button' }, '＋ 新增');
    add.addEventListener('click', () => ((cur = null), (mode = 'edit'), rerender(), scrollTo(0, 0)));
    const lk = h('button', { class: 'btn3d ghost', type: 'button' }, '🔒 上鎖');
    lk.addEventListener('click', () => lock());
    const rp = h('button', { class: 'linkish', type: 'button' }, '更改保險箱密碼');
    rp.addEventListener('click', () => ((mode = 'repass'), rerender()));
    return [panel(h('h2', {}, `🔐 常用個人資料（${items.length}）`), q, chips, rows, h('div', { class: 'vt-actions' }, add, lk), rp)];
  }

  // ── 查看 ────────────────────────────────────────────
  function copyBtn(text, label) {
    const b = h('button', { class: 'btn3d ghost vt-copy', type: 'button' }, `複製${label}`);
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        b.textContent = '✅ 已複製';
      } catch {
        b.textContent = '請長按文字複製';
      }
      setTimeout(() => (b.textContent = `複製${label}`), 2000);
    });
    return b;
  }
  function secretField(label, value) {
    const box = h('p', { class: 'vt-secret' }, '••••••••');
    const show = h('button', { class: 'linkish', type: 'button' }, '顯示');
    let t = 0;
    show.addEventListener('click', () => {
      const open = box.dataset.open === '1';
      box.dataset.open = open ? '' : '1';
      box.textContent = open ? '••••••••' : value;
      show.textContent = open ? '顯示' : '遮住';
      clearTimeout(t);
      if (!open) t = setTimeout(() => ((box.dataset.open = ''), (box.textContent = '••••••••'), (show.textContent = '顯示')), SHOW_MS);
    });
    return h('div', { class: 'vt-field' }, h('b', {}, label), box, h('div', { class: 'vt-row' }, show, copyBtn(value, label)));
  }
  function viewView() {
    const d = cur.data;
    const [, icon, name] = catOf(d.cat);
    const back = h('button', { class: 'sec-back', type: 'button' }, '← 清單');
    back.addEventListener('click', () => ((mode = 'list'), rerender()));
    const edit = h('button', { class: 'btn3d', type: 'button' }, '✏️ 編輯');
    edit.addEventListener('click', () => ((mode = 'edit'), rerender()));
    const del = h('button', { class: 'btn3d ghost', type: 'button' }, '🗑️ 刪除');
    const msg = status();
    del.addEventListener('click', async () => {
      if (!confirm(`刪除「${d.name}」？刪除後無法復原。`)) return;
      if (!confirm('再確認一次：真的要刪除嗎？')) return;
      try {
        await api('vault_delete', { id: cur.id });
        items = items.filter((it) => it !== cur);
        mode = 'list';
        rerender();
      } catch (e) {
        fail(msg, e);
      }
    });
    return [
      back,
      panel(
        h('h2', {}, `${icon} ${d.name}`),
        h('p', { class: 'muted' }, `${name}・更新於 ${String(cur.updated_at).slice(0, 10)}`),
        d.user ? h('div', { class: 'vt-field' }, h('b', {}, '帳號'), h('p', {}, d.user), copyBtn(d.user, '帳號')) : null,
        d.pass ? secretField('密碼', d.pass) : null,
        d.body ? secretField('內容', d.body) : null,
        d.note ? h('div', { class: 'vt-field' }, h('b', {}, '備註'), h('p', { class: 'vt-note' }, d.note)) : null,
        h('div', { class: 'vt-actions' }, edit, del),
        msg,
      ),
    ];
  }

  // ── 新增 / 編輯 ─────────────────────────────────────
  function editView() {
    const d = cur?.data ?? { cat: cat === 'all' ? 'card' : cat, name: '', body: '', note: '', user: '', pass: '' };
    const sel = h('select', { id: 'vt-cat' }, VAULT_CATS.map(([k, icon, name]) => h('option', k === d.cat ? { value: k, selected: '' } : { value: k }, `${icon} ${name}`)));
    const name = h('input', { id: 'vt-name', class: 'vt-input', maxlength: '40', value: d.name ?? '', placeholder: '例如：中信信用卡', autocomplete: 'off' });
    const user = h('input', { id: 'vt-user', class: 'vt-input', maxlength: '120', value: d.user ?? '', autocomplete: 'off' });
    const pass = h('input', { id: 'vt-pass', class: 'vt-input', maxlength: '200', value: d.pass ?? '', autocomplete: 'off' });
    const body = h('textarea', { id: 'vt-body', rows: '4', maxlength: '2000', placeholder: '例如：卡號 4311-…、有效期限、安全碼' });
    body.value = d.body ?? '';
    const note = h('textarea', { id: 'vt-note', rows: '2', maxlength: '500' });
    note.value = d.note ?? '';
    const loginBox = h('div', {}, h('label', { class: 'sec-field', for: 'vt-user' }, '帳號', user), h('label', { class: 'sec-field', for: 'vt-pass' }, '密碼', pass));
    const sync = () => (loginBox.hidden = sel.value !== 'login');
    sel.addEventListener('change', sync);
    sync();
    const msg = status();
    const save = h('button', { class: 'btn3d', type: 'button' }, '💾 儲存');
    const cancel = h('button', { class: 'btn3d ghost', type: 'button' }, '取消');
    cancel.addEventListener('click', () => ((mode = cur ? 'view' : 'list'), rerender()));
    save.addEventListener('click', async () => {
      const data = { cat: sel.value, name: name.value.trim(), body: body.value.trim(), note: note.value.trim(), ...(sel.value === 'login' ? { user: user.value.trim(), pass: pass.value } : {}) };
      if (!data.name) return fail(msg, { message: '請填名稱' });
      save.disabled = true;
      try {
        const box = await sess.encryptItem(data);
        const r = await api('vault_put', { ...box, id: cur?.id ?? null });
        const it = { id: r.id, updated_at: r.updated_at, data };
        items = [it, ...items.filter((x) => x.id !== r.id)];
        cur = it;
        mode = 'view';
        rerender();
      } catch (e) {
        fail(msg, e);
        save.disabled = false;
      }
    });
    return [
      panel(
        h('h2', {}, cur ? '✏️ 編輯' : '＋ 新增'),
        h('label', { class: 'sec-field', for: 'vt-cat' }, '類別', sel),
        h('label', { class: 'sec-field', for: 'vt-name' }, '名稱（必填）', name),
        loginBox,
        h('label', { class: 'sec-field', for: 'vt-body' }, '內容', body),
        h('label', { class: 'sec-field', for: 'vt-note' }, '備註', note),
        h('p', { class: 'muted' }, '按儲存後，在這支手機上加密才送出。'),
        h('div', { class: 'vt-actions' }, save, cancel),
        msg,
      ),
    ];
  }

  function view() {
    if (keys === undefined) {
      if (loadErr) return [panel(h('p', { class: 'error' }, loadErr))];
      load().catch((e) => ((loadErr = e?.message || '載入失敗'), rerender()));
      return [panel(h('p', { class: 'muted' }, '載入中…'))];
    }
    if (keys === null) return setupView();
    if (!sess) return unlockView();
    if (mode === 'repass') return repassView();
    if (mode === 'edit') return editView();
    if (mode === 'view' && cur) return viewView();
    return listView();
  }
  return { view: () => view().filter(Boolean), lock: () => lock(false) };
}

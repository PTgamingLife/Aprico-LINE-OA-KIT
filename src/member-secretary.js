// 我的秘書 tab of member.html: the Aprico OA secretary as a fixed secretary-edition board —
// three puzzle pieces (行事曆, 待辦備忘, 專注訓練) that cannot be added or removed. Each piece's
// 設定 has the same fields as the same piece in the friend's own OA. Tapping a piece offers
// 打開 (its page) or 設定; the OA menu opens the pages directly (?view=).
import { memoryView } from './member-memory.js';
import { inboxView } from './member-inbox.js';
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const pad2 = (n) => String(n).padStart(2, '0');
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const tw = (iso) => new Date(Date.parse(iso) + 8 * 3600 * 1000).toISOString();
// The piece's bottom edge, drawn in its own color (a background, not a mask: iOS LINE sometimes painted masked pieces only half).
const svg = (w, d, color) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='12' viewBox='0 0 ${w} 12'%3E%3Cpath fill='${color.replace('#', '%23')}' d='${d}'/%3E%3C/svg%3E")`;
export const SEC_VIEWS = ['board', 'calendar', 'notes', 'focus', 'memory', 'inbox'];
const PIECES = [
  { view: 'calendar', name: '行事曆', color: '#7c8cf0', edge: [40, 'M0 0H40V5Q30 12 20 5T0 5Z'] },
  { view: 'notes', name: '待辦備忘', color: '#f0b060', edge: [20, 'M0 0H20V2L10 12L0 2Z'] },
  { view: 'focus', name: '專注訓練', color: '#5fbfa8', edge: [20, 'M0 0H20V12H15A5 5 0 0 0 5 12H0Z'] },
];
const TIMES = Array.from({ length: 48 }, (_, i) => `${pad2(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);
const LAYOUTS = [['wall', '筆記牆'], ['list', '列表'], ['timeline', '時間軸']];
const KIND = { todo: '待辦', memo: '備忘', remind: '提醒' };

export function secretaryTab(ctx, start) {
  const { h, panel, api } = ctx;
  let view = SEC_VIEWS.includes(start) ? start : 'board';
  let calMonth = today().slice(0, 7);
  let calDay = today();
  let layout = null; // 待辦備忘 版型: the friend's setting until they pick another tab
  let notes = null; // { stash, notes } once loaded
  let busy = '';
  const go = (v) => () => ((view = v), ctx.render(), scrollTo(0, 0));
  const back = () => h('button', { class: 'sec-back', type: 'button', onclick: go('board') }, '← 我的秘書');

  const onOff = (t) => (t?.on ? t.time : '關');
  function summary(view, me) {
    const s = me.settings;
    if (view === 'calendar') return me.remind ? `${s.organize} 整理・早 ${onOff(s.cal.morning)}・晚 ${onOff(s.cal.night)}` : `${s.organize} 整理・提醒已關閉`;
    if (view === 'notes') return me.remind ? `${s.organize} 整理・早上 ${onOff(s.todo.morning)}・長按收進庫存` : `${s.organize} 整理・長按收進庫存`;
    return '準備中';
  }

  // Save part of the settings (the server keeps the rest).
  async function saveSettings(part) {
    const me = ctx.me();
    const r = await api('sec_settings', { settings: part });
    me.settings = r.settings;
    if ('remind' in part) me.remind = part.remind;
    return r;
  }
  function pickLayout(k) {
    layout = k;
    ctx.render();
    saveSettings({ todo: { layout: k } }).catch(() => {});
  }

  // A piece's 設定, like the pieces of the friend's own OA: a sheet with times and switches.
  function sheet(title, tip, fields, onSave) {
    const note = h('p', { class: 'error', role: 'status' });
    const save = h('button', { class: 'btn3d', type: 'button' }, '儲存');
    const cancel = h('button', { class: 'btn3d ghost', type: 'button' }, '取消');
    const dlg = h('dialog', { class: 'sec-sheet', 'aria-label': title },
      h('h2', {}, title), tip ? h('p', { class: 'muted' }, tip) : null, ...fields, note, h('div', { class: 'sec-acts' }, cancel, save));
    const close = () => (dlg.close(), dlg.remove());
    cancel.addEventListener('click', close);
    dlg.addEventListener('cancel', () => dlg.remove());
    save.addEventListener('click', async () => {
      save.disabled = true;
      note.textContent = '';
      try {
        await onSave();
        close();
        ctx.render();
      } catch (e) {
        note.textContent = e.message;
        save.disabled = false;
      }
    });
    document.body.append(dlg);
    dlg.showModal();
  }
  const pick = (id, value) => h('select', { id }, TIMES.map((t) => h('option', t === value ? { value: t, selected: '' } : { value: t }, t)));
  const field = (id, label, input) => h('label', { class: 'sec-field', for: id }, label, input);
  function timedRow(id, label, t) {
    const box = h('input', { id, type: 'checkbox', class: 'sec-switch', ...(t.on ? { checked: '' } : {}) });
    const time = pick(`${id}-time`, t.time);
    time.setAttribute('aria-label', `${label}的時間`);
    return { row: h('div', { class: 'sec-two' }, box, h('label', { for: id }, label), time), get: () => ({ on: box.checked, time: time.value }) };
  }
  function settingsOf(view) {
    const me = ctx.me();
    const s = me.settings;
    const organize = pick('sec-organize', s.organize);
    // Reminders are off for this friend: members can turn them on right here.
    const remindBox = !me.remind && me.paid ? h('input', { id: 'sec-sheet-remind', type: 'checkbox', class: 'sec-switch' }) : null;
    const pushNote = me.remind
      ? null
      : remindBox
        ? [h('label', { class: 'sec-toggle', for: 'sec-sheet-remind' }, remindBox, h('span', {}, '讓 Aprico 秘書傳提醒給我')), h('p', { class: 'muted' }, '提醒目前關閉，打開才會照上面的時間傳到聊天室。')]
        : h('p', { class: 'muted' }, '提醒推播只有會員才會收到；整理每個人都有。');
    const remindPart = () => (remindBox?.checked ? { remind: true } : {});
    if (view === 'calendar') {
      const m = timedRow('sec-cal-morning', '早上提醒今天的行程', s.cal.morning);
      const n = timedRow('sec-cal-night', '晚上提醒明天的行程', s.cal.night);
      return sheet('行事曆設定', '在聊天室說「行事曆」，秘書會傳接下來 7 天的行程，並附上打開行事曆頁面的按鈕。要馬上整理請說「整理」。',
        [field('sec-organize', '每天幾點整理', organize), m.row, n.row, pushNote],
        () => saveSettings({ organize: organize.value, cal: { morning: m.get(), night: n.get() }, ...remindPart() }));
    }
    const m = timedRow('sec-todo-morning', '早上把待辦傳給我', s.todo.morning);
    const lay = h('select', { id: 'sec-layout' }, LAYOUTS.map(([k, name]) => h('option', k === s.todo.layout ? { value: k, selected: '' } : { value: k }, name)));
    return sheet('待辦備忘設定', '要做的事和想記下的事放在同一頁。在頁面上長按一則就收進庫存。說「待辦」，秘書會傳還沒收進庫存的待辦和備忘。',
      [field('sec-organize', '每天幾點整理', organize), field('sec-layout', '版型', lay), m.row, pushNote],
      async () => {
        await saveSettings({ organize: organize.value, todo: { morning: m.get(), layout: lay.value }, ...remindPart() });
        layout = lay.value;
      });
  }
  // Tap a piece: 打開 its page or 設定 (the three pieces cannot be removed).
  function pieceMenu(p) {
    if (p.view === 'focus') return go('focus')();
    const open = h('button', { class: 'btn3d', type: 'button' }, `打開${p.name}`);
    const set = h('button', { class: 'btn3d ghost', type: 'button' }, '設定');
    const dlg = h('dialog', { class: 'sec-sheet', 'aria-label': p.name }, h('h2', {}, p.name), h('div', { class: 'sec-acts' }, set, open));
    const close = () => (dlg.close(), dlg.remove());
    dlg.addEventListener('cancel', () => dlg.remove());
    dlg.addEventListener('click', (e) => e.target === dlg && close()); // tap outside
    open.addEventListener('click', () => (close(), go(p.view)()));
    set.addEventListener('click', () => (close(), settingsOf(p.view)));
    document.body.append(dlg);
    dlg.showModal();
  }

  function board() {
    const me = ctx.me();
    const pieces = PIECES.map((p) =>
      h('div', { class: 'b-slot' },
        h('button', { class: 'b-piece', type: 'button', style: `background-color:${p.color};--edge:${svg(...p.edge, p.color)};--tile:${p.edge[0]}px`, onclick: () => pieceMenu(p) },
          h('b', {}, p.name), h('small', {}, summary(p.view, me)), h('span', { class: 'b-dots', 'aria-hidden': 'true' }, '›'))),
    );
    const remind = h('input', { id: 'sec-remind', type: 'checkbox', class: 'sec-switch', ...(me.remind ? { checked: '' } : {}) });
    const here = h('input', { id: 'sec-here', type: 'checkbox', class: 'sec-switch', ...(me.settings.here ? { checked: '' } : {}) });
    // Using the secretary here means its reminders come from here too.
    here.addEventListener('change', () => here.checked && (remind.checked = true));
    const note = h('p', { class: 'muted', role: 'status' });
    const save = h('button', { class: 'btn3d', type: 'button' }, '儲存');
    save.addEventListener('click', async () => {
      save.disabled = true;
      note.className = 'muted';
      try {
        await saveSettings({ remind: remind.checked, ...(me.connected ? { here: here.checked } : {}) });
        note.textContent = '✅ 已儲存。';
        ctx.render();
      } catch (e) {
        note.className = 'error';
        note.textContent = e.message;
      }
      save.disabled = false;
    });
    const left = me.tour
      ? '先完成五步教學（不算次數），之後有 10 則免費訊息。'
      : me.kind === 'free' ? `免費訊息還剩 ${me.left} 則。` : me.kind === 'trial' ? `試用中・今天還有 ${me.left} 則。` : `會員・今天還有 ${me.left} 則。`;
    return [
      ctx.hero(),
      panel(
        h('h2', {}, '我的秘書'),
        h('p', { class: 'muted' }, '把行程、待辦、想記的事傳到聊天室，秘書會在整理時間幫你放進對應的拼圖；想馬上整理就說「整理」。行事曆、課表的截圖也可以直接傳。句尾加「？」可以直接問秘書。'),
        h('p', { class: 'muted' }, left),
        h('div', { class: 'b-plane' }, pieces),
        h('p', { class: 'b-count' }, '🔒 固定的三個功能，不能新增或移除・點拼圖可以打開或設定'),
        h('button', { class: 'mem-link', type: 'button', onclick: () => (inbox.reset(), go('inbox')()) },
          h('b', {}, '📥 收到的訊息', me.inbox ? h('i', { class: 'ib-badge' }, String(me.inbox)) : null), h('small', {}, '跟串接的朋友互傳行程、待辦')),
        h('button', { class: 'mem-link', type: 'button', onclick: () => (memory.reset(), go('memory')()) }, h('b', {}, '💫 皮可記得的事'), h('small', {}, '聊天時記下的重點・知識星圖')),
      ),
      panel(
        h('h2', {}, '提醒'),
        h('label', { class: 'sec-toggle', for: 'sec-remind' }, remind, h('span', {}, '讓 Aprico 秘書傳提醒給我')),
        h('p', { class: 'muted' },
          me.connected
            ? '你的秘書已經搬到你自己的官方帳號，Aprico 的提醒預設關閉。打開後，兩邊都可能傳提醒。'
            : me.paid ? '會員：提醒會照每塊拼圖的設定準時傳到聊天室。' : '提醒推播只有會員才會收到；整理每個人都有。'),
        me.connected && h('label', { class: 'sec-toggle', for: 'sec-here' }, here, h('span', {}, '在 Aprico 使用秘書')),
        me.connected &&
          h('p', { class: 'muted' }, '打開後，在 Aprico 這裡傳訊息、傳圖、說「整理」都會直接由秘書處理，不再提醒你去自己的官方帳號。會用到 Aprico 的每日則數，資料和你自己官方帳號的分開存。'),
        save,
        note,
      ),
    ];
  }

  function calendar() {
    const me = ctx.me();
    const [y, m] = calMonth.split('-').map(Number);
    const byDay = new Map();
    for (const e of me.events) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
    const move = (by) => () => {
      const d = new Date(Date.UTC(y, m - 1 + by, 1));
      calMonth = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
      calDay = calMonth === today().slice(0, 7) ? today() : `${calMonth}-01`;
      ctx.render();
    };
    const nav = (label, by, name) => h('button', { class: 'cal-nav', type: 'button', 'aria-label': name, onclick: move(by) }, label);
    const grid = h('div', { class: 'cal-grid' }, WEEK.map((w) => h('span', { class: 'wd' }, w)));
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let i = 0; i < first; i++) grid.append(h('span', {}));
    for (let d = 1; d <= days; d++) {
      const day = `${calMonth}-${pad2(d)}`;
      const n = byDay.get(day)?.length ?? 0;
      grid.append(
        h('button', { class: 'day' + (day === calDay ? ' on' : '') + (day === today() ? ' today' : ''), type: 'button', 'aria-pressed': String(day === calDay), 'aria-label': `${d} 日${n ? `，${n} 個行程` : ''}`, onclick: () => ((calDay = day), ctx.render()) },
          String(d), h('i', { class: n ? 'dot' : '' })),
      );
    }
    const list = byDay.get(calDay) ?? [];
    const title = `${Number(calDay.slice(5, 7))} 月 ${Number(calDay.slice(8))} 日（${WEEK[new Date(calDay + 'T00:00:00Z').getUTCDay()]}）`;
    return [
      back(),
      panel(
        h('div', { class: 'cal-head' }, nav('‹', -1, '上個月'), h('b', {}, `${y} 年 ${m} 月`), nav('›', 1, '下個月')),
        grid,
        h('h2', {}, title),
        list.length
          ? list.map((e) => h('div', { class: 'cal-event' }, h('time', {}, e.time || '整天'), h('b', {}, e.title), me.paid && e.id ? h('button', { class: 'cal-add', type: 'button', 'aria-label': `把「${e.title}」加入手機行事曆`, onclick: () => addOne(e) }, '加入') : null))
          : h('p', { class: 'muted' }, me.events.length ? '這天沒有行程。' : `還沒有行程。把行程傳到聊天室，${me.settings.organize} 整理後會出現在這裡。`),
      ),
      syncPanel(me),
    ];
  }

  // 同步到手機行事曆 (members): subscribe once (one-way, like the friend's own OA), or add one event.
  const openOut = (url) => (window.liff?.openWindow ? window.liff.openWindow({ url, external: true }) : window.open(url, '_blank', 'noopener'));
  let links = null; // { feed, apple, google } once asked for
  async function getLinks(reset = false) {
    if (!links || reset) links = await api(reset ? 'sec_ics_reset' : 'sec_ics_link');
    return links;
  }
  function syncPanel(me) {
    const head = h('h2', {}, '📲 同步到手機行事曆');
    if (!me.paid) return panel(head, h('p', { class: 'muted' }, '會員可以把行事曆同步到 iPhone 或 Google 日曆。'));
    const out = h('div', { class: 'sec-sync' });
    const note = h('p', { class: 'error', role: 'status' });
    const show = async (reset) => {
      note.textContent = '';
      out.replaceChildren(h('p', { class: 'muted' }, '準備連結…'));
      try {
        const r = await getLinks(reset);
        const btn = (label, cls, fn) => h('button', { class: `btn3d ${cls}`, type: 'button', onclick: fn }, label);
        out.replaceChildren(
          btn('加到 iPhone 行事曆', '', () => openOut(r.apple)),
          btn('加到 Google 日曆', '', () => openOut(r.google)),
          btn('重新產生連結（舊連結失效）', 'ghost', () => confirm('重新產生後，已經訂閱的行事曆會停止更新，要重新加入一次。確定嗎？') && show(true)),
        );
      } catch (e) {
        out.replaceChildren(start);
        note.textContent = e.message;
      }
    };
    const start = h('button', { class: 'btn3d', type: 'button', onclick: () => show(false) }, '取得訂閱連結');
    out.append(start);
    return panel(
      head,
      h('p', { class: 'muted' }, '訂閱一次，秘書記下的行程就會自動出現在你的行事曆（單向同步：在手機上改不會回到這裡）。iPhone 大約 15 分鐘到 1 小時更新一次，Google 日曆可能要幾個小時。這個連結等於鑰匙，請不要分享給別人。'),
      out,
      note,
    );
  }
  /** Google Calendar's "add event" page for one event (Taipei time; all-day when no time). */
  function googleOne(e) {
    const d = e.day.replace(/-/g, '');
    let dates;
    if (/^\d{2}:\d{2}$/.test(e.time)) {
      const start = new Date(`${e.day}T${e.time}:00+08:00`);
      const z = (t) => t.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
      dates = `${z(start)}/${z(new Date(start.getTime() + 3600000))}`;
    } else dates = `${d}/${new Date(Date.parse(e.day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10).replace(/-/g, '')}`;
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${dates}&ctz=Asia%2FTaipei`;
  }
  function addOne(e) {
    const note = h('p', { class: 'error', role: 'status' });
    const apple = h('button', { class: 'btn3d', type: 'button' }, 'iPhone 行事曆');
    const google = h('button', { class: 'btn3d', type: 'button' }, 'Google 日曆');
    const cancel = h('button', { class: 'btn3d ghost', type: 'button' }, '取消');
    const dlg = h('dialog', { class: 'sec-sheet', 'aria-label': '加入行事曆' },
      h('h2', {}, '加入行事曆'), h('p', { class: 'muted' }, `${e.day.slice(5).replace('-', '/')} ${e.time || '整天'} ${e.title}`), h('div', { class: 'sec-acts' }, apple, google), cancel, note);
    const close = () => (dlg.close(), dlg.remove());
    dlg.addEventListener('cancel', () => dlg.remove());
    cancel.addEventListener('click', close);
    google.addEventListener('click', () => (openOut(googleOne(e)), close()));
    apple.addEventListener('click', async () => {
      apple.disabled = true;
      try {
        const r = await getLinks();
        openOut(`${r.feed}&event=${e.id}`);
        close();
      } catch (err) {
        note.textContent = err.message;
        apple.disabled = false;
      }
    });
    document.body.append(dlg);
    dlg.showModal();
  }

  async function loadNotes(extra) {
    busy = '讀取中…';
    ctx.render();
    try {
      notes = await api(extra.id ? 'sec_hold' : 'sec_notes', extra);
      busy = '';
    } catch (e) {
      busy = e.message;
    }
    ctx.render();
  }
  function hold(el, n) {
    let t = 0;
    const stop = () => clearTimeout(t);
    el.classList.add('s-hold');
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', () => {
      stop();
      t = setTimeout(() => (el.classList.add('held'), loadNotes({ id: n.id, archived: !notes.stash })), 600);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, stop);
    return el;
  }
  function notesView() {
    if (!notes && !busy) loadNotes({ stash: false });
    if (!notes) return [back(), panel(h('p', { class: busy === '讀取中…' ? 'muted' : 'error' }, busy || '讀取中…'))];
    const all = notes.notes;
    layout ??= ctx.me().settings.todo?.layout ?? 'list';
    const text = (n) => [h('span', {}, n.title), n.kind === 'remind' ? h('small', {}, `每天 ${n.time}`) : null];
    const label = (n) => h('b', { class: `s-kind ${n.kind}` }, KIND[n.kind]);
    const swap = h('button', { class: 'btn3d ghost sec-swap', type: 'button', onclick: () => loadNotes({ stash: !notes.stash }) }, notes.stash ? '← 回到待辦備忘' : '庫存');
    const bar = h('div', { class: 's-bar' }, h('p', { class: 's-hint' }, notes.stash ? '長按就可以把紀錄拿回來' : '長按就可以庫存記錄'), swap);
    const tabs = h('div', { class: 'sec-layouts', role: 'group', 'aria-label': '版型' },
      LAYOUTS.map(([k, name]) => h('button', { type: 'button', class: k === layout ? 'on' : '', 'aria-pressed': String(k === layout), onclick: () => pickLayout(k) }, name)));
    const listOf = (rows) => h('ul', { class: 's-list' }, rows.map((n) => hold(h('li', {}, label(n), ...text(n)), n)));
    let body;
    if (notes.stash) body = all.length ? listOf(all) : h('p', { class: 'muted' }, '庫存是空的。在待辦備忘長按一則，就會收進這裡。');
    else if (!all.length) body = h('p', { class: 'muted' }, `還沒有紀錄。要做的事、想記下的事傳到聊天室，${ctx.me().settings.organize} 整理後會出現在這裡。`);
    else if (layout === 'wall') body = h('div', { class: 's-wall' }, all.slice(0, 60).map((n) => hold(h('div', { class: n.kind }, label(n), ...text(n)), n)));
    else if (layout === 'timeline') {
      const groups = new Map();
      for (const n of all) {
        const d = tw(n.created_at).slice(0, 10);
        groups.set(d, [...(groups.get(d) ?? []), n]);
      }
      body = h('div', { class: 's-line' }, [...groups].map(([d, rows]) => [
        h('h3', {}, d === today() ? '今天' : `${Number(d.slice(5, 7))}/${Number(d.slice(8))}（${WEEK[new Date(d + 'T00:00:00Z').getUTCDay()]}）`),
        rows.map((n) => hold(h('div', {}, h('time', {}, tw(n.created_at).slice(11, 16)), h('i', {}), h('p', {}, label(n), ...text(n))), n)),
      ]));
    } else body = listOf(all);
    return [
      back(),
      panel(
        h('h2', {}, notes.stash ? `庫存（${all.length} 則）` : '待辦備忘'),
        bar,
        !notes.stash && tabs,
        busy && h('p', { class: 'muted' }, busy),
        body,
      ),
    ];
  }

  function focus() {
    return [
      back(),
      panel(
        h('h2', {}, '🎯 專注訓練'),
        h('p', { class: 'muted' }, '專注訓練正在準備中，完成後會直接出現在這裡，不用另外設定。'),
      ),
    ];
  }

  const memory = memoryView(ctx, back);
  const inbox = inboxView(ctx, back);
  return () => ({ board, calendar, notes: notesView, focus, memory, inbox })[view]().filter(Boolean);
}

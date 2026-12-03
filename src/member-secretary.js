// 我的秘書 tab of member.html: the Aprico OA secretary as a fixed secretary-edition board —
// three puzzle pieces (行事曆, 備註待辦, 專注訓練) that cannot be added or removed. Only the two
// times can change. Tapping a piece opens its page; the OA menu opens them directly (?view=).
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const pad2 = (n) => String(n).padStart(2, '0');
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const tw = (iso) => new Date(Date.parse(iso) + 8 * 3600 * 1000).toISOString();
// The piece's bottom edge, drawn in its own color (a background, not a mask: iOS LINE sometimes painted masked pieces only half).
const svg = (w, d, color) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='12' viewBox='0 0 ${w} 12'%3E%3Cpath fill='${color.replace('#', '%23')}' d='${d}'/%3E%3C/svg%3E")`;
export const SEC_VIEWS = ['board', 'calendar', 'notes', 'focus'];
const PIECES = [
  { view: 'calendar', name: '行事曆', color: '#7c8cf0', edge: [40, 'M0 0H40V5Q30 12 20 5T0 5Z'] },
  { view: 'notes', name: '備註待辦', color: '#f0b060', edge: [20, 'M0 0H20V2L10 12L0 2Z'] },
  { view: 'focus', name: '專注訓練', color: '#5fbfa8', edge: [20, 'M0 0H20V12H15A5 5 0 0 0 5 12H0Z'] },
];
const TIMES = Array.from({ length: 48 }, (_, i) => `${pad2(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);
const LAYOUTS = [['wall', '筆記牆'], ['list', '列表'], ['timeline', '時間軸']];
const KIND = { todo: '待辦', memo: '備忘', remind: '提醒' };
const store = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  } catch {}
  return null;
};

export function secretaryTab(ctx, start) {
  const { h, panel, api } = ctx;
  let view = SEC_VIEWS.includes(start) ? start : 'board';
  let calMonth = today().slice(0, 7);
  let calDay = today();
  let layout = LAYOUTS.some(([k]) => k === store('sb_sec_layout')) ? store('sb_sec_layout') : 'list';
  let notes = null; // { stash, notes } once loaded
  let busy = '';
  const go = (v) => () => ((view = v), ctx.render(), scrollTo(0, 0));
  const back = () => h('button', { class: 'sec-back', type: 'button', onclick: go('board') }, '← 我的秘書');

  function summary(view, me) {
    const s = me.settings;
    if (view === 'calendar') return `${s.organize} 整理・${me.remind ? `${s.morning} 早上提醒` : '提醒已關閉'}`;
    if (view === 'notes') return `${s.organize} 整理・長按收進庫存`;
    return '準備中';
  }

  function board() {
    const me = ctx.me();
    const pieces = PIECES.map((p) =>
      h('div', { class: 'b-slot' },
        h('button', { class: 'b-piece', type: 'button', style: `background-color:${p.color};--edge:${svg(...p.edge, p.color)};--tile:${p.edge[0]}px`, onclick: go(p.view) },
          h('b', {}, p.name), h('small', {}, summary(p.view, me)), h('span', { class: 'b-dots', 'aria-hidden': 'true' }, '›'))),
    );
    const pick = (id, value) => h('select', { id }, TIMES.map((t) => h('option', t === value ? { value: t, selected: '' } : { value: t }, t)));
    const organize = pick('sec-organize', me.settings.organize);
    const morning = pick('sec-morning', me.settings.morning);
    const remind = h('input', { id: 'sec-remind', type: 'checkbox', class: 'sec-switch', ...(me.remind ? { checked: '' } : {}) });
    const here = h('input', { id: 'sec-here', type: 'checkbox', class: 'sec-switch', ...(me.settings.here ? { checked: '' } : {}) });
    const note = h('p', { class: 'muted', role: 'status' });
    const save = h('button', { class: 'btn3d', type: 'button' }, '儲存');
    save.addEventListener('click', async () => {
      save.disabled = true;
      note.className = 'muted';
      try {
        const r = await api('sec_settings', { settings: { organize: organize.value, morning: morning.value, remind: remind.checked, ...(me.connected ? { here: here.checked } : {}) } });
        me.settings = r.settings;
        me.remind = remind.checked;
        note.textContent = '✅ 已儲存。';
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
        h('p', { class: 'b-count' }, '🔒 固定的三個功能，不能新增或移除'),
      ),
      panel(
        h('h2', {}, '時間與提醒'),
        h('label', { class: 'sec-field', for: 'sec-organize' }, '每天幾點整理', organize),
        h('label', { class: 'sec-field', for: 'sec-morning' }, '早上幾點提醒今天的行程和待辦', morning),
        h('label', { class: 'sec-toggle', for: 'sec-remind' }, remind, h('span', {}, '讓 Aprico 秘書傳提醒給我')),
        h('p', { class: 'muted' },
          me.connected
            ? '你的秘書已經搬到你自己的官方帳號，Aprico 的提醒預設關閉。打開後，兩邊都可能傳提醒。'
            : me.paid ? '會員：提醒會準時傳到聊天室。' : '提醒推播只有會員才會收到；整理每個人都有。'),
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
          ? list.map((e) => h('div', { class: 'cal-event' }, h('time', {}, e.time || '整天'), h('b', {}, e.title)))
          : h('p', { class: 'muted' }, me.events.length ? '這天沒有行程。' : `還沒有行程。把行程傳到聊天室，${me.settings.organize} 整理後會出現在這裡。`),
      ),
    ];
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
    const text = (n) => [h('span', {}, n.title), n.kind === 'remind' ? h('small', {}, `每天 ${n.time}`) : null];
    const label = (n) => h('b', { class: `s-kind ${n.kind}` }, KIND[n.kind]);
    const swap = h('button', { class: 'btn3d ghost sec-swap', type: 'button', onclick: () => loadNotes({ stash: !notes.stash }) }, notes.stash ? '← 回到備註待辦' : '庫存');
    const bar = h('div', { class: 's-bar' }, h('p', { class: 's-hint' }, notes.stash ? '長按就可以把紀錄拿回來' : '長按就可以庫存記錄'), swap);
    const tabs = h('div', { class: 'sec-layouts', role: 'group', 'aria-label': '版型' },
      LAYOUTS.map(([k, name]) => h('button', { type: 'button', class: k === layout ? 'on' : '', 'aria-pressed': String(k === layout), onclick: () => (store('sb_sec_layout', (layout = k)), ctx.render()) }, name)));
    const listOf = (rows) => h('ul', { class: 's-list' }, rows.map((n) => hold(h('li', {}, label(n), ...text(n)), n)));
    let body;
    if (notes.stash) body = all.length ? listOf(all) : h('p', { class: 'muted' }, '庫存是空的。在備註待辦長按一則，就會收進這裡。');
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
        h('h2', {}, notes.stash ? `庫存（${all.length} 則）` : '備註待辦'),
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

  return () => ({ board, calendar, notes: notesView, focus })[view]().filter(Boolean);
}

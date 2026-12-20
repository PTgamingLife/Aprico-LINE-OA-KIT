// 會員中心 → 📄 限時頁（程式代號 pg，後端 aprico-pg.ts）: a member opens a page that lives 1–5 days
// with the records or stats they picked (行程、待辦、備忘、記帳、統計、倒數日), read live each time.
// Four screens: the list (進行中 / 已到期), the four-step builder, the page itself and the expired page.
// No AI is called, so nothing comes off the monthly allowance. v1 has no share link.
const TW = 8 * 3600 * 1000;
export const PG_COVER = { calendar: '📅', check: '✅', coin: '💰', star: '⭐' };
export const PG_MODULE = {
  countdown: ['⏳', '倒數日', '範圍內最近一個行程還有幾天'],
  events: ['📅', '行程清單', '依日期排好的行程，含時間與地點'],
  todos: ['✅', '待辦清單', '還沒移到庫存的待辦'],
  notes: ['📝', '備忘・提醒', '備忘和每天的提醒'],
  expense: ['💰', '記帳小計', '每天花多少、總共多少'],
  stats: ['📊', '統計卡', '記了幾件、最忙的一天、早午晚分布'],
};
export const PG_TEMPLATE = {
  week_events: ['📅', '本週行程', 'this_week', ['countdown', 'events', 'stats'], 'calendar'],
  todo_sprint: ['✅', '待辦衝刺', 'today', ['todos', 'notes'], 'check'],
  expense: ['💰', '記帳小結', 'this_week', ['expense', 'stats'], 'coin'],
  custom: ['🧩', '自己組', 'this_week', [], 'star'],
};
export const PG_RANGE = [['today', '今天'], ['this_week', '本週'], ['next_week', '下週'], ['last7', '最近 7 天'], ['custom', '自訂']];
const MAX_MODULES = 6;
const WEEK = '日一二三四五六';

const tw = (ms) => new Date(ms + TW).toISOString();
/** 12/22（一） */
export const pgDay = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}（${WEEK[new Date(day + 'T00:00:00Z').getUTCDay()]}）`;
/** 12/22（一）20:30 in Taipei. */
export const pgWhen = (ms) => `${pgDay(tw(ms).slice(0, 10))}${tw(ms).slice(11, 16)}`;
/** 剩 2 天 5 小時 / 剩 3 小時 12 分 / 已到期 */
export function pgLeft(expiresAt, now = Date.now()) {
  const ms = Date.parse(expiresAt) - now;
  if (ms <= 0) return '已到期';
  const hrs = Math.ceil(ms / 3600000);
  if (hrs >= 24) return `剩 ${Math.floor(hrs / 24)} 天${hrs % 24 ? ` ${hrs % 24} 小時` : ''}`;
  return `剩 ${Math.floor(ms / 3600000)} 小時 ${Math.floor((ms % 3600000) / 60000)} 分`;
}
const soon = (expiresAt, now = Date.now()) => Date.parse(expiresAt) - now < 24 * 3600000;
const rangeText = (p) => (p.from === p.to ? pgDay(p.from) : `${pgDay(p.from)}～${pgDay(p.to)}`);
const money = (n) => 'NT$' + Number(n).toLocaleString('en-US');

export function pgView(ctx, startId = null) {
  const { h, panel, api } = ctx;
  let screen = startId ? 'page' : 'list'; // list | build | page
  let data = null; // pg_list result
  let shown = null; // pg_get result
  let openId = startId;
  let busy = '';
  let note = '';
  let draft = null;
  // 從背景回到畫面時重畫一次，到期的頁就不再顯示內容。
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && screen === 'page' && shown && ctx.render());

  const say = () => (busy || note) && h('p', { class: note.startsWith('⚠️') ? 'error' : 'muted', role: 'status' }, busy || note);
  async function load(action, extra = {}, after = '') {
    busy = '讀取中…';
    note = '';
    ctx.render();
    try {
      const r = await api(action, extra);
      if (action === 'pg_get') shown = r;
      else data = r;
      note = after || r.note || '';
    } catch (e) {
      note = '⚠️ ' + e.message;
    }
    busy = '';
    ctx.render();
  }
  const go = (next, id = null) => {
    screen = next;
    openId = id;
    shown = null;
    note = '';
    if (next === 'list') load('pg_list');
    if (next === 'page') load('pg_get', { id });
    ctx.render();
    scrollTo(0, 0);
  };
  const newDraft = (key) => {
    const [, title, range, modules, cover] = PG_TEMPLATE[key];
    draft = { step: 2, template: key, title: key === 'custom' ? '我的限時頁' : title, range, from: '', to: '', modules: [...modules], days: 3, cover };
    screen = 'build';
    note = '';
    ctx.render();
    scrollTo(0, 0);
  };

  // ── A. 我的限時頁 ──
  function list() {
    if (!data && !busy) load('pg_list');
    if (!data) return [panel(h('h2', {}, '📄 限時頁'), say())];
    const live = data.pages.filter((p) => !p.expired);
    const old = data.pages.filter((p) => p.expired);
    const full = live.length >= data.max;
    const off = (cond) => (cond ? { disabled: '' } : {});
    const add = h('button', { class: 'btn3d pg-add', type: 'button', ...off(full || !data.allowed), onclick: () => ((draft = null), (screen = 'build'), ctx.render()) }, '＋ 開一頁');
    const head = panel(
      h('div', { class: 'pg-head' }, h('h2', {}, '📄 我的限時頁'), add),
      h('p', { class: 'muted' }, '把這幾天想看的紀錄放在同一頁，1 到 5 天後自動到期。資料每次打開都是最新的，不扣秘書額度。'),
      !data.allowed && h('p', { class: 'error' }, '限時頁是會員與試用期的功能，加入會員後就能開。已開的頁面會照常看到到期為止。'),
      full && data.allowed && h('p', { class: 'muted' }, `同時最多 ${data.max} 頁，刪掉一頁或等它到期就能再開。`),
      say(),
    );
    if (!data.pages.length)
      return [
        head,
        panel(
          h('p', { class: 'pg-empty-ico', 'aria-hidden': 'true' }, '🐣'),
          h('p', { class: 'pg-empty' }, '把這幾天想看的紀錄放在同一頁'),
          h('div', { class: 'pg-quick' }, Object.entries(PG_TEMPLATE).map(([k, [ico, name]]) =>
            h('button', { class: 'btn3d ghost', type: 'button', ...off(!data.allowed), onclick: () => newDraft(k) }, `${ico} ${name}`))),
        ),
      ];
    const card = (p) =>
      h('article', { class: 'pg-card' + (p.expired ? ' pg-old' : '') },
        h('span', { class: 'pg-cover', 'aria-hidden': 'true' }, PG_COVER[p.cover] ?? '⭐'),
        h('div', { class: 'pg-card-main' },
          h('div', { class: 'pg-card-top' }, h('b', {}, p.title), h('span', { class: 'pill ' + (p.expired ? 'no' : soon(p.expiresAt) ? 'pg-soon' : 'ok') }, pgLeft(p.expiresAt))),
          h('small', { class: 'muted' }, rangeText(p)),
          h('span', { class: 'pg-icons', 'aria-label': p.modules.map((m) => PG_MODULE[m]?.[1]).join('、') }, p.modules.map((m) => PG_MODULE[m]?.[0] ?? '').join(' ')),
          p.expired
            ? h('div', { class: 'pg-acts' }, h('button', { class: 'btn3d ghost', type: 'button', ...off(full || !data.allowed), onclick: () => again(p) }, '沿用設定再開一頁'))
            : h('div', { class: 'pg-acts' },
                h('button', { class: 'btn3d', type: 'button', onclick: () => go('page', p.id) }, '開啟'),
                h('button', { class: 'btn3d ghost', type: 'button', onclick: () => remove(p) }, '刪除')),
        ));
    return [
      head,
      live.length ? panel(h('h3', { class: 'sec-sub' }, '進行中'), live.map(card)) : null,
      old.length ? panel(h('h3', { class: 'sec-sub' }, '已到期'), h('p', { class: 'muted' }, '到期後保留 30 天，可以沿用設定再開一頁。'), old.map(card)) : null,
    ];
  }
  async function remove(p) {
    if (!confirm(`確定刪除「${p.title}」？`)) return;
    screen = 'list';
    shown = null;
    await load('pg_delete', { id: p.id }, `已刪除「${p.title}」`);
  }
  async function again(p) {
    busy = '開新的一頁…';
    ctx.render();
    try {
      const r = await api('pg_create', { again: p.id });
      busy = '';
      go('page', r.page.id);
    } catch (e) {
      busy = '';
      note = '⚠️ ' + e.message;
      ctx.render();
    }
  }

  // ── B. 建立頁（四步） ──
  function build() {
    const back = h('button', { class: 'sec-back', type: 'button', onclick: () => (draft && draft.step > 1 ? ((draft.step -= 1), ctx.render()) : go('list')) }, '‹ 上一步');
    const step = draft?.step ?? 1;
    const bar = h('ol', { class: 'pg-steps', 'aria-label': `第 ${step} 步，共 4 步` }, ['範本', '模組', '範圍與期限', '命名'].map((n, i) =>
      h('li', { class: i + 1 < step ? 'done' : i + 1 === step ? 'on' : '' }, h('i', {}, String(i + 1)), h('span', {}, n))));
    const top = [back, bar];
    if (!draft) {
      return [
        ...top,
        panel(
          h('h2', {}, '選一個範本'),
          h('div', { class: 'pg-tpls' }, Object.entries(PG_TEMPLATE).map(([k, [ico, name, , mods]]) =>
            h('button', { class: 'pg-tpl' + (k === 'custom' ? ' wide' : ''), type: 'button', onclick: () => newDraft(k) },
              h('b', {}, `${ico} ${name}`),
              h('small', {}, mods.length ? mods.map((m) => PG_MODULE[m][1]).join('・') : '從零開始，自己勾模組')))),
        ),
      ];
    }
    const next = (label = '下一步', ok = () => true) =>
      h('button', { class: 'btn3d pg-next', type: 'button', onclick: () => ok() && ((draft.step += 1), (note = ''), ctx.render(), scrollTo(0, 0)) }, label);
    if (draft.step === 2) {
      const picked = draft.modules;
      const row = (key) => {
        const [ico, name, hint] = PG_MODULE[key];
        const on = picked.includes(key);
        const i = picked.indexOf(key);
        const box = h('input', { id: `pg-m-${key}`, type: 'checkbox', class: 'sec-switch', ...(on ? { checked: '' } : {}), ...(!on && picked.length >= MAX_MODULES ? { disabled: '' } : {}) });
        box.addEventListener('change', () => {
          if (box.checked) picked.length < MAX_MODULES && picked.push(key);
          else picked.splice(picked.indexOf(key), 1);
          ctx.render();
        });
        const move = (d) => () => {
          const j = i + d;
          if (j < 0 || j >= picked.length) return;
          [picked[i], picked[j]] = [picked[j], picked[i]];
          ctx.render();
        };
        return h('div', { class: 'pg-mod' + (on ? ' on' : '') },
          h('label', { class: 'sec-toggle', for: `pg-m-${key}` }, box, h('span', {}, `${ico} ${name}`, h('small', {}, hint))),
          on && h('span', { class: 'pg-order' },
            h('b', {}, String(i + 1)),
            h('button', { type: 'button', 'aria-label': `${name}往上`, onclick: move(-1) }, '↑'),
            h('button', { type: 'button', 'aria-label': `${name}往下`, onclick: move(1) }, '↓')));
      };
      const order = [...picked, ...Object.keys(PG_MODULE).filter((k) => !picked.includes(k))];
      return [
        ...top,
        panel(
          h('h2', {}, '要放哪些模組'),
          h('p', { class: 'muted' }, `最多 ${MAX_MODULES} 個，用 ↑↓ 排順序。已選 ${picked.length} 個。`),
          order.map(row),
          say(),
          next('下一步', () => (picked.length ? true : ((note = '⚠️ 至少選 1 個模組'), ctx.render(), false))),
        ),
      ];
    }
    if (draft.step === 3) {
      const chip = (k, label) => h('button', { type: 'button', class: k === draft.range ? 'on' : '', 'aria-pressed': String(k === draft.range), onclick: () => ((draft.range = k), ctx.render()) }, label);
      const from = h('input', { id: 'pg-from', type: 'date', value: draft.from });
      const to = h('input', { id: 'pg-to', type: 'date', value: draft.to });
      from.addEventListener('change', () => (draft.from = from.value));
      to.addEventListener('change', () => (draft.to = to.value));
      const day = (n) => h('button', { type: 'button', class: n === draft.days ? 'on' : '', 'aria-pressed': String(n === draft.days), onclick: () => ((draft.days = n), ctx.render()) }, `${n} 天`);
      return [
        ...top,
        panel(
          h('h2', {}, '資料範圍'),
          h('div', { class: 'sec-layouts pg-chips' }, PG_RANGE.map(([k, l]) => chip(k, l))),
          draft.range === 'custom' && h('div', { class: 'sec-two' }, h('label', { for: 'pg-from' }, '開始', from), h('label', { for: 'pg-to' }, '結束', to)),
          draft.range === 'custom' && h('p', { class: 'muted' }, '最長 31 天。'),
        ),
        panel(
          h('h2', {}, '這一頁留幾天'),
          h('div', { class: 'sec-layouts pg-chips' }, [1, 2, 3, 4, 5].map(day)),
          h('p', { class: 'pg-expire' }, `將在 ${pgWhen(Date.now() + draft.days * 86400000)} 到期，不能延長。`),
          say(),
          next('下一步', () => {
            if (draft.range !== 'custom') return true;
            if (!draft.from || !draft.to) return (note = '⚠️ 請選開始和結束日期'), ctx.render(), false;
            if (draft.to < draft.from) return (note = '⚠️ 結束日期要在開始日期之後'), ctx.render(), false;
            return true;
          }),
        ),
      ];
    }
    const title = h('input', { id: 'pg-title', maxlength: '20', value: draft.title, autocomplete: 'off' });
    title.addEventListener('input', () => (draft.title = title.value));
    const cover = (k) => h('button', { type: 'button', class: k === draft.cover ? 'on' : '', 'aria-pressed': String(k === draft.cover), 'aria-label': `封面 ${PG_COVER[k]}`, onclick: () => ((draft.cover = k), ctx.render()) }, PG_COVER[k]);
    const make = h('button', { class: 'btn3d sun pg-next', type: 'button' }, '建立');
    make.addEventListener('click', async () => {
      if (make.disabled) return;
      make.disabled = true;
      note = '';
      try {
        const r = await api('pg_create', {
          template: draft.template, title: draft.title, modules: draft.modules, range: draft.range, from: draft.from, to: draft.to, days: draft.days, cover: draft.cover,
        });
        draft = null;
        go('page', r.page.id);
      } catch (e) {
        note = '⚠️ ' + e.message;
        make.disabled = false;
        ctx.render();
      }
    });
    const rangeName = PG_RANGE.find(([k]) => k === draft.range)[1];
    return [
      ...top,
      panel(
        h('h2', {}, '命名'),
        h('label', { class: 'sec-field', for: 'pg-title' }, '標題（最多 20 字）', title),
        h('p', { class: 'sec-sub' }, '封面'),
        h('div', { class: 'sec-layouts pg-chips pg-covers' }, Object.keys(PG_COVER).map(cover)),
      ),
      panel(
        h('h3', { class: 'sec-sub' }, '預覽'),
        h('div', { class: 'pg-preview' },
          h('div', { class: 'pg-card-top' }, h('b', {}, `${PG_COVER[draft.cover]} ${draft.title || '（未命名）'}`), h('span', { class: 'pill ok' }, `剩 ${draft.days} 天`)),
          h('small', { class: 'muted' }, `${rangeName}・${draft.days} 天後到期`),
          h('ol', {}, draft.modules.map((m) => h('li', {}, `${PG_MODULE[m][0]} ${PG_MODULE[m][1]}`)))),
        say(),
        make,
      ),
    ];
  }

  // ── C. 檢視頁／E. 到期 ──
  function page() {
    if (!shown && !busy && !note) load('pg_get', { id: openId });
    const back = h('button', { class: 'sec-back', type: 'button', onclick: () => go('list') }, '‹ 我的限時頁');
    if (!shown) return [back, panel(say() || h('p', { class: 'muted' }, '讀取中…'))];
    const p = shown.page;
    // 頁面開著跨過到期時間：畫面也跟著收起資料，不留舊內容。
    if (!shown.modules || Date.parse(p.expiresAt) <= Date.now())
      return [
        back,
        panel(
          h('p', { class: 'pg-empty-ico', 'aria-hidden': 'true' }, '👋'),
          h('h2', { class: 'pg-center' }, '這一頁已經到期'),
          h('p', { class: 'muted pg-center' }, `「${p.title}」在 ${pgWhen(Date.parse(p.expiresAt))} 到期。`),
          h('button', { class: 'btn3d', type: 'button', onclick: () => again(p) }, '沿用設定再開一頁'),
          say(),
        ),
      ];
    const header = h('section', { class: 'panel pg-top' },
      h('div', { class: 'pg-card-top' },
        h('h2', {}, `${PG_COVER[p.cover] ?? '⭐'} ${p.title}`),
        h('span', { class: 'pill ' + (soon(p.expiresAt) ? 'pg-soon' : 'ok') }, pgLeft(p.expiresAt))),
      h('p', { class: 'muted' }, `資料範圍 ${rangeText(p)}`),
      h('div', { class: 'pg-acts' }, h('button', { class: 'btn3d ghost', type: 'button', onclick: () => remove(p) }, '刪除這一頁')));
    const read = new Date(Date.parse(shown.readAt) + TW).toISOString().slice(11, 16);
    return [
      back,
      header,
      ...shown.modules.map((m) => moduleCard(m, shown.today)),
      h('p', { class: 'muted pg-center' }, `資料即時更新，最後讀取 ${read}`),
      h('button', { class: 'btn3d ghost', type: 'button', onclick: () => (window.liff?.isInClient?.() ? window.liff.closeWindow() : go('list')) }, '回到皮可'),
      say(),
    ];
  }

  function moduleCard(m, today) {
    const [ico, name] = PG_MODULE[m.type] ?? ['', m.type];
    const title = h('h3', { class: 'pg-mod-h' }, `${ico} ${name}`);
    const empty = (t) => h('p', { class: 'muted' }, t);
    if (m.type === 'countdown')
      return panel(title, m.next
        ? h('div', { class: 'pg-count' }, h('strong', {}, m.next.daysLeft === 0 ? '今天' : `還有 ${m.next.daysLeft} 天`), h('span', {}, `${pgDay(m.next.day)}${m.next.time ? ' ' + m.next.time : ''}・${m.next.title}`))
        : empty('範圍內接下來沒有行程。'));
    if (m.type === 'events') {
      if (!m.items.length) return panel(title, empty('範圍內沒有行程。'));
      const days = [...new Set(m.items.map((e) => e.day))];
      return panel(title, days.map((d) => h('div', { class: 'pg-day' },
        h('h4', { class: d === today ? 'today' : '' }, d === today ? `今天 ${pgDay(d)}` : pgDay(d)),
        m.items.filter((e) => e.day === d).map((e) => h('div', { class: 'pg-ev' },
          h('time', {}, e.time ? (e.end ? `${e.time}–${e.end}` : e.time) : '全天'),
          h('span', {}, e.title, e.location ? h('small', {}, `📍 ${e.location}`) : null))))));
    }
    if (m.type === 'todos')
      return panel(title, m.items.length
        ? h('ul', { class: 'pg-list' }, m.items.map((t) => h('li', {}, t.title)))
        : empty('目前沒有待辦。'),
        m.more ? h('p', { class: 'muted' }, `還有 ${m.more} 項`) : null,
        m.stashed ? h('p', { class: 'muted' }, `這段期間另有 ${m.stashed} 項已移到庫存`) : null);
    if (m.type === 'notes')
      return panel(title, m.items.length
        ? h('ul', { class: 'pg-list' }, m.items.map((n) => h('li', {}, n.kind === 'remind' ? `⏰ ${n.time} ${n.title}` : n.title)))
        : empty('目前沒有備忘和提醒。'));
    if (m.type === 'expense') {
      if (!m.count) return panel(title, empty('範圍內沒有記帳。'));
      const top = Math.max(...m.byDay.map((d) => d.total), 1);
      return panel(title,
        h('p', { class: 'pg-big' }, h('strong', {}, money(m.total)), h('small', {}, `共 ${m.count} 筆`)),
        m.byDay.map((d) => h('details', { class: 'pg-bar-row' },
          h('summary', {}, h('span', {}, pgDay(d.day)), h('i', { class: 'pg-bar', style: `--w:${Math.round((d.total / top) * 100)}%` }), h('b', {}, money(d.total))),
          h('ul', { class: 'pg-list' }, m.items.filter((x) => x.day === d.day).map((x) => h('li', {}, `${x.title} ${money(x.amount)}`))))));
    }
    // stats
    const slots = [['morning', '早上'], ['afternoon', '下午'], ['evening', '晚上'], ['allDay', '全天']];
    const top = Math.max(...slots.map(([k]) => m.slots[k]), 1);
    return panel(title,
      h('div', { class: 'pg-nums' },
        h('div', {}, h('strong', {}, String(m.byKind.event)), h('small', {}, '行程')),
        h('div', {}, h('strong', {}, String(m.byKind.todo)), h('small', {}, '待辦')),
        h('div', {}, h('strong', {}, String(m.byKind.memo)), h('small', {}, '備忘'))),
      h('p', { class: 'muted' }, `這段期間共記了 ${m.total} 件。`),
      m.busiest ? h('p', {}, `最忙的一天：${pgDay(m.busiest.day)}，${m.busiest.count} 個行程`) : null,
      slots.map(([k, l]) => h('div', { class: 'pg-bar-row' }, h('span', {}, l), h('i', { class: 'pg-bar', style: `--w:${Math.round((m.slots[k] / top) * 100)}%` }), h('b', {}, String(m.slots[k])))));
  }

  const view = () => (screen === 'build' ? build() : screen === 'page' ? page() : list());
  view.reset = () => {
    if (screen !== 'build') {
      data = null;
      shown = null;
    }
  };
  return view;
}

// The Aprico OA secretary inside member.html, split by the OA menu's four cards:
//   會員中心 → secretaryTab().settings(): 秘書設定 (整理時間, reminders, 版型, switches)
//              and 💫 皮可記得的事 (a page of its own, back to 會員中心);
//   行事曆・待辦 → records(): 行事曆 (with 手機行事曆同步) | 待辦備忘;
//   訊息通知 → inbox(); 專注訓練 → focus() (opens focus/).
import { gcalPanel } from './member-gcal.js';
import { memoryView } from './member-memory.js';
import { eventRows } from './member-event.js';
import { inboxView } from './member-inbox.js';
import { noteSheet } from './member-note.js';
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const pad2 = (n) => String(n).padStart(2, '0');
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const tw = (iso) => new Date(Date.parse(iso) + 8 * 3600 * 1000).toISOString();
const TIMES = Array.from({ length: 48 }, (_, i) => `${pad2(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);
/** 「18:00–20:00」 or 「18:00」 (a 行程 may have an end time). */
const span = (e) => (e.time ? (e.end_time ? `${e.time}–${e.end_time}` : e.time) : '');
const LAYOUTS = [['wall', '筆記牆'], ['list', '列表'], ['timeline', '時間軸']];
const KIND = { todo: '待辦', memo: '備忘', remind: '提醒', rm1_once: '提醒' };
export const RECORD_VIEWS = ['calendar', 'notes'];

export function secretaryTab(ctx, start) {
  const { h, panel, api } = ctx;
  let view = RECORD_VIEWS.includes(start) ? start : 'calendar'; // 行事曆・待辦's half (start 'memory' opens 皮可記得的事)
  let sub = start === 'memory' ? 'memory' : null; // 'memory' while 皮可記得的事 is open on 會員中心
  let calMonth = today().slice(0, 7);
  let calDay = today();
  let layout = null; // 待辦備忘 版型: the friend's setting until they pick another tab
  let notes = null; // { stash, notes } once loaded
  let busy = '';
  const back = () => h('button', { class: 'sec-back', type: 'button', onclick: () => ((sub = null), ctx.render(), scrollTo(0, 0)) }, '← 會員中心');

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

  const pick = (id, value) => h('select', { id }, TIMES.map((t) => h('option', t === value ? { value: t, selected: '' } : { value: t }, t)));
  const field = (id, label, input) => h('label', { class: 'sec-field', for: id }, label, input);
  function timedRow(id, label, t) {
    const box = h('input', { id, type: 'checkbox', class: 'sec-switch', ...(t.on ? { checked: '' } : {}) });
    const time = pick(`${id}-time`, t.time);
    time.setAttribute('aria-label', `${label}的時間`);
    return { row: h('div', { class: 'sec-two' }, box, h('label', { for: id }, label), time), get: () => ({ on: box.checked, time: time.value }) };
  }
  const toggle = (id, on, label) => {
    const box = h('input', { id, type: 'checkbox', class: 'sec-switch', ...(on ? { checked: '' } : {}) });
    return { box, row: h('label', { class: 'sec-toggle', for: id }, box, h('span', {}, label)) };
  };

  // 會員中心's secretary part: every setting on one card, saved together.
  function settingsPanel(me) {
    const s = me.settings;
    const organize = pick('sec-organize', s.organize);
    // 早上提醒: one time for one 早安; it can carry today's 行程, the open 待辦, or both.
    const firstOn = [s.cal.morning, s.todo.morning].filter((t) => t.on).map((t) => t.time).sort()[0];
    const morning = pick('sec-morning', firstOn ?? s.cal.morning.time);
    const cm = toggle('sec-cal-morning', s.cal.morning.on, '附上今天的行程');
    const tm = toggle('sec-todo-morning', s.todo.morning.on, '附上還沒完成的待辦');
    const cn = timedRow('sec-cal-night', '晚上提醒明天的行程', s.cal.night);
    const lay = h('select', { id: 'sec-layout' }, LAYOUTS.map(([k, name]) => h('option', k === s.todo.layout ? { value: k, selected: '' } : { value: k }, name)));
    const remind = toggle('sec-remind', me.remind, '讓 Aprico 秘書傳提醒給我');
    const here = toggle('sec-here', me.settings.here, '在 Aprico 使用秘書');
    // Using the secretary here means its reminders come from here too.
    here.box.addEventListener('change', () => here.box.checked && (remind.box.checked = true));
    const note = h('p', { class: 'muted', role: 'status' });
    const save = h('button', { class: 'btn3d', type: 'button' }, '儲存設定');
    save.addEventListener('click', async () => {
      save.disabled = true;
      note.className = 'muted';
      try {
        await saveSettings({
          organize: organize.value,
          cal: { morning: { on: cm.box.checked, time: morning.value }, night: cn.get() },
          todo: { morning: { on: tm.box.checked, time: morning.value }, layout: lay.value },
          ...(me.paid || me.trialUntil ? { remind: remind.box.checked } : {}),
          ...(me.connected ? { here: here.box.checked } : {}),
        });
        layout = lay.value;
        ctx.render();
      } catch (e) {
        note.className = 'error';
        note.textContent = e.message;
        save.disabled = false;
      }
    });
    return panel(
      h('h2', {}, '⚙️ 秘書設定'),
      h('p', { class: 'muted' }, '把行程、待辦、想記的事傳到聊天室，秘書會在整理時間幫你放進「行事曆・待辦」；想馬上整理就說「整理」。句尾加「？」可以直接問秘書，說「皮可」可以聊天。'),
      field('sec-organize', '每天幾點整理', organize),
      h('h3', { class: 'sec-sub' }, '早上提醒'),
      field('sec-morning', '每天早上幾點傳早安', morning),
      cm.row,
      tm.row,
      h('h3', { class: 'sec-sub' }, '行事曆'),
      cn.row,
      h('h3', { class: 'sec-sub' }, '待辦備忘'),
      field('sec-layout', '版型', lay),
      h('h3', { class: 'sec-sub' }, '提醒'),
      me.paid || me.trialUntil ? remind.row : h('p', { class: 'muted' }, '提醒推播在試用期間和成為會員後才會收到；整理每個人都有。'),
      me.paid && me.connected && h('p', { class: 'muted' }, '你的秘書已經搬到你自己的官方帳號，Aprico 的提醒預設關閉。打開後，兩邊都可能傳提醒。'),
      me.connected && here.row,
      me.connected && h('p', { class: 'muted' }, '打開後，在 Aprico 這裡傳訊息、傳圖、說「整理」都會直接由秘書處理，不再提醒你去自己的官方帳號（也會一起打開提醒）。會用到 Aprico 的每日則數，資料和你自己官方帳號的分開存。'),
      save,
      note,
    );
  }
  // 個人 OA: one button pauses (or resumes) the secretary in the friend's own OA. Saved at once.
  // While the build center is closed (me.settings.ownRef set, no key here) Aprico cannot reach that
  // OA: the button marks it stopped and shows how to pause its Supabase project (links use ownRef).
  function ownPanel(me) {
    const ref = me.connected ? null : me.settings.ownRef;
    if (!me.connected && !ref) return null;
    const paused = me.settings.ownPaused === true;
    const msg = h('p', { class: 'muted', role: 'status' });
    const label = ref ? (paused ? '▶️ 恢復我的官方帳號' : '⏹️ 停止我的官方帳號') : paused ? '▶️ 恢復個人 OA 的秘書' : '⏸️ 暫停個人 OA 的秘書';
    const b = h('button', { class: `btn3d ${paused ? '' : 'ghost'}`, type: 'button' }, label);
    b.addEventListener('click', async () => {
      const ask = ref
        ? '停止後，你自己官方帳號的串接和推播都會停下來，Aprico 的秘書照常可以用。接下來會顯示步驟，要你到 Supabase 按一下暫停。確定停止？'
        : '暫停後，你自己官方帳號的秘書不會回覆、不會整理、也不會傳提醒，直到你按「恢復」。資料都會保留。確定暫停？';
      if (!paused && !confirm(ask)) return;
      b.disabled = true;
      try {
        await saveSettings({ ownPaused: !paused });
        ctx.render();
      } catch (e) {
        msg.className = 'error';
        msg.textContent = e.message;
        b.disabled = false;
      }
    });
    if (ref) return panel(h('h2', {}, '🔌 我的官方帳號'), ...ownSteps(ref, paused), b, msg);
    return panel(
      h('h2', {}, '🔌 個人官方帳號的秘書'),
      h('p', {}, paused ? '⏸️ 目前已暫停' : '✅ 運作中'),
      h('p', { class: 'muted' }, paused
        ? '你自己官方帳號的秘書現在不回覆、不整理、不傳提醒。按下恢復，約 1 分鐘內重新開始。'
        : '暫停後，你自己官方帳號的秘書不回覆、不整理、不傳提醒，資料都會保留；隨時可以恢復。約 1 分鐘內生效。'),
      b,
      msg,
    );
  }
  // The steps for an OA built before the build center closed: its Supabase project runs the
  // webhook and the pushes, so pausing that project stops both; restoring it starts them again.
  function ownSteps(ref, paused) {
    const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
    const step = (...kids) => h('li', {}, ...kids);
    if (!paused) {
      return [
        h('p', {}, '✅ 你自己的官方帳號還在運作（串接、推播都會繼續）'),
        h('p', { class: 'muted' }, '想停止使用的話，按下面的按鈕，再照步驟到 Supabase 暫停專案。資料會保留，之後想用可以恢復。'),
      ];
    }
    return [
      h('p', {}, '⏹️ 你已選擇停止，請照下面步驟完成（Aprico 沒辦法替你按）：'),
      h('ol', { class: 'own-steps' },
        step('用建立官方帳號時的帳號登入 Supabase，打開 ', link(`https://supabase.com/dashboard/project/${ref}/settings/general`, '你的專案設定'), '。'),
        step('拉到最下面按「Pause project」並確認。暫停後，官方帳號不再回覆，也不再傳推播。'),
        step('（可選）到 ', link('https://manager.line.biz/', 'LINE 官方帳號管理頁'), ' →「設定」→「回應設定」，把 Webhook 關掉，改用「聊天」自己回覆。'),
      ),
      h('p', { class: 'muted' }, `想再用的話：打開 `, link(`https://supabase.com/dashboard/project/${ref}`, '你的專案'), ' 按「Restore project」，再按下面「恢復」。Supabase 免費方案暫停超過 90 天可能就不能恢復。'),
    ];
  }
  function settings() {
    if (sub === 'memory') return memory();
    const me = ctx.me();
    return [
      settingsPanel(me),
      ownPanel(me),
      panel(h('button', { class: 'mem-link', type: 'button', onclick: () => (memory.reset(), (sub = 'memory'), ctx.render(), scrollTo(0, 0)) }, h('b', {}, '💫 皮可記得的事'), h('small', {}, '聊天時記下的重點・知識星圖'))),
      // 外部 AI app（pico-mcp）：已連接的 AI、開放寫入、連接網址。
      panel(h('a', { class: 'mem-link', href: './connect.html' }, h('b', {}, '🔌 連接其他 AI'), h('small', {}, '已連接的 AI・開放寫入'))),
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
      panel(
        h('div', { class: 'cal-head' }, nav('‹', -1, '上個月'), h('b', {}, `${y} 年 ${m} 月`), nav('›', 1, '下個月')),
        grid,
        h('h2', {}, title),
        list.length
          ? [...evRows(list, me), h('p', { class: 'muted ev-hint' }, '長按行程可以修改地點、備註、時間或刪除。')]
          : h('p', { class: 'muted' }, me.events.length ? '這天沒有行程。' : `還沒有行程。把行程傳到聊天室，${me.settings.organize} 整理後會出現在這裡。`),
      ),
      gcalPanel(ctx, me),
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
      const end = /^\d{2}:\d{2}$/.test(e.end_time || '') && e.end_time > e.time ? new Date(`${e.day}T${e.end_time}:00+08:00`) : new Date(start.getTime() + 3600000);
      dates = `${z(start)}/${z(end)}`;
    } else dates = `${d}/${new Date(Date.parse(e.day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10).replace(/-/g, '')}`;
    const more = (e.location ? `&location=${encodeURIComponent(e.location)}` : '') + (e.note ? `&details=${encodeURIComponent(e.note)}` : '');
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${dates}&ctz=Asia%2FTaipei${more}`;
  }
  function addOne(e) {
    const note = h('p', { class: 'error', role: 'status' });
    const apple = h('button', { class: 'btn3d', type: 'button' }, 'iPhone 行事曆');
    const google = h('button', { class: 'btn3d', type: 'button' }, 'Google 日曆');
    const cancel = h('button', { class: 'btn3d ghost', type: 'button' }, '取消');
    const dlg = h('dialog', { class: 'sec-sheet', 'aria-label': '加入行事曆' },
      h('h2', {}, '加入行事曆'), h('p', { class: 'muted' }, `${e.day.slice(5).replace('-', '/')} ${span(e) || '整天'} ${e.title}`), h('div', { class: 'sec-acts' }, apple, google), cancel, note);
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
  // A long press (or a right click) opens 修改紀錄: 內容, 類型 (or 改成行程), 收進庫存 / 拿回來.
  function edit(n) {
    noteSheet(ctx, n, {
      stash: notes.stash,
      onHold: () => loadNotes({ id: n.id, archived: !notes.stash }),
      onDeleted: () => ((notes.notes = notes.notes.filter((x) => x.id !== n.id)), ctx.render()),
      onSaved: (row) => {
        if (row.kind === 'event') {
          const me = ctx.me();
          me.events = [...(me.events ?? []), row].sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
          busy = `✓ 已改成 ${row.day.slice(5).replace('-', '/')} 的行程，到「行事曆」看看。`;
          notes.notes = notes.notes.filter((x) => x.id !== n.id);
        } else Object.assign(n, row);
        ctx.render();
      },
    });
  }
  function hold(el, n) {
    let t = 0;
    const stop = () => clearTimeout(t);
    el.classList.add('s-hold');
    el.addEventListener('contextmenu', (e) => (e.preventDefault(), stop(), edit(n)));
    el.addEventListener('pointerdown', () => {
      stop();
      t = setTimeout(() => edit(n), 600);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, stop);
    return el;
  }
  function notesView() {
    if (!notes && !busy) loadNotes({ stash: false });
    if (!notes) return [panel(h('p', { class: busy === '讀取中…' ? 'muted' : 'error' }, busy || '讀取中…'))];
    const all = notes.notes;
    layout ??= ctx.me().settings.todo?.layout ?? 'list';
    const text = (n) => [h('span', {}, n.title), n.kind === 'remind' ? h('small', {}, `每天 ${n.time}`) : n.kind === 'rm1_once' ? h('small', {}, `${n.day.slice(5).replace('-', '/')} ${n.time} 一次`) : null];
    const label = (n) => h('b', { class: `s-kind ${n.kind}` }, KIND[n.kind]);
    const swap = h('button', { class: 'btn3d ghost sec-swap', type: 'button', onclick: () => loadNotes({ stash: !notes.stash }) }, notes.stash ? '← 回到待辦備忘' : '庫存');
    const bar = h('div', { class: 's-bar' }, h('p', { class: 's-hint' }, '長按可以修改、改成行程或收進庫存'), swap);
    const tabs = h('div', { class: 'sec-layouts', role: 'group', 'aria-label': '版型' },
      LAYOUTS.map(([k, name]) => h('button', { type: 'button', class: k === layout ? 'on' : '', 'aria-pressed': String(k === layout), onclick: () => pickLayout(k) }, name)));
    const listOf = (rows) => h('ul', { class: 's-list' }, rows.map((n) => hold(h('li', {}, label(n), ...text(n)), n)));
    let body;
    if (notes.stash) body = all.length ? listOf(all) : h('p', { class: 'muted' }, '庫存是空的。在待辦備忘長按一則，選「收進庫存」就會收進這裡。');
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
      panel(
        h('h2', {}, notes.stash ? `庫存（${all.length} 則）` : '待辦備忘'),
        bar,
        !notes.stash && tabs,
        busy && h('p', { class: 'muted' }, busy),
        body,
      ),
    ];
  }

  // 專注訓練 is its own page (focus/): going to this tab opens it.
  function focus() {
    const url = 'focus/index.html';
    setTimeout(() => location.assign(url), 0);
    return [
      panel(
        h('h2', {}, '🎯 專注訓練'),
        h('p', { class: 'muted' }, '正在打開專注訓練…'),
        h('a', { class: 'btn3d', href: url }, '打開專注訓練'),
      ),
    ];
  }

  // 行事曆・待辦: one page, two halves.
  function records() {
    const tabs = h('div', { class: 'sec-layouts rec-tabs', role: 'group', 'aria-label': '切換' },
      [['calendar', '📅 行事曆'], ['notes', '📝 待辦備忘']].map(([k, name]) =>
        h('button', { type: 'button', class: k === view ? 'on' : '', 'aria-pressed': String(k === view), onclick: () => ((view = k), ctx.render()) }, name)));
    return [tabs, ...(view === 'calendar' ? calendar() : notesView())];
  }

  const memory = memoryView(ctx, back);
  const evRows = eventRows(ctx, (e) => addOne(e));
  const inbox = inboxView(ctx, null);
  const clean = (f) => () => f().filter(Boolean);
  return { settings: clean(settings), inSub: () => sub !== null, home: () => (sub = null), records: clean(records), inbox: clean(() => inbox()), focus: clean(focus) };
}

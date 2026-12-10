// 行事曆's 行程: each row shows 時間 (開始–結束), 名稱, 地點, 來源 and 備註; a long press (or a
// right click) opens a sheet to edit 名稱・日期・時間・地點・備註 or delete it. 來源 is read-only.
const SOURCE = { self: '👤 自己', group: '👥 ', friend: '🔗 ', google: '📅 Google' };
export const sourceText = (e) =>
  e.source_kind === 'google' ? SOURCE.google : e.source_kind === 'group' || e.source_kind === 'friend' ? SOURCE[e.source_kind] + (e.source_name || '') : SOURCE.self;

export function eventRows(ctx, addOne) {
  const { h, api } = ctx;

  // Google 行事曆的行程: read-only here, changed in Google.
  function googleNote(e) {
    if (document.querySelector('.ev-sheet')) return;
    const ok = h('button', { class: 'btn3d', type: 'button' }, '知道了');
    const dlg = h('dialog', { class: 'sec-sheet ev-sheet', 'aria-label': 'Google 行程' },
      h('h2', {}, '📅 Google 行事曆的行程'),
      h('p', { class: 'muted' }, `「${e.title}」是從 Google 行事曆讀進來的，請到 Google 行事曆修改或刪除，大約一小時內會同步過來。`),
      ok);
    ok.onclick = () => dlg.close();
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }

  function sheet(e) {
    if (e.source_kind === 'google') return googleNote(e);
    if (document.querySelector('.ev-sheet')) return;
    const me = ctx.me();
    const field = (label, el) => h('label', { class: 'sec-field' }, label, el);
    const input = (id, value, attrs = {}) => h('input', { id, value: value ?? '', ...attrs });
    const title = input('ev-title', e.title, { maxlength: '80' });
    const day = input('ev-day', e.day, { type: 'date' });
    const time = input('ev-time', e.time, { type: 'time' });
    const end = input('ev-end', e.end_time, { type: 'time' });
    const place = input('ev-place', e.location, { maxlength: '60', placeholder: '例如：台大醫院' });
    const note = h('textarea', { id: 'ev-note', maxlength: '300', rows: '3', placeholder: '想補充的事' });
    note.value = e.note ?? '';
    const msg = h('p', { class: 'error', role: 'status' });
    const btn = (text, cls) => h('button', { class: `btn3d ${cls}`, type: 'button' }, text);
    const save = btn('儲存', '');
    const del = btn('刪除行程', 'danger');
    const close = btn('取消', 'ghost');
    const dlg = h('dialog', { class: 'sec-sheet ev-sheet', 'aria-label': '修改行程' },
      h('h2', {}, '✏️ 修改行程'),
      h('p', { class: 'ev-src' }, '來源：', h('b', {}, sourceText(e))),
      field('名稱', title),
      field('日期', day),
      h('div', { class: 'ev-two' }, field('開始', time), field('結束（可不填）', end)),
      field('📍 地點', place),
      field('📝 備註', note),
      msg,
      h('div', { class: 'sec-acts' }, close, save),
      del);
    const done = () => (dlg.close(), dlg.remove());
    const busy = (on) => [save, del].forEach((b) => (b.disabled = on));
    close.addEventListener('click', done);
    dlg.addEventListener('cancel', () => dlg.remove());
    save.addEventListener('click', async () => {
      if (end.value && !time.value) return (msg.textContent = '有結束時間時，請填開始時間');
      busy(true);
      msg.textContent = '';
      try {
        const r = await api('sec_event_save', { id: e.id, title: title.value, day: day.value, time: time.value, end_time: end.value, location: place.value, note: note.value });
        Object.assign(e, r.event);
        me.events.sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
        done();
        ctx.render();
      } catch (err) {
        msg.textContent = '⚠️ ' + err.message;
        busy(false);
      }
    });
    del.addEventListener('click', async () => {
      if (!confirm(`確定刪除「${e.title}」？`)) return;
      busy(true);
      try {
        await api('sec_event_delete', { id: e.id });
        me.events.splice(me.events.indexOf(e), 1);
        done();
        ctx.render();
      } catch (err) {
        msg.textContent = '⚠️ ' + err.message;
        busy(false);
      }
    });
    document.body.append(dlg);
    dlg.showModal();
  }

  // A long press (600ms) or a right click opens the sheet.
  function hold(el, e) {
    let t = 0;
    const stop = () => clearTimeout(t);
    el.addEventListener('contextmenu', (ev) => (ev.preventDefault(), stop(), sheet(e)));
    el.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('button')) return;
      stop();
      t = setTimeout(() => sheet(e), 600);
    });
    for (const n of ['pointerup', 'pointerleave', 'pointercancel', 'pointermove']) el.addEventListener(n, n === 'pointermove' ? (ev) => (Math.abs(ev.movementY) > 4 || Math.abs(ev.movementX) > 4) && stop() : stop);
    el.addEventListener('keydown', (ev) => ev.key === 'Enter' && ev.target === el && sheet(e));
    return el;
  }

  return function rows(list, me) {
    return list.map((e) => {
      const meta = [
        e.location && h('span', {}, `📍${e.location}`),
        e.source_kind && e.source_kind !== 'self' && h('span', { class: `ev-tag ${e.source_kind}` }, sourceText(e)),
      ].filter(Boolean);
      return hold(
        h('div', { class: 'cal-event s-hold', tabindex: '0', 'aria-label': `${e.title}，長按修改` },
          h('time', {}, e.time || '整天', e.time && e.end_time ? h('small', {}, `–${e.end_time}`) : null),
          h('div', { class: 'ev-main' },
            h('b', {}, e.title),
            meta.length ? h('small', { class: 'ev-meta' }, ...meta) : null,
            e.note ? h('small', { class: 'ev-note' }, `📝 ${e.note}`) : null),
          me.paid && e.id && e.source_kind !== 'google' ? h('button', { class: 'cal-add', type: 'button', 'aria-label': `把「${e.title}」加入手機行事曆`, onclick: () => addOne(e) }, '加入') : null),
        e,
      );
    });
  };
}

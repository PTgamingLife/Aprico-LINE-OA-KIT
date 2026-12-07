// 待辦備忘: a long press (or a right click) on a note opens a sheet to edit 內容 and 類型
// (待辦 / 備忘 / 提醒 + 時間, or 行程 on a date — it then moves to 行事曆), or to put it in 庫存 / take it back.
const KINDS = [['todo', '待辦'], ['memo', '備忘'], ['remind', '提醒'], ['event', '改成行程']];
const twToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

export function noteSheet(ctx, n, { stash, onSaved, onHold }) {
  const { h, api } = ctx;
  if (document.querySelector('.note-sheet')) return;
  let kind = n.kind;
  const field = (label, el) => h('label', { class: 'sec-field' }, label, el);
  const title = h('input', { id: 'note-title', value: n.title ?? '', maxlength: '80' });
  const time = h('input', { id: 'note-time', type: 'time', value: n.kind === 'remind' ? n.time ?? '' : '' });
  const day = h('input', { id: 'note-day', type: 'date', value: twToday() });
  const evTime = h('input', { id: 'note-evtime', type: 'time' });
  const remindRow = field('⏰ 每天提醒時間', time);
  const eventRow = h('div', { class: 'ev-two' }, field('📅 日期', day), field('時間（可不填）', evTime));
  const kinds = h('div', { class: 'note-kinds', role: 'radiogroup', 'aria-label': '類型' });
  const msg = h('p', { class: 'error', role: 'status' });
  const btn = (text, cls) => h('button', { class: `btn3d ${cls}`, type: 'button' }, text);
  const save = btn('儲存', '');
  const close = btn('取消', 'ghost');
  const move = btn(stash ? '從庫存拿回來' : '收進庫存', 'ghost');
  const paint = () => {
    kinds.replaceChildren(...KINDS.map(([k, name]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === kind), class: k === kind ? 'on' : '', onclick: () => ((kind = k), paint()) }, name)));
    remindRow.style.display = kind === 'remind' ? '' : 'none'; // .sec-field is a grid: `hidden` would not hide it
    eventRow.style.display = kind === 'event' ? '' : 'none';
  };
  paint();
  const dlg = h('dialog', { class: 'sec-sheet note-sheet', 'aria-label': '修改紀錄' },
    h('h2', {}, '✏️ 修改紀錄'), field('內容', title), h('div', { class: 'sec-field' }, '類型', kinds), remindRow, eventRow, msg,
    h('div', { class: 'sec-acts' }, close, save), move);
  const done = () => (dlg.close(), dlg.remove());
  const busy = (on) => [save, move].forEach((b) => (b.disabled = on));
  close.addEventListener('click', done);
  dlg.addEventListener('cancel', () => dlg.remove());
  save.addEventListener('click', async () => {
    busy(true);
    msg.textContent = '';
    try {
      const r = await api('sec_note_save', { id: n.id, title: title.value, kind, time: kind === 'remind' ? time.value : evTime.value, day: day.value });
      done();
      onSaved(r.note);
    } catch (err) {
      msg.textContent = '⚠️ ' + err.message;
      busy(false);
    }
  });
  move.addEventListener('click', () => (done(), onHold()));
  document.body.append(dlg);
  dlg.showModal();
}

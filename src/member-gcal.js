// 行事曆 → 📥 讀入 Google 行事曆 (members): paste the calendar's private iCal address once; the
// secretary reads it every hour into read-only 行程 (標「📅 Google」). The address is a key: the
// page only ever sees it masked.
const GCAL_HELP = [
  '用電腦打開 Google 日曆（calendar.google.com）',
  '左邊「我的日曆」→ 你的日曆旁「⋮」→「設定和共用」',
  '往下找到「iCal 格式的私密網址」，按複製',
  '貼到下面的框，按「開始讀入」',
];

let gcal_state; // undefined until asked; kept across re-renders of the page

export function gcalPanel(ctx, me) {
  const { h, panel, api } = ctx;
  const head = h('h2', {}, '📥 讀入 Google 行事曆');
  if (!me.paid) return panel(head, h('p', { class: 'muted' }, '會員可以把 Google 行事曆的行程讀進來，整理、提醒和專注訓練都會用到。'));
  const box = h('div', { class: 'gcal' });
  const note = h('p', { class: 'error', role: 'status' });
  const when = (t) => {
    if (!t || t.startsWith('1970')) return '還沒讀過';
    const d = new Date(Date.parse(t) + 8 * 3600000).toISOString();
    return `${d.slice(5, 10).replace('-', '/')} ${d.slice(11, 16)}`;
  };
  const btn = (label, cls, fn) => h('button', { class: `btn3d ${cls}`, type: 'button', onclick: fn }, label);
  async function call(action, extra, busy) {
    note.textContent = '';
    box.replaceChildren(h('p', { class: 'muted' }, busy));
    try {
      const r = await api(action, extra);
      gcal_state = r.gcal;
      if (action === 'sec_gcal_get') return show(r.gcal);
      // New 行程: reload the page's data so the 行事曆 shows them.
      Object.assign(ctx.me(), await api('sec_status'));
      ctx.render(r.warn ? `⚠️ ${r.warn}` : '');
    } catch (e) {
      note.textContent = e.message;
      show(gcal_state ?? null);
    }
  }
  function show(g) {
    if (!g) {
      const url = h('input', { id: 'gcal-url', type: 'url', inputmode: 'url', placeholder: 'https://calendar.google.com/calendar/ical/…/basic.ics', autocomplete: 'off' });
      box.replaceChildren(
        h('ol', { class: 'gcal-steps' }, ...GCAL_HELP.map((s) => h('li', {}, s))),
        h('label', { class: 'sec-field' }, 'iCal 格式的私密網址', url),
        btn('開始讀入', '', () => (url.value.trim() ? call('sec_gcal_set', { url: url.value.trim() }, '讀取 Google 行事曆中…') : (note.textContent = '請先貼上網址'))),
      );
      return;
    }
    box.replaceChildren(
      h('p', {}, `✓ 已連結，目前讀入 ${g.count} 筆行程`),
      h('p', { class: 'muted' }, `上次同步：${when(g.syncedAt)}（每小時自動同步）`),
      ...(g.error ? [h('p', { class: 'error' }, g.error)] : []),
      h('div', { class: 'sec-acts' },
        btn('立即同步', '', () => call('sec_gcal_sync', {}, '同步中…')),
        btn('取消讀入', 'ghost', () => confirm('取消後，從 Google 讀進來的行程會從秘書移除（Google 上的不受影響）。確定嗎？') && call('sec_gcal_set', { url: '' }, '取消中…'))),
    );
  }
  if (gcal_state !== undefined) show(gcal_state);
  else box.append(btn('設定 Google 行事曆', '', () => call('sec_gcal_get', {}, '讀取設定…')));
  return panel(
    head,
    h('p', { class: 'muted' }, 'Google 行事曆的行程會每小時讀進來，標「📅 Google」。只能在 Google 修改，秘書這邊不會改動 Google。這個網址等於鑰匙，請不要給別人。'),
    box,
    note,
  );
}

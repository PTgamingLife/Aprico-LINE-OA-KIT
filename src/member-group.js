// 會員中心 → 👥 群組: the LINE groups bound with 「皮可 加入」. For each: what 皮可 collects
// (行事曆, 待辦備忘, 自訂整理 such as 統計便當, AI 回覆), keep messages 7 days instead of 24
// hours, the latest 整理結果, and 解除. Found 行程・待辦 wait in 訊息通知 to be agreed.
const when = (iso) => {
  const d = new Date(Date.parse(iso) + 8 * 3600 * 1000).toISOString();
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${d.slice(11, 16)}`;
};

export function groupView(ctx) {
  const { h, panel, api } = ctx;
  let list = null;
  let busy = '';
  let note = '';

  async function run(action, extra = {}, after = '') {
    busy = action === 'sec_groups' ? '讀取中…' : '處理中…';
    ctx.render();
    try {
      list = (await api(action, extra)).groups;
      busy = '';
      note = after;
    } catch (e) {
      busy = '';
      note = '⚠️ ' + e.message;
    }
    ctx.render();
  }
  const toggle = (id, label, on, hint) => {
    const box = h('input', { id, type: 'checkbox', class: 'sec-switch', ...(on ? { checked: '' } : {}) });
    return { box, row: h('label', { class: 'sec-toggle grp-toggle', for: id }, box, h('span', {}, label, hint ? h('small', {}, hint) : null)) };
  };

  function card(g) {
    const id = (k) => `grp-${g.id}-${k}`;
    const cal = toggle(id('cal'), '📅 行事曆', g.calendar, '群組裡說到的行程');
    const todo = toggle(id('todo'), '📝 待辦備忘', g.todo, '交辦給你的事、要記的資訊');
    const ai = toggle(id('ai'), '💬 AI 回覆', g.ai, '「皮可…」在群組回答，每次算 1 則');
    const keep = toggle(id('keep'), '🗄️ 訊息保存 7 天', g.keep7, '預設只保存 24 小時');
    const leftclear = toggle(id('left'), '🚪 有人退群就清掉他的訊息', g.leftclear !== false, '只清你這份');
    const tally = h('input', { id: id('tally'), value: g.tally, maxlength: '60', placeholder: '例如：統計便當和飲料' });
    const save = h('button', { class: 'btn3d', type: 'button', onclick: () =>
      run('sec_group_save', { id: g.id, calendar: cal.box.checked, todo: todo.box.checked, ai: ai.box.checked, keep7: keep.box.checked, leftclear: leftclear.box.checked, tally: tally.value }, `✅ 「${g.name}」已儲存`) }, '儲存設定');
    const leave = h('button', { class: 'ib-x', type: 'button', 'aria-label': `解除「${g.name}」`, onclick: () =>
      confirm(`確定不再整理「${g.name}」？`) && run('sec_group_leave', { id: g.id }, '已解除') }, '解除');
    return panel(
      h('div', { class: 'grp-head' }, h('h2', {}, `👥 ${g.name}`), leave),
      !g.active && h('p', { class: 'error' }, 'Aprico 已經不在這個群組了，把它加回群組就會繼續整理。'),
      h('p', { class: 'muted grp-when' }, `上次整理：${when(g.digestedAt)}・之後跟著你的整理時間，或在群組說「皮可 整理」`),
      h('h3', { class: 'sec-sub' }, '要幫你收集什麼'),
      cal.row,
      todo.row,
      h('label', { class: 'sec-field', for: id('tally') }, '🧮 自訂整理（可不填）', tally),
      ai.row,
      keep.row,
      leftclear.row,
      save,
      g.notes.length
        ? h('div', { class: 'grp-notes' },
            h('h3', { class: 'sec-sub' }, '整理結果'),
            g.notes.map((n, i) => h('details', { class: 'grp-note', ...(i === 0 ? { open: '' } : {}) }, h('summary', {}, h('b', {}, n.title), h('small', {}, when(n.at))), h('p', {}, n.body))))
        : null,
    );
  }

  const groups = function groups() {
    const me = ctx.me();
    if (!list && !busy) run('sec_groups');
    const intro = panel(
      h('h2', {}, '👥 群組秘書'),
      h('ol', { class: 'grp-steps' },
        h('li', {}, '把「Aprico AI 秘書」邀請進 LINE 群組'),
        h('li', {}, '在群組裡說「皮可 加入」'),
        h('li', {}, '回到這裡選要收集什麼')),
      h('p', { class: 'muted' }, '皮可不會在群組推播。找到的行程和待辦會放進你的「訊息通知」，同意了才會加進你的秘書；有開才會分析，沒開的不花你的次數。'),
      !me.paid && h('p', { class: 'error' }, '群組秘書是會員期間限定的功能。'),
      (busy || note) && h('p', { class: note.startsWith('⚠️') ? 'error' : 'muted', role: 'status' }, busy || note),
    );
    if (!list) return [intro];
    return [intro, ...(list.length ? list.map(card) : [panel(h('p', { class: 'muted' }, '還沒有加入任何群組。'))])];
  };
  groups.reset = () => ((list = null), (busy = ''), (note = ''));
  return groups;
}

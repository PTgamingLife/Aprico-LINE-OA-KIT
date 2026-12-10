// 收到的訊息 (members only): 串接 with other members by 會員碼 (they agree, then both ways), what
// linked friends sent through 皮可 — each 同意 (it becomes your own 行程・待辦・備忘) or 拒絕 —
// and the answers to what you sent.
const KIND = { event: '行程', todo: '待辦', memo: '備忘' };
const STATE = { pending: '等待中', accepted: '已同意', declined: '已拒絕', expired: '已過期' };
const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');

export function inboxView(ctx, back) {
  const { h, panel, api } = ctx;
  let data = null; // { received, sent, invites }
  let links = null;
  let busy = '';
  let note = '';

  async function run(action, extra = {}, after = '') {
    busy = '處理中…';
    ctx.render();
    try {
      const r = await api(action, extra);
      if (r.links) links = r.links;
      if (r.received) data = r;
      note = after;
      busy = '';
    } catch (e) {
      busy = '';
      note = '⚠️ ' + e.message;
    }
    ctx.render();
  }
  async function load() {
    busy = '讀取中…';
    ctx.render();
    try {
      [data, { links }] = await Promise.all([api('sec_inbox'), api('sec_links')]);
      busy = '';
    } catch (e) {
      busy = e.message;
    }
    ctx.render();
  }
  const btn = (text, cls, onclick, label) => h('button', { class: `btn3d ${cls}`, type: 'button', onclick, ...(label ? { 'aria-label': label } : {}) }, text);
  const when = (r) => [md(r.day), r.time && r.end ? `${r.time}–${r.end}` : r.time, r.place && `📍${r.place}`].filter(Boolean).join(' ');
  const line = (r) => h('div', { class: 'ib-line' }, h('b', { class: `s-kind ${r.kind}` }, KIND[r.kind]), h('span', {}, r.title), when(r) ? h('small', {}, when(r)) : null);

  function received(me) {
    const waiting = data.received.filter((r) => r.status === 'pending');
    const done = data.received.filter((r) => r.status !== 'pending').slice(0, 10);
    const groups = [...new Set(waiting.map((r) => r.who))];
    return panel(
      h('h2', {}, `📥 收到的訊息${waiting.length ? `（${waiting.length}）` : ''}`),
      waiting.length > 1 && btn('全部同意', '', () => run('sec_inbox_decide', { ids: waiting.map((r) => r.id), accept: true }, `✅ 已加入 ${waiting.length} 筆`)),
      !waiting.length && h('p', { class: 'muted' }, '目前沒有等你同意的訊息。'),
      groups.map((who) =>
        h('div', { class: 'ib-group' },
          h('h3', {}, `${who} 傳來`),
          waiting.filter((r) => r.who === who).map((r) =>
            h('div', { class: 'ib-item' }, line(r),
              h('div', { class: 'ib-acts' },
                btn('拒絕', 'ghost', () => run('sec_inbox_decide', { ids: [r.id], accept: false }, '已拒絕'), `拒絕：${r.title}`),
                btn('同意', '', () => run('sec_inbox_decide', { ids: [r.id], accept: true }, `✅ 已加入${r.kind === 'event' ? '行事曆' : '待辦備忘'}`), `同意：${r.title}`)))))),
      done.length ? h('details', { class: 'ib-old' }, h('summary', {}, '處理過的'), done.map((r) => h('div', { class: 'ib-item done' }, line(r), h('em', { class: `ib-st ${r.status}` }, `${r.who}・${STATE[r.status]}`)))) : null,
    );
  }
  function sent() {
    if (!data.sent.length) return null;
    return panel(
      h('h2', {}, '📨 我傳出的'),
      data.sent.slice(0, 30).map((r) =>
        h('div', { class: 'ib-item done' }, line(r), h('em', { class: `ib-st ${r.status}` }, `給${r.who}・${STATE[r.status]}`, r.news ? h('i', { class: 'ib-new' }, '新') : null))),
    );
  }
  // 串接連結: share to LINE (5 minutes, any number of friends), stop it any time.
  let shared = null; // { token, expiresAt } of the link made on this page
  const inviteUrl = (t) => `https://liff.line.me/${ctx.liffId}/member.html?tab=inbox&invite=${t}`;
  const hhmm = (iso) => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(11, 16);
  async function shareLink(me) {
    busy = '產生連結…';
    ctx.render();
    try {
      shared = (await api('sec_invite_make')).invite;
      const url = inviteUrl(shared.token);
      const text = `邀你跟我串接 Aprico AI 秘書，串接後可以互傳行程、待辦和備忘。5 分鐘內點開：${url}`;
      const card = {
        type: 'flex',
        altText: 'Aprico 秘書串接邀請',
        contents: {
          type: 'bubble',
          body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
            { type: 'text', text: '🔗 Aprico 秘書串接邀請', weight: 'bold', size: 'md' },
            { type: 'text', text: '串接後可以透過皮可互傳行程、待辦和備忘。連結 5 分鐘內有效。', size: 'sm', color: '#666666', wrap: true },
          ] },
          footer: { type: 'box', layout: 'vertical', contents: [{ type: 'button', style: 'primary', action: { type: 'uri', label: '點我串接', uri: url } }] },
        },
      };
      busy = '';
      if (window.liff?.isApiAvailable?.('shareTargetPicker')) {
        const r = await window.liff.shareTargetPicker([card]);
        note = r ? `✅ 已分享，${hhmm(shared.expiresAt)} 前有效` : '還沒分享出去，可以再按一次分享。';
      } else {
        await navigator.clipboard.writeText(text).catch(() => {});
        note = `已複製邀請連結，貼給朋友就好（${hhmm(shared.expiresAt)} 前有效）`;
      }
    } catch (e) {
      busy = '';
      note = '⚠️ ' + e.message;
    }
    ctx.render();
  }
  function shareBox(me) {
    if (!me.paid) return null;
    const live = shared && Date.parse(shared.expiresAt) > Date.now();
    return h('div', { class: 'ib-share' },
      btn('📤 分享串接連結', '', () => shareLink(me)),
      live
        ? h('p', { class: 'muted' }, `連結 ${hhmm(shared.expiresAt)} 前有效，可以給多位朋友。`, ' ',
            h('button', { class: 'ib-x', type: 'button', onclick: () => ((shared = null), run('sec_invite_stop', {}, '已停用連結，朋友點了也不會串接')) }, '停用連結'))
        : h('p', { class: 'muted' }, '分享到 LINE 給朋友，對方 5 分鐘內點開並同意，就會馬上串接。'));
  }
  // Opened from a friend's 串接連結.
  function invitePanel(me) {
    const inv = ctx.invite;
    if (!inv || inv.done || !me.paid) return null;
    if (inv.linked) return panel(h('p', {}, `✅ 你和 ${inv.from} 已經串接了。`));
    const name = h('input', { id: 'ib-inv-link', value: inv.from || '', maxlength: '12', 'aria-label': '幫對方取的名字' });
    return panel(
      h('h2', {}, '🔗 串接邀請'),
      h('p', {}, h('b', {}, inv.from), ' 邀你串接 Aprico 秘書。同意後，你們可以透過皮可互傳行程、待辦和備忘。'),
      h('label', { class: 'sec-field', for: 'ib-inv-link' }, '幫他取個名字（跟皮可說時用）', name),
      h('div', { class: 'ib-acts' },
        btn('不用了', 'ghost', () => ((inv.done = true), ctx.render())),
        btn('同意串接', '', async () => {
          await run('sec_invite_accept', { token: inv.token, nickname: name.value }, `✅ 已和 ${name.value || inv.from} 串接好了`);
          if (!note.startsWith('⚠️')) ((inv.done = true), (links = (await api('sec_links')).links), ctx.render());
        })),
    );
  }
  function linkPanel(me) {
    const code = h('input', { id: 'ib-code', placeholder: 'APR-XXXX', autocomplete: 'off', maxlength: '16' });
    const nick = h('input', { id: 'ib-nick', placeholder: '例如：小張', maxlength: '12' });
    const add = btn('送出串接邀請', '', () => run('sec_link_add', { code: code.value, nickname: nick.value }, '✅ 已送出，對方同意後就能互傳'));
    const invites = links.filter((l) => l.status === 'received');
    const rest = links.filter((l) => l.status !== 'received');
    return panel(
      h('h2', {}, '🔗 我的串接'),
      h('p', { class: 'muted' }, '分享串接連結給朋友，或用會員碼（' + me.refCode + '）互相邀請；串接後雙方都能透過皮可互傳行程、待辦和備忘。串接不算推薦。'),
      invites.map((l) => {
        const name = h('input', { id: `ib-inv-${l.id}`, value: l.theirName || '', maxlength: '12', 'aria-label': '幫對方取的名字' });
        return h('div', { class: 'ib-invite' },
          h('p', {}, h('b', {}, l.theirName || '一位會員'), ' 想跟你串接'),
          h('label', { class: 'sec-field', for: `ib-inv-${l.id}` }, '幫他取個名字（跟皮可說時用）', name),
          h('div', { class: 'ib-acts' },
            btn('拒絕', 'ghost', () => run('sec_link_remove', { id: l.id }, '已拒絕')),
            btn('同意串接', '', () => run('sec_link_accept', { id: l.id, nickname: name.value }, '✅ 串接好了'))));
      }),
      shareBox(me),
      rest.length
        ? h('ul', { class: 'ib-links' }, rest.map((l) =>
            h('li', {}, h('b', {}, l.name), h('small', {}, l.status === 'active' ? '已串接' : '等對方同意'),
              h('button', { class: 'ib-x', type: 'button', 'aria-label': `解除和${l.name}的串接`, onclick: () => confirm(`確定解除和「${l.name}」的串接？`) && run('sec_link_remove', { id: l.id }, '已解除') }, '解除'))))
        : h('p', { class: 'muted' }, '還沒有串接任何人。'),
      me.paid
        ? h('div', { class: 'ib-add' }, h('label', { class: 'sec-field', for: 'ib-code' }, '朋友的會員碼', code), h('label', { class: 'sec-field', for: 'ib-nick' }, '幫他取個名字', nick), add)
        : h('p', { class: 'muted' }, '串接和互傳是會員期間限定的功能。'),
    );
  }

  const inbox = function inbox() {
    if (!data && !busy) load();
    if (!data || !links) return [back?.(), panel(h('p', { class: busy === '讀取中…' ? 'muted' : 'error' }, busy || '讀取中…'))];
    const me = ctx.me();
    return [
      back?.(),
      panel(
        h('h2', {}, '跟朋友互傳'),
        h('p', { class: 'muted' }, '說「皮可」之後，可以說「把 12/19 的行程傳給小張」「跟小明說幫我買個雞腿便當」。對方同意後，才會加進他的秘書。群組整理出來的行程和待辦也會出現在這裡。'),
        (busy || note) && h('p', { class: note.startsWith('⚠️') ? 'error' : 'muted', role: 'status' }, busy || note),
      ),
      invitePanel(me),
      received(me),
      sent(),
      linkPanel(me),
    ];
  };
  inbox.reset = () => ((data = null), (links = null), (busy = ''), (note = ''));
  return inbox;
}

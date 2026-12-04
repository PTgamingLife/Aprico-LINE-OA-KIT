// 皮可記得的事: what 皮可 learned while chatting, drawn as a 3-layer 知識星圖 —
// 類別 (fixed nine) → 主題 (named by 皮可) → 重點 (one fact each). A star's size and glow grow
// with how often it came up. Tap a 類別 to fly in; tap a 重點 or 主題 to read or forget it.
// A plain list shows the same three layers.
const NS = 'http://www.w3.org/2000/svg';
export const MEMORY_COLORS = {
  工作: '#7c8cf0', 學習: '#5fbfa8', 家庭: '#f0b060', 健康: '#f09ab4', 興趣: '#a78bfa',
  心情: '#f6c453', 目標: '#5866d6', 人際: '#4fb3d9', 生活: '#9aa0c3',
};
const CATS = Object.keys(MEMORY_COLORS);
const W = 360;
const C = W / 2;
const at = (r, i, n, turn = -Math.PI / 2) => [C + r * Math.cos(turn + (2 * Math.PI * i) / n), C + r * Math.sin(turn + (2 * Math.PI * i) / n)];
const size = (weight, base, max) => Math.min(max, base + Math.sqrt(weight) * 2.2);

/** Group the facts: 類別 → 主題 → 重點 (heaviest first). */
export function starTree(list) {
  const tree = CATS.map((name) => ({ name, weight: 0, topics: [] }));
  for (const m of list) {
    const cat = tree.find((c) => c.name === m.category);
    if (!cat) continue;
    let topic = cat.topics.find((t) => t.name === m.topic);
    if (!topic) cat.topics.push((topic = { name: m.topic, weight: 0, facts: [] }));
    topic.facts.push(m);
    topic.weight += m.weight ?? 1;
    cat.weight += m.weight ?? 1;
  }
  for (const c of tree) {
    c.topics.sort((a, b) => b.weight - a.weight);
    c.topics.forEach((t) => t.facts.sort((a, b) => (b.weight ?? 1) - (a.weight ?? 1)));
  }
  return tree;
}

export function memoryView(ctx, back) {
  const { h, panel, api } = ctx;
  let list = null;
  let busy = '';
  let open = null; // the 類別 flown into
  let mode = 'map';

  async function load(action = 'sec_memories', extra = {}) {
    busy = '讀取中…';
    ctx.render();
    try {
      list = (await api(action, extra)).memories;
      busy = '';
    } catch (e) {
      busy = e.message;
    }
    ctx.render();
  }
  const s = (tag, attrs = {}, ...kids) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v);
    for (const k of kids.flat()) if (k != null && k !== false) el.append(k);
    return el;
  };
  // A tappable star: Enter / Space work too.
  const star = (x, y, r, color, label, onTap, glow = 0) => {
    const g = s('g', { class: 'mem-star', role: 'button', tabindex: '0', 'aria-label': label },
      glow ? s('circle', { cx: x, cy: y, r: r + 4 + glow, fill: color, opacity: '0.18' }) : null,
      s('circle', { cx: x, cy: y, r, fill: color }),
      s('circle', { cx: x - r / 3, cy: y - r / 3, r: Math.max(1.2, r / 4), fill: '#fff', opacity: '0.7' }));
    g.addEventListener('click', onTap);
    g.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onTap()));
    return g;
  };
  const text = (x, y, t, cls = 'mem-label') => s('text', { x, y, class: cls, 'text-anchor': 'middle' }, t);
  const line = (a, b, faint) => s('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: faint ? 'mem-line faint' : 'mem-line' });

  function dialog(title, kids, actions) {
    const close = h('button', { class: 'btn3d ghost', type: 'button' }, '關閉');
    const dlg = h('dialog', { class: 'sec-sheet', 'aria-label': title }, h('h2', {}, title), ...kids, h('div', { class: 'sec-acts' }, close, ...actions));
    const done = () => (dlg.close(), dlg.remove());
    close.addEventListener('click', done);
    dlg.addEventListener('cancel', () => dlg.remove());
    dlg.addEventListener('click', (e) => e.target === dlg && done());
    for (const a of actions) a.addEventListener('click', done);
    document.body.append(dlg);
    dlg.showModal();
  }
  const forget = (label, extra) => {
    const b = h('button', { class: 'btn3d danger', type: 'button' }, label);
    b.addEventListener('click', () => load('sec_forget', extra));
    return b;
  };
  const factSheet = (cat, m) =>
    dialog(`${cat}・${m.topic}`, [h('p', { class: 'mem-fact' }, m.fact), h('p', { class: 'muted' }, `皮可聽你提過 ${m.weight ?? 1} 次。`)], [forget('忘記這件事', { id: m.id })]);
  const topicSheet = (cat, t) =>
    dialog(`${cat}・${t.name}`, [h('ul', { class: 'mem-ul' }, t.facts.map((m) => h('li', {}, m.fact)))], [forget('忘記整個主題', { category: cat, topic: t.name })]);

  // Layer 1: 皮可 in the middle, the nine 類別 around, each with its 主題 as small dots.
  function sky(tree) {
    const svg = s('svg', { viewBox: `0 0 ${W} ${W}`, class: 'mem-sky', role: 'group', 'aria-label': '知識星圖' });
    tree.forEach((c, i) => {
      const p = at(118, i, tree.length);
      svg.append(line([C, C], p, !c.weight));
      c.topics.slice(0, 8).forEach((t, j, all) => {
        const q = [p[0] + 26 * Math.cos((2 * Math.PI * j) / all.length), p[1] + 26 * Math.sin((2 * Math.PI * j) / all.length)];
        svg.append(line(p, q, true), s('circle', { cx: q[0], cy: q[1], r: size(t.weight, 2, 5), fill: MEMORY_COLORS[c.name], opacity: '0.75' }));
      });
    });
    tree.forEach((c, i) => {
      const [x, y] = at(118, i, tree.length);
      const tap = () => ((open = c.name), ctx.render());
      svg.append(
        c.weight ? star(x, y, size(c.weight, 9, 18), MEMORY_COLORS[c.name], `${c.name}，${c.topics.length} 個主題`, tap, Math.min(8, c.weight)) : s('circle', { cx: x, cy: y, r: 6, fill: '#d9dcf5' }),
        text(x, y + (c.weight ? size(c.weight, 9, 18) : 6) + 14, c.name, c.weight ? 'mem-label' : 'mem-label dim'),
      );
    });
    svg.append(s('circle', { cx: C, cy: C, r: 26, fill: '#fff', class: 'mem-core' }), text(C, C + 5, '皮可', 'mem-core-t'));
    return svg;
  }
  // Layers 2 and 3: the 類別 in the middle, its 主題 around, each 主題's 重點 fanned outward
  // with a short label (the whole sentence is one tap away).
  const short = (t, n = 6) => (t.length > n ? t.slice(0, n) + '…' : t);
  function constellation(c) {
    const svg = s('svg', { viewBox: `-30 0 ${W + 60} ${W}`, class: 'mem-sky', role: 'group', 'aria-label': `${c.name}的星座` });
    const color = MEMORY_COLORS[c.name];
    const topics = c.topics.slice(0, 8);
    const turn0 = topics.length === 1 ? Math.PI / 2 : -Math.PI / 2;
    const labels = [];
    topics.forEach((t, i) => {
      const a = turn0 + (2 * Math.PI * i) / topics.length;
      const p = [C + 74 * Math.cos(a), C + 74 * Math.sin(a)];
      svg.append(line([C, C], p));
      const facts = t.facts.slice(0, 5);
      const spread = Math.min(1.1, (2 * Math.PI) / topics.length) * 0.8;
      facts.forEach((m, j) => {
        const b = a + (facts.length > 1 ? (j / (facts.length - 1) - 0.5) * spread : 0);
        const r = size(m.weight ?? 1, 3, 7);
        const q = [p[0] + 58 * Math.cos(b), p[1] + 58 * Math.sin(b)];
        const cos = Math.cos(b);
        svg.append(line(p, q, true), star(q[0], q[1], r, color, `重點：${m.fact}`, () => factSheet(c.name, m)));
        labels.push(s('text', { x: q[0] + cos * (r + 4), y: q[1] + 4 + (Math.abs(cos) < 0.4 ? Math.sign(Math.sin(b)) * (r + 8) : 0), class: 'mem-fact-t', 'text-anchor': cos > 0.4 ? 'start' : cos < -0.4 ? 'end' : 'middle' }, short(m.fact)));
      });
      const r = size(t.weight, 6, 12);
      svg.append(star(p[0], p[1], r, color, `主題：${t.name}，${t.facts.length} 個重點`, () => topicSheet(c.name, t), 3));
      // The 主題's name sits on the side toward the middle, clear of its 重點.
      labels.push(s('text', { x: p[0] - Math.cos(a) * 4, y: p[1] - Math.sin(a) * (r + 12) + (Math.sin(a) > 0.3 ? -2 : 4), class: 'mem-label', 'text-anchor': 'middle' }, short(t.name, 8)));
    });
    svg.append(s('circle', { cx: C, cy: C, r: 28, fill: color, class: 'mem-core' }), text(C, C + 5, c.name, 'mem-core-t on'), ...labels);
    return svg;
  }
  function listView(tree) {
    return tree.filter((c) => c.weight).map((c) =>
      h('details', { class: 'mem-cat', style: `--c:${MEMORY_COLORS[c.name]}`, ...(open === c.name ? { open: '' } : {}) },
        h('summary', {}, h('b', {}, c.name), h('small', {}, `${c.topics.length} 個主題`)),
        c.topics.map((t) =>
          h('div', { class: 'mem-topic' },
            h('button', { class: 'mem-tname', type: 'button', onclick: () => topicSheet(c.name, t) }, t.name),
            h('ul', { class: 'mem-ul' }, t.facts.map((m) => h('li', {}, h('button', { class: 'mem-fbtn', type: 'button', onclick: () => factSheet(c.name, m) }, m.fact))))))));
  }

  const memory = function memory() {
    if (!list && !busy) load();
    if (!list) return [back(), panel(h('p', { class: busy === '讀取中…' ? 'muted' : 'error' }, busy || '讀取中…'))];
    const tree = starTree(list);
    const cat = open && tree.find((c) => c.name === open && c.weight);
    if (open && !cat) open = null;
    const tabs = h('div', { class: 'sec-layouts mem-tabs', role: 'group', 'aria-label': '顯示方式' },
      [['map', '星圖'], ['list', '列表']].map(([k, name]) =>
        h('button', { type: 'button', 'aria-pressed': String(mode === k), class: mode === k ? 'on' : '', onclick: () => ((mode = k), ctx.render()) }, name)));
    const body = !list.length
      ? h('p', { class: 'mem-empty' }, '✨ 跟皮可聊聊天，這裡會慢慢亮起來')
      : mode === 'list' ? listView(tree)
      : [cat && h('button', { class: 'sec-back', type: 'button', onclick: () => ((open = null), ctx.render()) }, '← 全部星空'), h('div', { class: 'mem-wrap' }, cat ? constellation(cat) : sky(tree))];
    return [
      back(),
      panel(
        h('h2', {}, '💫 皮可記得的事'),
        h('p', { class: 'muted' }, cat ? '點主題看全部重點，點小星星看一件事；不想被記得就按「忘記」。' : '說「皮可」後的 5 分鐘裡聊的事，皮可會記下重點。點一個類別飛進去看看。'),
        busy && h('p', { class: 'muted' }, busy),
        list.length ? tabs : null,
        body,
      ),
    ];
  };
  memory.reset = () => ((list = null), (open = null), (busy = ''));
  return memory;
}

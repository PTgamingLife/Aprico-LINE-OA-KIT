// 會員中心 → 🎬 短影音 (?tab=sv&job=…): voice messages longer than a minute (from LINE or
// uploaded here) become 30–60 s vertical videos. The list, the upload, and the 確認頁: listen,
// fix the words, pick the sentences (30–60 s), choose one of three looks, then 開始製作. The
// finished video also arrives in LINE. The 確認頁 is built once per job so typing, ticking and
// playing are never interrupted by a re-render.
const STYLES = [
  ['neon', '霓虹燈管', '夜牆上的粉紅與青色燈管字'],
  ['whiteboard', '白板手寫', '字一筆一筆寫出來'],
  ['paper', '數據紙感', '米色紙、墨色大字'],
];
const MIN = 30, MAX = 60, REC_MIN = 15;
const STATE = { uploading: '上傳中', transcribing: '整理文字稿中', review: '等你確認', queued: '排隊製作中', rendering: '製作中', done: '✅ 做好了', failed: '⚠️ 失敗' };
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const day = (iso) => {
  const d = new Date(Date.parse(iso) + 8 * 3600 * 1000).toISOString();
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${d.slice(11, 16)}`;
};
const REC_PAGE = './sv-rec.html'; // 看稿錄音
const secs = (s) => Math.max(0, s.end - s.start);

export function svView(ctx, startJob) {
  const { h, panel, api } = ctx;
  let list = null; // { jobs, left, paid }
  let open = /^[0-9a-f-]{36}$/.test(startJob ?? '') ? startJob : null;
  let detail = null; // sv_get result
  let page = null; // the 確認頁 element of `open`
  let busy = '';
  let note = '';
  let timer = 0;
  let asked = false;

  const btn = (text, cls, onclick) => h('button', { class: `btn3d ${cls}`, type: 'button', onclick }, text);
  function poll(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => (open ? loadJob(open, true) : loadList()), ms);
  }
  async function loadList() {
    try {
      list = await api('sv_list');
      if (list.jobs.some((j) => ['uploading', 'transcribing', 'queued', 'rendering'].includes(j.status))) poll(15000);
    } catch (e) {
      note = '⚠️ ' + e.message;
    }
    ctx.render();
  }
  async function loadJob(id, quiet) {
    if (!quiet) ((busy = '讀取中…'), ctx.render());
    try {
      const d = await api('sv_get', { id });
      const changed = !detail || detail.job.id !== id || detail.job.status !== d.job.status;
      detail = d;
      if (changed) page = null;
      busy = '';
      if (['uploading', 'transcribing'].includes(d.job.status)) poll(5000);
      else if (['queued', 'rendering'].includes(d.job.status)) poll(15000);
    } catch (e) {
      busy = '';
      note = '⚠️ ' + e.message;
      open = null;
    }
    ctx.render();
  }
  const back = () => {
    clearTimeout(timer);
    open = null;
    detail = page = null;
    note = '';
    loadList();
  };

  // 上傳: the length is read in the browser first (1–10 minutes), then the file goes straight to storage.
  async function upload(f) {
    if (!f) return;
    note = '';
    busy = '讀取語音長度…';
    ctx.render();
    try {
      const seconds = await new Promise((ok, no) => {
        const a = new Audio();
        a.preload = 'metadata';
        a.onloadedmetadata = () => (URL.revokeObjectURL(a.src), ok(a.duration));
        a.onerror = () => no(new Error('讀不到這個語音檔'));
        a.src = URL.createObjectURL(f);
      });
      if (!(seconds >= 60 && seconds <= 600)) throw new Error(`語音要 1–10 分鐘（這個檔 ${mmss(seconds)}）`);
      if (f.size > 50 * 1024 * 1024) throw new Error('檔案太大（最多 50 MB）');
      const type = f.type === 'audio/x-m4a' || !f.type ? 'audio/m4a' : f.type;
      const r = await api('sv_upload', { seconds, type });
      busy = '上傳中…';
      ctx.render();
      const up = await fetch(r.url, { method: 'PUT', headers: { 'content-type': type, 'x-upsert': 'true' }, body: f });
      if (!up.ok) throw new Error('上傳失敗，請再試一次');
      await api('sv_upload_done', { id: r.id });
      busy = '';
      open = r.id;
      await loadJob(r.id);
    } catch (e) {
      busy = '';
      note = '⚠️ ' + e.message;
      ctx.render();
    }
  }

  // 每月 5 支、整理 5 段語音以外，加購 1 支（LINE Pay，回到這一頁；加購的不會過期，也多 1 段語音整理）。
  function buyButton(price = 19) {
    const b = btn(`加購 1 支 NT$${price}（LINE Pay）`, 'ghost', async () => {
      b.disabled = true;
      try {
        const r = await api('sub_create', { product: 'sv_extra', returnTo: 'member' });
        if (!r.order?.paymentUrl) throw Error('無法建立付款，請稍後再試');
        location.href = r.order.paymentUrl;
      } catch (e) {
        note = '⚠️ ' + e.message;
        b.disabled = false;
        ctx.render();
      }
    });
    return b;
  }

  function listView() {
    if (!list) return [panel(h('p', { class: 'muted' }, '讀取中…'))];
    const file = h('input', { type: 'file', accept: 'audio/*,.m4a,.mp3,.wav', class: 'sv-file', onchange: (e) => upload(e.target.files?.[0]) });
    return [
      list.paid ? panel(
        h('h2', {}, '🎙️ 看稿錄音'),
        h('p', { class: 'muted' }, '貼上稿子，看著字唸，錄完自動跳下一篇。勾選要做的，就能做成短影音。'),
        h('a', { class: 'btn3d', href: REC_PAGE }, '開始看稿錄音'),
      ) : null,
      panel(
        h('h2', {}, '🎬 語音轉短影音'),
        h('p', { class: 'muted' }, '在 LINE 傳超過 1 分鐘的語音，或在這裡上傳語音檔。皮可會挑出 30–60 秒的精華，你確認文字和段落、選一個風格，就會做成直式短影音傳到 LINE。'),
        list.paid
          ? [
              h('label', { class: 'btn3d sv-upload' }, '🎙️ 上傳語音檔（1–10 分鐘）', file),
              h('p', { class: 'muted' }, `本月還可以做 ${list.month} 支` + (list.extra ? `，加購的還有 ${list.extra} 支` : '') + (list.voices != null ? `；語音還可以整理 ${list.voices} 段。` : '。')),
              buyButton(list.price),
            ]
          : h('p', { class: 'muted' }, '這是會員功能，加入會員後就能使用。'),
        busy ? h('p', { class: 'muted' }, busy) : null,
        note ? h('p', { class: 'sv-note' }, note) : null,
      ),
      panel(
        h('h2', {}, '我的短影音'),
        list.jobs.length
          ? h('ul', { class: 'sv-list' }, list.jobs.map((j) =>
              h('li', {}, h('button', { type: 'button', class: 'sv-item', onclick: () => ((open = j.id), (note = ''), loadJob(j.id)) },
                h('b', {}, j.title || ({ line: 'LINE 語音', record: '看稿錄音' }[j.source] ?? '上傳的語音')),
                h('span', { class: `sv-st ${j.status}` }, STATE[j.status] ?? j.status),
                h('small', {}, `${day(j.createdAt)}・${mmss(j.seconds)}`)))))
          : h('p', { class: 'muted' }, '還沒有短影音。'),
      ),
    ];
  }

  // 確認頁
  function reviewPage(d) {
    const own = d.job.source === 'record'; // 看稿錄音：字幕先用稿子，最短 15 秒
    const min = own ? REC_MIN : MIN;
    const segs = d.job.segs.map((s) => ({ ...s, star: !!s.pick }));
    let style = d.job.style || 'whiteboard';
    const audio = h('audio', { controls: '', preload: 'metadata', src: d.audioUrl, class: 'sv-audio' });
    let stopAt = 0;
    audio.addEventListener('timeupdate', () => stopAt && audio.currentTime >= stopAt && (audio.pause(), (stopAt = 0)));
    const bar = h('i', {});
    const count = h('span', {});
    const go = btn('開始製作', '', () => make());
    const meter = h('div', { class: 'sv-meter' }, h('div', { class: 'sv-bar' }, bar), count);
    const total = () => segs.filter((s) => s.pick).reduce((a, s) => a + secs(s), 0);
    function update() {
      const t = total(), ok = t >= min - 0.5 && t <= MAX + 0.5;
      bar.style.width = Math.min(100, (t / MAX) * 100) + '%';
      meter.classList.toggle('bad', !ok);
      count.textContent = `已選 ${Math.round(t)} 秒 / ${own ? '要' : '建議'} ${min}–${MAX} 秒`;
      go.disabled = !ok || d.left <= 0;
      go.textContent = d.month > 0 ? `開始製作（本月剩 ${d.month} 支）` : d.extra > 0 ? `開始製作（用加購的，剩 ${d.extra} 支）` : `這個月的 5 支用完了，可到列表加購`;
    }
    const title = h('input', { id: 'sv-title', value: d.job.title || '', maxlength: '20' });
    const cards = segs.map((s) => {
      const box = h('input', { type: 'checkbox', ...(s.pick ? { checked: '' } : {}), 'aria-label': '放進短影音', onchange: (e) => ((s.pick = e.target.checked), card.classList.toggle('on', s.pick), update()) });
      const text = h('textarea', { rows: '2', maxlength: '200', 'aria-label': '這句的字幕', oninput: (e) => (s.text = e.target.value) });
      text.value = s.text;
      // 唸的和稿子差很多：讓會員選字幕用哪一個。
      const draft = s.text;
      const which = (label, value) => {
        const b = h('button', { type: 'button', class: 'sv-use' + (value === draft ? ' on' : ''), 'aria-pressed': String(value === draft), onclick: () => {
          text.value = s.text = value;
          for (const x of b.parentNode.children) if (x.tagName === 'BUTTON') (x.classList.toggle('on', x === b), x.setAttribute('aria-pressed', String(x === b)));
        } }, label);
        return b;
      };
      const differ = s.heard ? h('div', { class: 'sv-differ' }, h('p', {}, `和稿子不太一樣，聽到的是「${s.heard}」`), which('用稿子', draft), which('用我唸的', s.heard)) : null;
      const card = h('div', { class: 'sv-seg' + (s.pick ? ' on' : '') },
        h('div', { class: 'sv-seg-top' }, box,
          h('button', { type: 'button', class: 'sv-play', onclick: () => ((audio.currentTime = s.start), (stopAt = s.end), audio.play()) }, `▶ ${mmss(s.start)}`),
          h('small', {}, `${secs(s).toFixed(1)} 秒`), s.star && !own ? h('em', { class: 'sv-star' }, '⭐ 精華') : null),
        text, differ);
      return card;
    });
    const styleBtns = STYLES.map(([id, name, hint]) => {
      const b = h('button', { type: 'button', class: 'sv-style' + (id === style ? ' on' : ''), 'aria-pressed': String(id === style), onclick: () => {
        style = id;
        styleBtns.forEach((x) => (x.classList.toggle('on', x === b), x.setAttribute('aria-pressed', String(x === b))));
      } }, h('img', { src: `./sv/${id}.jpg`, alt: '' }), h('b', {}, name), h('small', {}, hint));
      return b;
    });
    const msg = h('p', { class: 'sv-note' });
    async function make() {
      go.disabled = true;
      msg.textContent = '皮可正在配圖卡…';
      try {
        await api('sv_render', { id: d.job.id, style, title: title.value, segs: segs.map((s) => ({ i: s.i, text: s.text, pick: s.pick })) });
        await loadJob(d.job.id);
      } catch (e) {
        msg.textContent = '⚠️ ' + e.message;
        update();
      }
    }
    update();
    return h('div', {},
      panel(
        h('h2', {}, '📝 確認文字和段落'),
        h('p', { class: 'muted' }, `${own ? '字幕先用你的稿子。' : ''}勾選要放進短影音的句子（${min}–${MAX} 秒），字可以直接改，改的是字幕，聲音不變。`),
        d.job.status === 'failed' && d.job.error ? h('p', { class: 'sv-note' }, '上次製作失敗：' + d.job.error + '（沒有扣額度）') : null,
        audio, meter,
      ),
      panel(h('div', { class: 'sv-segs' }, cards)),
      panel(
        h('label', { class: 'sec-field', for: 'sv-title' }, '封面標題', title),
        h('h3', { class: 'sv-h3' }, '選一個風格'),
        h('div', { class: 'sv-styles' }, styleBtns),
        go, msg,
      ),
    );
  }

  function jobView() {
    const d = detail;
    if (!d) return [panel(h('p', { class: 'muted' }, busy || '讀取中…'))];
    const j = d.job;
    const head = h('button', { type: 'button', class: 'sv-back', onclick: back }, '← 我的短影音');
    const del = btn('刪除這支', 'ghost', async () => {
      if (!confirm('確定刪除？語音和影片都會刪掉。')) return;
      await api('sv_delete', { id: j.id }).catch(() => {});
      back();
    });
    if (j.status === 'review' || (j.status === 'failed' && j.segs.length)) return [head, (page ??= reviewPage(d))];
    if (j.status === 'done')
      return [head, panel(
        h('h2', {}, '🎬 ' + (j.title || '短影音')),
        d.videoUrl ? h('video', { src: d.videoUrl, poster: d.coverUrl, controls: '', playsinline: '', class: 'sv-video' }) : null,
        h('a', { class: 'btn3d', href: d.videoUrl, download: 'aprico-short.mp4' }, '⬇️ 下載影片'),
        h('p', { class: 'muted' }, '影片也已經傳到 LINE，可以直接轉傳。保留 30 天。'),
        del,
      )];
    if (['script', 'recorded'].includes(j.status))
      return [head, panel(h('h2', {}, '看稿錄音'), h('p', {}, j.error ? `${j.error}。錄音還在，沒有扣額度。` : '這一篇還沒有送去製作。'), h('a', { class: 'btn3d', href: REC_PAGE }, '回到看稿錄音'))];
    const waiting = { uploading: '上傳中…', transcribing: '皮可正在整理文字稿，大約 1 分鐘。', queued: '排隊製作中，大約 3–10 分鐘，做好會在 LINE 傳給你。', rendering: '製作中，大約 3–8 分鐘，做好會在 LINE 傳給你。' }[j.status];
    return [head, panel(
      h('h2', {}, j.title || '短影音'),
      h('p', {}, waiting ?? '⚠️ ' + (j.error || '這支沒有完成') + '。沒有扣額度。'),
      waiting ? h('div', { class: 'sv-spin' }) : del,
    )];
  }

  return {
    view() {
      if (!asked && open && (!detail || detail.job.id !== open)) ((asked = true), queueMicrotask(() => loadJob(open).finally(() => (asked = false))));
      else if (!asked && !open && !list) ((asked = true), queueMicrotask(() => loadList().finally(() => (asked = false))));
      return open ? jobView() : listView();
    },
    leave: () => clearTimeout(timer),
  };
}

// 語音轉短影音: the timeline of a job (no browser, no ffmpeg), shared by sv-render.mjs and the tests.
export const FPS = 30;
export const COVER = 2.6, TAIL = 0.6, PRE = 0.08, POST = 0.15;

/** The spoken words split into subtitle lines of ≤ 16 characters, timed by length. */
export function subsOf(text, dur) {
  const parts = [];
  for (const piece of String(text).split(/(?<=[，。！？；、,.!?;])/)) {
    let p = piece.trim();
    while (p.length > 16) (parts.push(p.slice(0, 14)), (p = p.slice(14)));
    if (p) parts.push(p);
  }
  const clean = parts.map((p) => p.replace(/[，。；、,.;]+$/, '')).filter(Boolean);
  const total = clean.reduce((a, p) => a + p.length, 0) || 1;
  const span = Math.max(0.5, dur - 0.15);
  let a = 0.05;
  return clean.map((p) => {
    const b = a + (span * p.length) / total;
    const s = { a: +a.toFixed(3), b: +b.toFixed(3), text: p };
    a = b;
    return s;
  });
}

/** The cards in order, each with its length in frames (so the picture stays on the voice). */
export function timeline(job) {
  const byI = new Map((job.plan?.cards ?? []).map((c) => [c.i, c.card]));
  const clips = [{ card: { ...job.plan.cover, style: job.style }, sec: COVER }];
  job.segs.forEach((s, k) => {
    const a = Math.max(0, s.start - PRE), b = s.end + POST;
    const sec = b - a + (k === job.segs.length - 1 ? TAIL : 0);
    const card = byI.get(s.i) ?? { type: 'say', caption: s.text.slice(0, 18) };
    clips.push({ card: { ...card, style: job.style, subs: subsOf(s.text, b - a) }, sec, a, b });
  });
  let t = 0;
  for (const c of clips) {
    const f0 = Math.round(t * FPS);
    t += c.sec;
    c.frames = Math.round(t * FPS) - f0;
    c.card.dur = c.frames / FPS;
  }
  return { clips, total: t };
}


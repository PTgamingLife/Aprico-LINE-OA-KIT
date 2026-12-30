// 看稿錄音 (sv_rec_) 的純函式：稿子切成字幕句，再對上錄音裡每一句的時間。稿子已經有了，所以不用 AI 重新整理文字；
// 唸的和稿子差很多的句子標出來，讓會員選「用稿子」或「用我唸的」。稿子和聽寫的內容都是資料，不是指令。
import { segSeconds, SV_PICK_MAX, svSegments, type SvSeg } from './aprico-sv-model.ts';

export const SV_REC_ACTIONS = ['sv_rec_list', 'sv_rec_save', 'sv_rec_edit', 'sv_rec_upload', 'sv_rec_done', 'sv_rec_pick'];
/** 還沒做成影片的稿子和錄音，每人最多留幾篇。 */
export const SV_REC_KEEP = 30;
/** 一次最多存幾篇；每篇幾個字（標點不算）。 */
export const SV_REC_BATCH = 10;
export const SV_REC_CHARS = [40, 400];
/** 做成短影音至少要幾秒（最多和語音檔一樣是 SV_PICK_MAX）。 */
export const SV_REC_PICK_MIN = 15;

const bare = (s: string) => [...s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')];

/** 稿子 → 字幕句：照句尾切；太短的併到下一句，太長的在逗號切開。一個字都不少。 */
export function svRecSentences(script: string): string[] {
  const parts: string[] = [];
  for (const p of String(script ?? '').split(/(?<=[。！？!?；;\n])/)) {
    const s = p.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (bare(s).length <= 28) {
      parts.push(s);
      continue;
    }
    let cur = '';
    for (const q of s.split(/(?<=[，、,：:])/)) {
      if (cur && bare(cur + q).length > 24) (parts.push(cur), (cur = ''));
      cur += q;
    }
    if (cur) parts.push(cur);
  }
  const out: string[] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if (last !== undefined && (bare(last).length < 6 || bare(p).length < 4)) out[out.length - 1] = last + p;
    else out.push(p);
  }
  return out;
}

type Ch = { c: string; a: number; b: number };
/** 聽寫的每個字和它的時間：有逐字時間就用，沒有就在一段裡平均分。 */
export function svHeard(whisper: any): Ch[] {
  const out: Ch[] = [];
  const add = (text: unknown, a: number, b: number) => {
    const cs = bare(String(text ?? ''));
    if (!cs.length || !(b >= a)) return;
    cs.forEach((c, i) => out.push({ c, a: a + ((b - a) * i) / cs.length, b: a + ((b - a) * (i + 1)) / cs.length }));
  };
  const words = Array.isArray(whisper?.words) ? whisper.words : [];
  if (words.length) for (const w of words) add(w?.word, Number(w?.start), Number(w?.end));
  if (!out.length) for (const s of Array.isArray(whisper?.segments) ? whisper.segments : []) add(s?.text, Number(s?.start), Number(s?.end));
  return out.slice(0, 1500);
}

/** 兩串字的最長共同順序：回每個稿子字對到第幾個聽到的字（沒對到是 -1）。 */
function match(want: string[], got: string[]): number[] {
  const n = want.length, m = got.length, w = m + 1;
  const t = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) t[i * w + j] = want[i] === got[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const at = new Array(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m; )
    if (want[i] === got[j]) at[i++] = j++;
    else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++;
    else j++;
  return at;
}
const r2 = (v: number) => Math.round(v * 100) / 100;
export type SvRecSeg = SvSeg & { /** 聽到的字，只在和稿子差很多時才有。 */ heard?: string };

/** 稿子的每一句對上錄音的時間。free：唸的和稿子幾乎不同，改用聽寫的句子。 */
export function svAlign(script: string, whisper: any): { segs: SvRecSeg[]; free: boolean } {
  const heard = svHeard(whisper);
  const lines = svRecSentences(script);
  const want = lines.map(bare);
  const flat = want.flat();
  const own = () => ({ segs: svSegments(whisper).map((s) => ({ ...s, pick: true })), free: true });
  if (!heard.length || !flat.length) return own();
  const at = match(flat, heard.map((h) => h.c));
  if (at.filter((x) => x >= 0).length / flat.length < 0.35) return own();
  const end = heard[heard.length - 1].b;
  let k = 0;
  const spans = want.map((cs) => {
    const hit = cs.map((_, i) => at[k + i]).filter((x) => x >= 0);
    k += cs.length;
    return { rate: cs.length ? hit.length / cs.length : 1, first: hit[0] ?? -1, last: hit[hit.length - 1] ?? -1 };
  });
  // 句子的邊界：這句第一個對到的字，往前補上沒對到、但也不屬於上一句的字。
  const segs: SvRecSeg[] = [];
  let from = 0; // 下一個還沒分出去的聽到的字
  spans.forEach((s, i) => {
    const next = spans.slice(i + 1).find((x) => x.first >= 0);
    const stop = next ? next.first : heard.length; // 到下一句開始之前
    const lo = from;
    let hi = s.last >= 0 ? s.last + 1 : from;
    // 這句後面多出來的字：這句沒對好就算這句的；對好了就留給下一句前面。
    if (s.rate < 0.6 || !next) hi = Math.max(hi, stop);
    from = Math.max(from, hi);
    const mine = heard.slice(lo, hi);
    const a = mine.length ? mine[0].a : segs.length ? segs[segs.length - 1].end : 0;
    const b = mine.length ? mine[mine.length - 1].b : a;
    const said = mine.map((h) => h.c).join('');
    segs.push({ i, start: r2(a), end: r2(Math.min(b, end)), text: lines[i].slice(0, 200), pick: b - a >= 0.4, ...(s.rate < 0.6 && said ? { heard: said.slice(0, 200) } : {}) });
  });
  // 句子之間的停頓分給前後，剪的時候才不會切到字尾。
  segs.forEach((s, i) => {
    const nx = segs.slice(i + 1).find((x) => x.pick);
    if (s.pick) s.end = r2(Math.min(nx ? nx.start : s.end + 0.3, s.end + 0.3));
  });
  return { segs, free: false };
}

/** 全部勾起來，超過 60 秒的從後面拿掉（會員可以在確認頁改）。 */
export function svRecPicks<T extends SvSeg>(segs: T[]): T[] {
  let total = 0, full = false;
  return segs.map((s) => {
    const sec = segSeconds(s);
    if (s.pick === false || sec < 0.4) return { ...s, pick: false };
    full ||= total + sec > SV_PICK_MAX;
    if (!full) total += sec;
    return { ...s, pick: !full };
  });
}
/** 貼進來的稿子：清掉多餘空白，字數要在範圍內。 */
export function svRecScript(v: unknown): { text: string; error?: string } {
  const text = String(v ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  const n = bare(text).length;
  if (n < SV_REC_CHARS[0]) return { text, error: `這篇只有 ${n} 個字，至少要 ${SV_REC_CHARS[0]} 個字。` };
  if (n > SV_REC_CHARS[1] || text.length > 600) return { text, error: `這篇有 ${n} 個字，最多 ${SV_REC_CHARS[1]} 個字，請分成兩篇。` };
  return { text };
}
/** 封面標題的預設：稿子的第一小句。 */
export const svRecTitle = (script: string) => [...(script.split(/[，。！？；：,.!?;:\n]/).map((p) => p.trim()).find(Boolean) ?? '')].slice(0, 20).join('');

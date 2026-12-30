// 語音訊息（3 分鐘以內）：皮可用 Whisper 聽寫成文字，一律當成要記下的事，馬上整理成行程或待辦
// （不當聊天或提問）；整理不出行程或待辦時，整句存成一筆待辦。超過 3 分鐘請會員分段傳。
// 語音一律不做成影片；要做短影音要說「錄短影音」（aprico-sv-word.ts）。
// 費用：Whisper（每分鐘 US$0.006，purpose voice）和整理的 AI（purpose organize）都記進 pico_ai_usage，
// 會員／試用者扣每月額度；成功後算 1 則。沒額度就不聽寫。語音檔不保存，只留文字。
import { organizeUser } from './aprico-sec-tick.ts';
import { digestText } from './aprico-sec-model.ts';
import { evdNote } from './aprico-evd.ts';
import type { Brain } from './pico-brain.ts';

export const VOICE_USD_PER_MIN = 0.006;
/** 聽寫的費用：Whisper 以秒計，四捨五入到小數 6 位。 */
export const voiceUsd = (seconds: number) => Math.round((Math.max(1, Math.ceil(seconds)) / 60) * VOICE_USD_PER_MIN * 1e6) / 1e6;
/** 一段語音最長幾秒；1 分鐘以上算長的，只整理成行程和待辦，不當成改備忘或設一個提醒的口令。 */
export const VOICE_MAX = 180;
export const VOICE_LONG = 60;
/** LINE 的 duration 是毫秒。不是語音回 null；讀不到長度也照收（聽寫的費用照實際秒數記）。 */
export function voiceKind(event: any): 'short' | 'long' | 'over' | null {
  if (event?.type !== 'message' || event.message?.type !== 'audio') return null;
  const sec = Number(event.message.duration) / 1000 || 0;
  return sec > VOICE_MAX ? 'over' : sec >= VOICE_LONG ? 'long' : 'short';
}
/** 聽寫結果：去掉多餘空白。3 分鐘大約 800 字，最多留 2000 字。 */
export const voiceClean = (text: unknown) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
/** 一則訊息最多 500 字（pico_messages 的上限）：長的在句尾切開，一個字都不少。 */
export function voiceParts(text: string, max = 500): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max);
    const last = (marks: string) => Math.max(...[...marks].map((c) => head.lastIndexOf(c))) + 1;
    const cut = [last('。！？；'), last('，、 '), max].find((n) => n >= max / 2)!;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return rest ? [...out, rest] : out;
}
/** 整理不出東西時那筆待辦的標題：最多 80 字（pico_events 的上限），句尾標點去掉。 */
export const fallbackTitle = (text: string) => text.replace(/[。．.，,！!～~\s]+$/u, '').slice(0, 80) || text.slice(0, 80);

/** Whisper 聽寫。失敗回 null（不扣次數、不記費用）。 */
export async function transcribe(got: { bytes: Uint8Array; type: string }, whisperKey: string, fetcher: typeof fetch) {
  const form = new FormData();
  form.append('file', new File([got.bytes], 'voice.m4a', { type: got.type || 'audio/m4a' }));
  form.append('model', 'whisper-1');
  form.append('response_format', 'verbose_json');
  form.append('language', 'zh');
  form.append('prompt', '以下是台灣繁體中文的口語，交代行程、待辦或備忘，有標點符號。');
  const r = await fetcher('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + whisperKey },
    body: form,
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  }).catch(() => null);
  if (!r?.ok) return null;
  const out = await r.json().catch(() => null);
  return out ? { text: voiceClean(out.text), seconds: Number(out.duration) || 0 } : null;
}

/** 聽寫出的文字存成一則訊息，馬上整理（和「整理」同一套）。整理不出行程或待辦就整句存成待辦。
 *  AI 失敗時訊息留著等整理時間，回 null（不扣次數）。 */
export async function voiceToRecords(db: any, aiKey: string, userId: string, text: string, now: number, fetcher: typeof fetch, brain?: Brain) {
  const { data: kept, error } = await db.from('pico_messages').insert(voiceParts(text).map((t) => ({ line_user_id: userId, text: t }))).select('id,line_user_id,text,created_at').order('id', { ascending: true });
  if (error || !kept?.length) return null;
  const rows: any = await organizeUser(db, aiKey, userId, kept, now, fetcher, brain).catch(() => null);
  if (!rows) return null;
  const heard = `我聽到：「${text.length > 300 ? text.slice(0, 300) + '…' : text}」`; // 長的只放開頭，整理的結果才不會被擠掉
  if (!rows.length && !rows.dup?.length) {
    const today = new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const todo = { line_user_id: userId, kind: 'todo', day: today, time: '', end_time: '', location: '', amount: null, title: fallbackTitle(text) };
    const { error: bad } = await db.from('pico_events').insert([todo]);
    if (bad) return null;
    rows.push(todo);
  }
  const body = [heard, digestText(rows), evdNote(rows.dup ?? [])].filter(Boolean).join('\n\n');
  return { title: rows.length ? '🎙️ 記好了' : '🔁 這些已經記過了', body: body.slice(0, 1900) };
}

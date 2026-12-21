// 短語音（未滿 1 分鐘）：皮可用 Whisper 聽寫成文字，一律當成要記下的事，馬上整理成行程或待辦
// （不當聊天或提問）；整理不出行程或待辦時，整句存成一筆待辦。1 分鐘以上的語音仍是語音轉短影音（aprico-sv.ts）。
// 費用：Whisper（每分鐘 US$0.006，purpose voice）和整理的 AI（purpose organize）都記進 pico_ai_usage，
// 會員／試用者扣每月額度；成功後算 1 則。沒額度就不聽寫。語音檔不保存，只留文字。
import { SV_MIN_SOURCE } from './aprico-sv-model.ts';
import { organizeUser } from './aprico-sec-tick.ts';
import { digestText } from './aprico-sec-model.ts';
import { evdNote } from './aprico-evd.ts';
import type { Brain } from './pico-brain.ts';

export const VOICE_USD_PER_MIN = 0.006;
/** 聽寫的費用：Whisper 以秒計，四捨五入到小數 6 位。 */
export const voiceUsd = (seconds: number) => Math.round((Math.max(1, Math.ceil(seconds)) / 60) * VOICE_USD_PER_MIN * 1e6) / 1e6;
/** 這段語音歸短語音（皮可聽寫）嗎？LINE 的 duration 是毫秒。 */
export const isShortVoice = (event: any) =>
  event?.type === 'message' && event.message?.type === 'audio' && Number(event.message.duration) / 1000 < SV_MIN_SOURCE;
/** 聽寫結果整理成一則訊息：去掉多餘空白，最多 500 字（和文字訊息一樣）。 */
export const voiceClean = (text: unknown) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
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
  const { data: kept, error } = await db.from('pico_messages').insert([{ line_user_id: userId, text }]).select('id,line_user_id,text,created_at').single();
  if (error || !kept) return null;
  const rows: any = await organizeUser(db, aiKey, userId, [kept], now, fetcher, brain).catch(() => null);
  if (!rows) return null;
  const heard = `我聽到：「${text}」`;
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

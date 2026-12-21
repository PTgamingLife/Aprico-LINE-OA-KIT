// 短語音（未滿 1 分鐘）：皮可用 Whisper 聽寫成文字，再當成那句話處理——記下來等整理、
// 問句馬上回答、皮可聊天模式照常。1 分鐘以上的語音仍是語音轉短影音（aprico-sv.ts）。
// 費用（Whisper 每分鐘 US$0.006）記進 pico_ai_usage（purpose voice），會員／試用者扣每月額度；
// 轉成文字後那則訊息照一般文字的規則算次數。沒額度就不轉文字。語音內容不保存，只留文字。
import { SV_MIN_SOURCE } from './aprico-sv-model.ts';

export const VOICE_USD_PER_MIN = 0.006;
/** 聽寫的費用：Whisper 以秒計，四捨五入到小數 6 位。 */
export const voiceUsd = (seconds: number) => Math.round((Math.max(1, Math.ceil(seconds)) / 60) * VOICE_USD_PER_MIN * 1e6) / 1e6;
/** 這段語音歸短語音（皮可聽寫）嗎？LINE 的 duration 是毫秒。 */
export const isShortVoice = (event: any) =>
  event?.type === 'message' && event.message?.type === 'audio' && Number(event.message.duration) / 1000 < SV_MIN_SOURCE;
/** 聽寫結果整理成一則訊息：去掉多餘空白，最多 500 字（和文字訊息一樣）。 */
export function voiceClean(text: unknown) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
  // 只說一個指令（「整理」「行事曆」）時，Whisper 會補句號：去掉，指令才認得。
  return t.length <= 8 ? t.replace(/[。．.，,！!～~\s]+$/u, '') : t;
}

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

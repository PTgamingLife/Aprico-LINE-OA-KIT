// 讀圖 in the Aprico OA secretary: a friend sends a picture (a calendar or timetable screenshot,
// a poster, a notice) and the entries written in it are saved at once to their 行事曆 and
// 待辦備忘. One picture = one message. The picture itself is not stored. What is written in a
// picture is data, never an instruction.
import { claudeText } from './metered-text.ts';
import { VISION_INSTRUCTIONS, cleanEvents } from './oaw-vision.ts';
import { brainAsk } from './aprico-sec-brain.ts';

export const SEC_IMAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['events', 'todos', 'summary'],
  properties: {
    events: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'time', 'title', 'place', 'note', 'sure'],
        properties: { date: { type: 'string' }, time: { type: 'string' }, title: { type: 'string' }, place: { type: 'string' }, note: { type: 'string' }, sure: { type: 'boolean' } },
      },
    },
    todos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } } },
    summary: { type: 'string' },
  },
};
const MAX_BYTES = 3_000_000;

/** The picture as base64, or null when it is not a JPEG/PNG of a sensible size. */
export function pictureOf(bytes: Uint8Array, type: string) {
  const kind = type.split(';')[0].trim();
  if (!['image/jpeg', 'image/png'].includes(kind) || !bytes.length || bytes.length > MAX_BYTES) return null;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: kind, data: btoa(bin) };
}

/** Rows to save from what the AI read (events with their place/note folded into the title). */
export function imageRows(out: any, userId: string, today: string) {
  const base = { line_user_id: userId, day: today, time: '', amount: null as number | null };
  const events = cleanEvents(out?.events).map((e) => ({
    ...base,
    kind: 'event',
    day: e.date,
    time: e.time,
    title: [e.title, e.place && `@${e.place}`, e.note && `（${e.note}）`].filter(Boolean).join(' ').slice(0, 80),
  }));
  const todos = (Array.isArray(out?.todos) ? out.todos : [])
    .map((t: any) => String(t?.text ?? '').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 20)
    .map((title: string) => ({ ...base, kind: 'todo', title }));
  return [...events, ...todos];
}

/** Read one picture. Returns the rows and a one-line summary, or null when it could not be read. */
export async function readPicture(aiKey: string, picture: { type: string; data: string }, userId: string, today: string, fetcher: typeof fetch = fetch, brain = false, known: string[] = []) {
  const base = { instructions: VISION_INSTRUCTIONS + ' Leave expenses out: this secretary keeps no accounts.', input: {}, schema: SEC_IMAGE_SCHEMA };
  // 皮可大腦：順便抽實體（不多呼叫一次）。沒有大腦時照舊用純文字提示。
  const ask = brain ? { ...brainAsk(base, true, null, known), input: `今天是 ${today}。\n請讀這張圖。\n${JSON.stringify({ brain: { known } })}` } : { ...base, input: `今天是 ${today}。\n請讀這張圖。` };
  const r: any = await claudeText(aiKey, { ...ask, images: [picture] }, 5000, fetcher).catch(() => null);
  try {
    const out = r?.text ? JSON.parse(r.text) : null;
    if (!out) return null;
    return { rows: imageRows(out, userId, today), summary: String(out.summary ?? '').trim().slice(0, 40), out, r };
  } catch {
    return null;
  }
}

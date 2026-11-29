// 「課程開始」 in the Aprico OA on a course day: every friend who types it gets the mascot
// card and a spoken welcome. The speech is made once (the cartoon voice of 每日關心), kept in
// a public storage bucket, and reused for everyone after that; it is not billed to anyone.
import { COURSE_WORD, courseDay } from './aprico-course-day.ts';
import { lameMp3, raisePitch, TTS_MODEL, TTS_RATE, TTS_VOICE, type Mp3Encode } from './oaw-daily.ts';

export { COURSE_WORD, courseDay };
/** Two sentences: the card shows them on two lines, the voice reads them one after the other. */
export const COURSE_LINES = ['歡迎來到今天的課程，期待我能為你創造生活更多精彩', '今天要帶大家體驗，有我幫你做完事情是一件多快樂的事情'];
export const COURSE_SAY = COURSE_LINES.join('。') + '。';
const MASCOT = 'https://ptgaminglife.github.io/Aprico-LINE-OA-KIT/mascot/secretary.png';
const BUCKET = 'line-oa-kit-course',
  FILE = 'welcome-20261129-2';

type Deps = {
  authenticated: boolean;
  db: any;
  ttsKey: string;
  storageUrl: string;
  reply: (token: string, messages: any[]) => Promise<unknown>;
  now?: () => number;
  fetcher?: typeof fetch;
  encode?: Mp3Encode;
};

export const courseCard = () => ({
  type: 'flex',
  altText: COURSE_SAY,
  contents: {
    type: 'bubble',
    size: 'kilo',
    hero: { type: 'image', url: MASCOT, size: 'full', aspectRatio: '5:6', aspectMode: 'fit', backgroundColor: '#E4E8FF' },
    body: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#FFFFFF',
      spacing: 'md',
      contents: COURSE_LINES.map((line) => ({ type: 'text', text: line + '！', wrap: true, weight: 'bold', color: '#2B2A4A', align: 'center' })),
    },
  },
});

/** The welcome as speech: the stored file, or made now and stored. Null when it cannot be made. */
async function welcomeAudio(deps: Deps): Promise<{ url: string; ms: number } | null> {
  const store = deps.db.storage.from(BUCKET),
    url = `${deps.storageUrl}/storage/v1/object/public/${BUCKET}/${FILE}.mp3`;
  const meta = await store.download(`${FILE}.json`).catch(() => null);
  if (meta?.data) {
    const ms = Number(JSON.parse(await meta.data.text()).ms);
    if (ms > 0) return { url, ms };
  }
  if (!deps.ttsKey) return null;
  const res = await (deps.fetcher ?? fetch)('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + deps.ttsKey, 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({ model: TTS_MODEL, voice: TTS_VOICE, input: COURSE_SAY, speed: 0.9, response_format: 'pcm' }),
  });
  if (!res.ok) return null;
  const raw = await res.arrayBuffer();
  const pcm = raisePitch(new Int16Array(raw, 0, raw.byteLength >> 1));
  const ms = Math.round((pcm.length / TTS_RATE) * 1000);
  if (ms < 500) return null;
  const mp3 = await (deps.encode ?? lameMp3)(pcm, TTS_RATE);
  await deps.db.storage.createBucket(BUCKET, { public: true }).catch(() => null);
  const up = await store.upload(`${FILE}.mp3`, mp3, { contentType: 'audio/mpeg', upsert: true });
  if (up?.error) return null;
  await store.upload(`${FILE}.json`, new Blob([JSON.stringify({ ms })], { type: 'application/json' }), { contentType: 'application/json', upsert: true });
  return { url, ms };
}

/** Handles 「課程開始」 in a 1:1 chat on a course day. Returns true when it answered. */
export async function courseGateway(event: any, deps: Deps) {
  if (!deps.authenticated || event?.type !== 'message' || event.message?.type !== 'text') return false;
  if (event.source?.type !== 'user' || !event.replyToken) return false;
  if (String(event.message.text ?? '').trim() !== COURSE_WORD || !courseDay(deps.now?.() ?? Date.now())) return false;
  const audio = deps.db ? await welcomeAudio(deps).catch(() => null) : null;
  // Without the speech the card still greets them.
  await deps.reply(event.replyToken, [
    courseCard(),
    ...(audio ? [{ type: 'audio', originalContentUrl: audio.url, duration: audio.ms }] : []),
  ]);
  return true;
}

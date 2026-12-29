// 單字網頁（vocab.html，程式代號 lm_vocab_）的資料：studio 的 lm_vocab_page。
// 身分由 studio 驗過的 LINE 登入決定，每個人只拿得到自己收過的字。圖和發音放在不公開的空間，每次打開才給 1 小時的網址。
// 只讀，不記看過幾張；會員到期也還能看收過的字（晚上不會再給新的）。
import { LMV_CREDIT, lmvSplit, lmvWord } from './lm-vocab-model.ts';
import type { LmvWord } from './lm-vocab-words.ts';

export const LMV_PAGE_ACTIONS = ['lm_vocab_page'];
export const LMV_IMAGES = 'line-oa-kit-draw', LMV_SOUNDS = 'line-oa-kit-sv';
export const LMV_PAGE_SECONDS = 3600;
export const lmvImagePath = (w: LmvWord) => `${w.trial ? 'lm-vocab-trial' : 'lm-vocab-50'}/${w.w}.jpg`;
const lmvSoundPath = (w: LmvWord, kind: 'word' | 'sentence') => `lm-vocab-50-audio/${w.w}-${kind}.mp3`;
const COLS = 'id,lm_words,lm_review,lm_quiz,lm_given_on,lm_done_at';
const lmvDay = (now: number) => new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);

async function lmvUrls(db: any, bucket: string, paths: string[]): Promise<Map<string, string>> {
  const { data, error } = await db.storage.from(bucket).createSignedUrls(paths, LMV_PAGE_SECONDS);
  if (error) throw Error('lm_vocab_page_urls');
  return new Map((data ?? []).map((x: any, i: number) => [paths[i], x?.signedUrl ?? '']));
}

/** 卡片帶的那一組（要是本人的）；沒帶就找最近有這個字的；都沒有就最新的一組。 */
async function lmvFindSet(db: any, uid: string, set: unknown, word: unknown) {
  const mine = () => db.from('lm_vocab_sets').select(COLS).eq('lm_user_id', uid);
  if (Number.isSafeInteger(set) && (set as number) > 0) {
    const { data, error } = await mine().eq('id', set).limit(1);
    if (error) throw Error('lm_vocab_page_set');
    if (data?.length) return data[0];
  }
  const { data, error } = await mine().order('id', { ascending: false }).limit(60);
  if (error) throw Error('lm_vocab_page_sets');
  return (typeof word === 'string' && data?.find((s: any) => s.lm_words.includes(word))) || data?.[0] || null;
}

export async function lmvPageAction(b: any, db: any, uid: string, respond: (body: unknown, status?: number) => Response, now = Date.now()): Promise<Response> {
  try {
    const s = await lmvFindSet(db, uid, b.set, b.word);
    if (!s) return respond({ set: null });
    const words = (s.lm_words as string[]).map(lmvWord).filter((x): x is LmvWord => !!x);
    const [images, sounds] = await Promise.all([
      lmvUrls(db, LMV_IMAGES, words.map(lmvImagePath)),
      lmvUrls(db, LMV_SOUNDS, words.flatMap((w) => [lmvSoundPath(w, 'word'), lmvSoundPath(w, 'sentence')])),
    ]);
    const today = lmvDay(now);
    return respond({
      set: {
        id: s.id, day: s.lm_given_on, tonight: s.lm_given_on === today,
        // 看完那一張要說什麼：明天考、現在可以答，或沒有要考。
        next: !s.lm_quiz || s.lm_done_at ? 'none' : s.lm_given_on >= today ? 'tomorrow' : 'now',
        words: words.map((w) => ({
          w: w.w, pos: w.pos, zh: w.zh, en: lmvSplit(w), tr: w.tr, review: w.w === s.lm_review,
          image: images.get(lmvImagePath(w)), word: sounds.get(lmvSoundPath(w, 'word')), sentence: sounds.get(lmvSoundPath(w, 'sentence')),
        })),
      },
      credit: LMV_CREDIT,
    });
  } catch (e: any) {
    console.warn(String(e?.message ?? e).slice(0, 200));
    return respond({ error: '單字暫時打不開，請稍後再試。' }, 503);
  }
}

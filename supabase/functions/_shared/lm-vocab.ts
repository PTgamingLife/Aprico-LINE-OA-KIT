// 皮可職場英文（程式代號 lm_vocab_）的指令、按鈕、錄音作答和早晚排程；內容規則在 lm-vocab-model.ts，單字在 lm-vocab-words.ts。
//   * 指令（只在私訊）：開始英文、停止英文、英文難度 低／中／高、刪除英文紀錄。「開始英文練習」這類整句就是這個意思的說法也算（lmvSay）。
//   * 按鈕：lm_vq=…。「開始作答」「錄音」會直接打開手機版 LINE 的語音輸入。
//   * 作答的錄音在這裡就先收走，不會變成待辦，也不算語音整理的次數；錄音不存檔，判完就丟。
//   * 單字卡和發音在單字網頁（vocab.html，lm-vocab-page.ts），聊天室只給一張入口卡，不傳語音。
//   * 晚上的卡、早上的作答卡都跟著早晚那一則一起送，不另外推播。出題、比對、復盤都用規則，只有聽寫要付費。
//   * 五題都答完就自動打卡：自己的那一條，加上一起做英文的群組挑戰（群組只看得到完成，看不到對錯）。
import {
  LMV_AGAIN, LMV_CONSENT, LMV_CREDIT, LMV_LEVEL_NAME, LMV_MODE, LMV_POST, LMV_TONIGHT, LMV_TONIGHT_READ, LMV_WIPE,
  LMV_NOTE, lmvAskCard, lmvNoteBtn, lmvTopic, lmvCard, lmvCards, lmvConsentCard, lmvDoneText, lmvJudge, lmvLevelCard, lmvMoved, lmvNextNo, lmvOwn, lmvPage, lmvPick, lmvQuestion, lmvQuick, lmvQuizCard, lmvQuizOpen, lmvRetry, lmvSay, lmvSuggest,
  lmvSuggestCard, lmvText, lmvTonight, lmvWeekCard, lmvWord, type LmvAsk, type LmvBtn, type LmvLevel, type LmvState,
} from './lm-vocab-model.ts';
import { LMV_IMAGES, lmvImagePath } from './lm-vocab-page.ts';

export type LmvDeps = {
  now: number;
  memberUrl: string;
  /** OpenAI 聽寫用的 key；沒有就不出錄音題。 */
  key?: string;
  /** LINE 語音訊息的內容。 */
  audio?: (messageId: string) => Promise<{ bytes: Uint8Array; type: string } | null>;
  fetcher?: typeof fetch;
  /** 群組挑戰的打卡（走 lm-challenge，會通知隊友）。 */
  checkin?: (ch: string, uid: string, value: number) => Promise<any>;
};

/** whisper-1 在 2027-02-26 關閉，直接用接替的模型；它吃 languages[]，只回 text，沒有秒數。 */
export const LMV_MODEL = 'gpt-transcribe';
/** 官方價目表還沒列 gpt-transcribe，先照 whisper-1 的每分鐘價格記，寧可多記。 */
const LMV_USD_PER_MIN = 0.006;
/** 超過這麼久的錄音不會是在答題，照平常的語音處理。 */
const LMV_MAX_MS = 30000;
/** 聊天室卡片上的圖：LINE 每次打開聊天室都會再讀，所以給久一點。 */
const LMV_URL_SECONDS = 30 * 86400;

const lmvIso = (now: number) => new Date(now).toISOString();
async function lmvRpc(db: any, name: string, args: any) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw Error(name + '_failed');
  return data;
}
export async function lmvStates(db: any, who: string[], now: number): Promise<LmvState[]> {
  if (!who.length) return [];
  const data = await lmvRpc(db, 'lm_vocab_state', { p_users: who, p_now: lmvIso(now) });
  return Array.isArray(data) ? data : [];
}
/** 今晚那張卡的圖：第一個字的。 */
async function lmvHero(db: any, words: string[]): Promise<string> {
  const w = lmvWord(words[0]);
  return w ? ((await db.storage.from(LMV_IMAGES).createSignedUrl(lmvImagePath(w), LMV_URL_SECONDS).catch(() => null))?.data?.signedUrl ?? '') : '';
}

// ---------- 開始 ----------
const lmvJoin = (d: LmvDeps) => [lmvCard('📘 職場常用英文', '每晚五張單字卡、隔天早上錄音小考，試用中和會員都能用。', [], { label: '看會員方案', uri: d.memberUrl })];
const lmvStateOf = async (db: any, uid: string, now: number) => (await lmvStates(db, [uid], now))[0];

/** 「開始英文」：先選難度，第一次還要看錄音說明；已經在進行就給現在能做的事。 */
export async function lmVocabStart(uid: string, db: any, d: LmvDeps): Promise<any[]> {
  await db.rpc('pico_user', { p_user: uid });
  const s = await lmvStateOf(db, uid, d.now);
  if (!s?.member) return lmvJoin(d);
  if (!s.on) return [lmvLevelCard(s.set || s.pos ? s.level : null, 's')];
  if (lmvQuizOpen(s)) return [lmvQuizCard(s)];
  if (!s.consent) return [lmvConsentCard(s.level)];
  if (!s.set) return lmvGive(uid, db, d, s);
  return [lmvText(`英文正在進行，難度「${LMV_LEVEL_NAME[s.level]}」。${s.set.done ? '今天的題目答完了，晚上再給你新的五個字。' : '明天早上考你這五個字。'}想停就說「停止英文」。`), lmvCards(s.set.words, s.set.review, await lmvHero(db, s.set.words), s.set.id)];
}

/** 選好難度（和同意）：馬上給五個字，明天早上開始考。 */
async function lmvOpen(uid: string, level: LmvLevel, consent: boolean | null, db: any, d: LmvDeps): Promise<any[]> {
  const before = await lmvStateOf(db, uid, d.now);
  if (consent === null && !before?.consent) return before?.member ? [lmvConsentCard(level)] : lmvJoin(d);
  const r = await lmvRpc(db, 'lm_vocab_open', { p_user: uid, p_level: level, p_consent: consent && !before?.consent ? LMV_CONSENT : null, p_now: lmvIso(d.now) });
  if (r?.error === 'need_member') return lmvJoin(d);
  if (!r?.ok) return [lmvText('暫時開不起來，請稍後再按一次。')];
  return lmvGive(uid, db, d, { ...before!, on: true, consent: !!r.consent, level }, !before?.set && !before?.pos);
}
async function lmvGive(uid: string, db: any, d: LmvDeps, s: LmvState, first = false): Promise<any[]> {
  const g = await lmvHand(db, s, d.now);
  if (s.consent) await lmvRpc(db, 'lm_vocab_round', { p_user: uid, p_now: lmvIso(d.now) });
  const text = s.consent ? `這是${s.set?.quiz && !s.set.done && s.set.given < s.today ? '上次還沒答完的' : '今晚的'}五個字，明天早上考你。想停就說「停止英文」。` : '這是今晚的五個字，之後每晚給你新的，早上不考。想要錄音練習，再說一次「開始英文」。';
  return [lmvText([text, first ? LMV_CREDIT : '', await lmvMuted(db, uid)].filter(Boolean).join('\n\n')), lmvCards(g.words, g.review ?? null, await lmvHero(db, g.words), g.id)];
}
/** 給字：上一組還沒答完就同一組，今天給過就回今天那組。 */
async function lmvHand(db: any, s: LmvState, now: number): Promise<{ id: number; words: string[]; review: string | null; again: boolean }> {
  const p = lmvPick(s);
  const r = await lmvRpc(db, 'lm_vocab_give', { p_user: s.user, p_words: p.words, p_review: p.review, p_new: p.used, p_now: lmvIso(now) });
  if (!r?.ok && r?.error !== 'today') throw Error('lm_vocab_give_' + r?.error);
  return { id: Number(r.id) || 0, words: r.words, review: r.review ?? null, again: r.again === true };
}
/** 會員中心把提醒整個關掉的人，早晚都收不到：開始的時候就說。 */
async function lmvMuted(db: any, uid: string) {
  const { data } = await db.from('pico_users').select('settings').eq('line_user_id', uid).limit(1).maybeSingle();
  return data?.settings?.remind === false ? '你的提醒現在是關的，要到會員中心打開，每晚的單字和早上的題目才會送到。' : '';
}

// ---------- 作答 ----------
async function lmvAsk(uid: string, set: number, db: any, d: LmvDeps, lead = ''): Promise<any> {
  const q = await lmvRpc(db, 'lm_vocab_ask', { p_user: uid, p_set: set, p_now: lmvIso(d.now) });
  if (q?.ok) return lmvQuestion(q as LmvAsk, lead);
  const why: Record<string, string> = {
    early: '這五個字今天才給你，明天早上再考。', done: '這五題都答完了。', off: '英文現在是停的，想繼續就說「開始英文」。', closed: '這是之前的題目，答最新的那一組就好，說「開始英文」可以看到。',
  };
  return lmvText([lead, why[q?.error] ?? '暫時出不了題，請稍後再按一次。'].filter(Boolean).join('\n\n'));
}

/** 聽寫；失敗回 null。不告訴模型答案，免得念錯的也聽成對的。 */
export async function lmvHear(got: { bytes: Uint8Array; type: string }, key: string, fetcher: typeof fetch): Promise<string | null> {
  const form = new FormData();
  form.append('file', new File([got.bytes as any], 'answer.m4a', { type: got.type || 'audio/m4a' }));
  form.append('model', LMV_MODEL);
  form.append('languages[]', 'en');
  const r = await fetcher('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: form, redirect: 'error', signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (!r?.ok) {
    console.warn('lm_vocab_hear', r?.status ?? 'network');
    return null;
  }
  const out = await r.json().catch(() => null);
  return typeof out?.text === 'string' ? out.text : null;
}

/** 五題答完：自己的挑戰直接記，一起做英文的群組挑戰走 lm-challenge。回自己的累積天數。 */
async function lmvCheckin(uid: string, db: any, d: LmvDeps): Promise<number | null> {
  const hs = ((await lmvRpc(db, 'lm_habit_load', { p_users: [uid], p_now: lmvIso(d.now), p_ended: false }).catch(() => [])) ?? []).filter((h: any) => h.mode === LMV_MODE && !h.paused && h.day >= 1 && h.day <= 7);
  let total: number | null = null;
  for (const h of hs) {
    if (!lmvOwn(h)) await d.checkin?.(h.id, uid, 5).catch(() => null);
    else {
      const r = await lmvRpc(db, 'lm_ch_checkin', { p_ch: h.id, p_member: uid, p_value: 5, p_day: null, p_now: lmvIso(d.now) }).catch(() => null);
      if (r?.ok) total = Number(r.total) || 0;
    }
  }
  return total;
}

/** 收到一段錄音：正在問題目就當作答，不是就回 null 照平常處理。 */
async function lmvVoice(event: any, uid: string, db: any, d: LmvDeps): Promise<any[] | null> {
  const ms = Number(event.message?.duration) || 0;
  if (ms > LMV_MAX_MS || !d.key || !d.audio) return null;
  const q = await lmvRpc(db, 'lm_vocab_claim', { p_user: uid, p_now: lmvIso(d.now) }).catch(() => null);
  if (!q) return null;
  if (q.busy) return [lmvText('上一段還在聽，等我回你再錄下一段。')];
  const w = lmvWord(q.word);
  const save = (result: string, heard = '') => lmvRpc(db, 'lm_vocab_answer', { p_user: uid, p_set: q.set, p_slot: q.slot, p_result: result, p_heard: heard, p_level: q.level, p_now: lmvIso(d.now) });
  const oops = [lmvText('剛剛沒收到這段錄音，不算用掉機會，再錄一次就好。', [{ label: '🎙️ 錄音', data: 'mic', voice: true }])];
  const got = w ? await d.audio(String(event.message.id ?? '')).catch(() => null) : null;
  const text = got ? await lmvHear(got, d.key, d.fetcher ?? fetch) : null;
  if (text === null) return (await save('error').catch(() => null), oops);
  await db.from('pico_ai_usage').insert([{ line_user_id: uid, purpose: 'vocab', model: LMV_MODEL, input_tokens: 0, output_tokens: 0, usd: Math.round((Math.max(1, Math.ceil(ms / 1000)) / 60) * LMV_USD_PER_MIN * 1e6) / 1e6 }]).then(() => {}, () => {});
  const j = lmvJudge(text, w!, q.level);
  const r = await save(j.result, j.heard).catch(() => null);
  if (!r) return oops;
  if (!r.ok) return [lmvText('這題剛剛已經記好了。')];
  if (r.result === 'unclear') return [lmvRetry(Number(r.more) || 1)];

  const out: any[] = [];
  const last = r.left === 0;
  let lead = '';
  const mine: LmvBtn[] = [];
  if (r.result === 'right') lead = `✅ 答對了，${w!.w}。`;
  else if (r.result === 'skip') lead = `這題先跳過，不算錯。答案是 ${w!.w}。`;
  else {
    const said = `我聽到的是「${j.heard.slice(0, 120)}」，`;
    mine.push({ label: '我念對了', data: `v:${q.set}:${q.slot}` });
    // 「聽發音」放在卡片上，不放快速回覆：從網頁回來時，「下一題」還在。
    out.push({
      ...lmvCard('❌ 這題再記一下', j.why === 'sentence' ? `${said}${w!.w} 對了，但句子只聽到一部分。整句是：\n${w!.en}\n三天後再考你一次。` : `${said}答案是 ${w!.w}。三天後再考你一次。`, [], { label: '🔊 聽發音', uri: lmvPage(q.set, w!.w) }),
      ...(last ? {} : lmvQuick([{ label: '下一題', data: `go:${q.set}`, voice: true }, ...mine])),
    });
  }
  if (!last) return out.length ? out : [await lmvAsk(uid, q.set, db, d, lead)];
  const total = await lmvCheckin(uid, db, d);
  const s = await lmvStateOf(db, uid, d.now).catch(() => null);
  const how = s ? lmvSuggest(s) : null;
  if (how) {
    out.push(lmvSuggestCard(how, s!.level));
    // 問過就重新算兩天，沒回答也不會每天問。
    await lmvRpc(db, 'lm_vocab_level', { p_user: uid, p_level: null, p_now: lmvIso(d.now + 1000) }).catch(() => null);
  }
  out.push(lmvText([lead, lmvDoneText(Number(r.right), Number(r.n), total)].filter(Boolean).join('\n\n'), mine));
  return out;
}

// ---------- 入口 ----------
/** 私訊的一個事件；不是英文的事就回 null。 */
export async function lmVocabOA(event: any, uid: string, db: any, d: LmvDeps): Promise<any[] | null> {
  if (event?.type === 'postback') {
    const p = String(event.postback?.data ?? '');
    return p.startsWith(LMV_POST) ? lmvTap(p.slice(LMV_POST.length), uid, db, d).catch(lmvBusy) : null;
  }
  if (event?.type !== 'message') return null;
  if (event.message?.type === 'audio') return lmvVoice(event, uid, db, d);
  if (event.message?.type !== 'text') return null;
  const text = String(event.message.text ?? '').trim().replace(/[。.!！~～]+$/, '');
  const said = lmvSay(text);
  if (said?.act === 'start') return lmVocabStart(uid, db, d).catch(lmvBusy);
  if (said) {
    // 沒在學的人說「取消英文練習」，可能是要改行程：照平常處理。
    if (!said.exact && !(await lmvStateOf(db, uid, d.now).catch(() => null))?.on) return null;
    return lmvStop(uid, db, d).catch(lmvBusy);
  }
  if (text === LMV_WIPE)
    return [lmvCard('刪除英文紀錄？', '會刪掉每一題的聽寫文字和對錯、學到第幾個字、難度和錄音同意，英文也會一起停掉。挑戰已經打過的卡還在，但下次會從第 1 個字、第 1 天重新開始。刪了就救不回來。', [{ label: '確定刪除', data: 'del' }, { label: '不要刪', data: 'nodel', main: true }])];
  const lv = /^英文難度\s*[:：]?\s*(低|中|高)?$/.exec(text);
  if (lv) return (lv[1] ? lmvLevel(uid, (Object.keys(LMV_LEVEL_NAME) as LmvLevel[]).find((k) => LMV_LEVEL_NAME[k] === lv[1])!, db, d) : lmvLevelAsk(uid, db, d)).catch(lmvBusy);
  return null;
}
/** 沒說「開始」「停止」、整句都在講練英文的短句（「英文練習」「我想練英文」）：名稱直接打開，不確定的先問；不是就回 null。
 * 挑戰、畫圖等正在一問一答的對話先收，剩下的才會走到這裡（aprico-secretary.ts）。讀不到資料就照平常處理。 */
export async function lmVocabTopic(text: string, uid: string, db: any, d: LmvDeps, chatting = false): Promise<any[] | null> {
  const topic = lmvTopic(text);
  if (!topic || (chatting && topic.act === 'ask')) return null;
  const s = await lmvStateOf(db, uid, d.now).catch(() => null);
  if (topic.act === 'ask') return s?.member && (s.on || (!topic.halt && !topic.weak)) ? [lmvAskCard(text, topic.halt)] : null;
  const out = s ? await lmVocabStart(uid, db, d).catch(() => null) : null;
  // 也可能只是想記一筆，留一個按鈕。
  return out && [...out.slice(0, -1), { ...out.at(-1), ...lmvQuick([lmvNoteBtn(text)]) }];
}
/** 「幫我記下來」按鈕帶的原句；不是這個按鈕就回空的。 */
export const lmvNoteOf = (event: any): string => {
  const p = event?.type === 'postback' ? String(event.postback?.data ?? '') : '';
  return p.startsWith(LMV_POST + LMV_NOTE) ? p.slice((LMV_POST + LMV_NOTE).length).trim() : '';
};
const lmvBusy = (e: any) => (console.warn('lm_vocab', String(e?.message ?? e).slice(0, 200)), [lmvText('英文暫時處理不了，請稍後再試一次。')]);
const lmvOff = () => [lmvText('英文還沒開始，說「開始英文」就會開始。')];

async function lmvStop(uid: string, db: any, d: LmvDeps) {
  const r = await lmvRpc(db, 'lm_vocab_stop', { p_user: uid, p_now: lmvIso(d.now) });
  if (!r?.ok) return lmvOff();
  return [lmvText(`好，今晚起不再送英文。想繼續就說「開始英文」，會從${r.open ? '還沒答完的那五個字' : `第 ${lmvNextNo(Number(r.pos) || 0)} 個字`}接下去。\n作答紀錄 30 天後自動刪除，想現在刪就說「刪除英文紀錄」。`)];
}
async function lmvLevelAsk(uid: string, db: any, d: LmvDeps) {
  const s = await lmvStateOf(db, uid, d.now);
  return s?.on ? [lmvLevelCard(s.level, 'lv')] : lmvOff();
}
async function lmvLevel(uid: string, level: LmvLevel, db: any, d: LmvDeps) {
  const r = await lmvRpc(db, 'lm_vocab_level', { p_user: uid, p_level: level, p_now: lmvIso(d.now) });
  return r?.ok ? [lmvText(`好，難度改成「${LMV_LEVEL_NAME[level]}」，下一題開始算。`)] : lmvOff();
}

async function lmvTap(p: string, uid: string, db: any, d: LmvDeps): Promise<any[]> {
  const [op, a, b] = p.split(':');
  const isLevel = (x: string): x is LmvLevel => x in LMV_LEVEL_NAME;
  if (op === 'mic') return [];
  if (op === 'open') return lmVocabStart(uid, db, d);
  if (op === 'stop') return lmvStop(uid, db, d);
  // 改成網頁以前送出去的卡片還留在聊天室裡。
  if (op === 'say' && lmvWord(a)) return [lmvMoved(a)];
  if (op === 's' && isLevel(a)) return lmvOpen(uid, a, null, db, d);
  if (op === 'c' && isLevel(b)) return lmvOpen(uid, b, a === 'y', db, d);
  if (op === 'lv' && isLevel(a)) return lmvLevel(uid, a, db, d);
  if (op === 'keep') return (await lmvRpc(db, 'lm_vocab_level', { p_user: uid, p_level: null, p_now: lmvIso(d.now) }), [lmvText('好，難度照舊。')]);
  if (op === 'go' && Number(a) > 0) return [await lmvAsk(uid, Number(a), db, d)];
  if (op === 'rest') {
    await db.from('lm_vocab_users').update({ lm_ask_at: null, lm_busy_at: null }).eq('lm_user_id', uid);
    return [lmvText('好，今晚送新單字之前都可以答，說「開始英文」就能接著答。')];
  }
  if (op === 'v' && Number(a) > 0 && Number(b) > 0) {
    const r = await lmvRpc(db, 'lm_vocab_void', { p_user: uid, p_set: Number(a), p_slot: Number(b), p_now: lmvIso(d.now) });
    if (!r?.ok) return [lmvText('這題已經處理過了。')];
    const text = `好，${r.word} 這題不計分，三天後再複習一次。`;
    return [r.left > 0 ? await lmvAsk(uid, Number(a), db, d, text) : lmvText(text)];
  }
  if (op === 'del') {
    await lmvRpc(db, 'lm_vocab_wipe', { p_user: uid, p_now: lmvIso(d.now) });
    return [lmvText('英文紀錄都刪掉了，也不會再送。LINE 聊天室裡的錄音要你自己刪。')];
  }
  if (op === 'nodel') return [lmvText('好，紀錄都還在。')];
  return [lmvText('這個按鈕已經過期了，說「開始英文」看現在的進度。')];
}

// ---------- 早晚排程（aprico-sec-tick.ts） ----------
/** 早上：有題目還沒答的人給作答卡。 */
export async function lmVocabMornings(db: any, who: string[], now: number): Promise<Map<string, any[]>> {
  return new Map((await lmvStates(db, who, now)).filter(lmvQuizOpen).map((s) => [s.user, [lmvQuizCard(s)]]));
}
/** 晚上：一張卡（五個字和單字網頁的入口）；一輪的最後一天前面多一張復盤卡，並接上下一輪。 */
export async function lmVocabNights(db: any, who: string[], now: number): Promise<Map<string, { text: string; cards: any[] }>> {
  const out = new Map<string, { text: string; cards: any[] }>();
  for (const s of await lmvStates(db, who, now)) {
    try {
      if (!s.on || !s.member) continue;
      const cards: any[] = [];
      let text = '';
      if (s.consent && s.ch?.status === 'active' && s.ch.end === s.today)
        cards.push(lmvWeekCard(await lmvRpc(db, 'lm_vocab_stats', { p_user: s.user, p_from: s.ch.start, p_to: s.ch.end }), s.level));
      if (lmvTonight(s) !== 'no') {
        const g = await lmvHand(db, s, now);
        text = g.again ? LMV_AGAIN : s.consent ? LMV_TONIGHT : LMV_TONIGHT_READ;
        cards.push(lmvCards(g.words, g.review, await lmvHero(db, g.words), g.id));
      }
      if (s.consent) await lmvRpc(db, 'lm_vocab_round', { p_user: s.user, p_now: lmvIso(now) });
      if (cards.length) out.set(s.user, { text, cards });
    } catch (e: any) {
      // 一個人出錯不影響其他人。
      console.warn('lm_vocab_night', String(e?.message ?? e).slice(0, 200));
    }
  }
  return out;
}
/** 每天一次：停止滿 30 天的作答紀錄刪掉。 */
export const lmVocabSweep = (db: any, now: number) => lmvRpc(db, 'lm_vocab_sweep', { p_now: lmvIso(now) });

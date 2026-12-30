// 語音轉短影音 (sv_): storage, Whisper, the AI calls, the member page's actions and the
// GitHub Actions worker's calls. The voice comes from LINE (a voice message longer than a
// minute) or from the member page (an upload); both become a job row, are written out, wait
// for the member to check the words, then wait for the worker. See aprico-sv-model.ts.
import { claudeText } from './metered-text.ts';
import { isPaidMember } from './aprico-sec-ics.ts';
import {
  fitPicks, segSeconds, svApplyEdit, svCleanPlan, svCleanReview, svMonth, svSegments, SV_KEEP_DAYS, SV_MAX_SOURCE, SV_MIN_SOURCE,
  SV_EXTRA_PRICE, SV_MONTH, SV_PLAN_INSTRUCTIONS, SV_PLAN_SCHEMA, SV_REVIEW_INSTRUCTIONS, SV_REVIEW_SCHEMA, SV_STYLES, SV_TRY_MONTH, type SvSeg,
} from './aprico-sv-model.ts';
import { svRecAction, svRecSegs } from './aprico-sv-rec.ts';
import { SV_REC_ACTIONS, SV_REC_PICK_MIN, svRecPicks } from './aprico-sv-rec-model.ts';

type Respond = (data: unknown, status?: number) => Response;
export type SvEnv = {
  aiKey: string;
  whisperKey: string;
  /** Fine-grained token with Actions: write on the repo; without it the worker's 10-minute schedule picks the job up. */
  ghToken?: string;
  push?: (to: string, messages: any[]) => Promise<unknown>;
  /** Keeps a promise running after the response (EdgeRuntime.waitUntil). */
  later?: (p: Promise<unknown>) => void;
  memberUrl: string;
  fetcher?: typeof fetch;
  now?: () => number;
};
export const SV_ACTIONS = ['sv_list', 'sv_get', 'sv_upload', 'sv_upload_done', 'sv_render', 'sv_delete', ...SV_REC_ACTIONS];
export const SV_BUCKET = 'line-oa-kit-sv';
const REPO = 'PTgamingLife/Aprico-LINE-OA-KIT';
const ID = /^[0-9a-f-]{36}$/;
export const AUDIO_TYPES = ['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg'];
export const jobs = (db: any) => db.from('line_oa_kit_sv_jobs');
export const file = (job: { line_user_id: string; id: string }, name: string) => `${job.line_user_id}/${job.id}/${name}`;
export const ext = (type: string) => (/mpeg/.test(type) ? 'mp3' : /wav/.test(type) ? 'wav' : /webm/.test(type) ? 'webm' : /ogg/.test(type) ? 'ogg' : 'm4a');
const monthStart = (now: number) => new Date(Date.parse(svMonth(now) + '-01T00:00:00+08:00')).toISOString();
export const stamp = (now: number) => new Date(now).toISOString();

export function svCard(title: string, body: string, url?: string, label = '打開確認頁') {
  return {
    type: 'flex',
    altText: `${title}：${body}`.slice(0, 400),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: '#E4E8FF', paddingAll: '12px', contents: [{ type: 'text', text: title, weight: 'bold', color: '#2B2A4A', wrap: true }] },
      body: { type: 'box', layout: 'vertical', contents: [{ type: 'text', text: body, wrap: true, color: '#2B2A4A', size: 'sm' }] },
      ...(url ? { footer: { type: 'box', layout: 'vertical', contents: [{ type: 'button', style: 'primary', color: '#6C63FF', action: { type: 'uri', label, uri: url } }] } } : {}),
    },
  };
}
const jobUrl = (env: SvEnv, id: string) => `${env.memberUrl}?tab=sv&job=${id}`;

const MADE = ['queued', 'rendering', 'done'];
/** Videos left: the month's (SV_MONTH, queued/being made/made, not bought ones) plus bought ones
 *  not used yet (line_oa_kit_sv_extras, any month); how many voices written out this month (a voice
 *  that failed before any text came out is not counted; 看稿錄音 has its own limit); and voices left (SV_TRY_MONTH plus one for
 *  each bought video not used yet, so a bought video always has a voice to come from). */
export async function svCounts(db: any, user: string, now: number) {
  const [{ count: made }, { count: tried }, { count: bought }, { count: used }] = await Promise.all([
    jobs(db).select('id', { count: 'exact', head: true }).eq('line_user_id', user).eq('month', svMonth(now)).eq('extra', false).in('status', MADE),
    jobs(db).select('id', { count: 'exact', head: true }).eq('line_user_id', user).in('source', ['line', 'upload']).gte('created_at', monthStart(now)).or('status.neq.failed,segs.neq.[]'),
    db.from('line_oa_kit_sv_extras').select('order_id', { count: 'exact', head: true }).eq('line_user_id', user),
    jobs(db).select('id', { count: 'exact', head: true }).eq('line_user_id', user).eq('extra', true).in('status', MADE),
  ]);
  const month = Math.max(0, SV_MONTH - (made ?? 0)),
    extra = Math.max(0, (bought ?? 0) - (used ?? 0));
  return { month, extra, left: month + extra, tried: tried ?? 0, voices: Math.max(0, SV_TRY_MONTH + extra - (tried ?? 0)) };
}

async function askJson(env: SvEnv, instructions: string, input: unknown, schema: Record<string, unknown>, tokens: number) {
  if (!env.aiKey) return null;
  try {
    const r = await claudeText(env.aiKey, { instructions, input: JSON.stringify(input), schema, slow: true }, tokens, env.fetcher ?? fetch);
    return JSON.parse(r.text);
  } catch {
    return null;
  }
}

/** Whisper, then 皮可 tidies the words and marks 30–60 s. The job ends in review (or failed). */
export async function svTranscribe(db: any, job: any, env: SvEnv) {
  // 看稿錄音失敗就退回「錄好了」：錄音還在，可以再試或重錄。
  const rec = job.source === 'record';
  const fail = (error: string) => jobs(db).update({ status: rec ? 'recorded' : 'failed', error, updated_at: stamp(env.now?.() ?? Date.now()) }).eq('id', job.id);
  const { data: blob } = await db.storage.from(SV_BUCKET).download(file(job, 'voice.' + ext(job.audio_type)));
  if (!blob) return (await fail('找不到語音檔'), false);
  const form = new FormData();
  form.append('file', new File([blob], 'voice.' + ext(job.audio_type), { type: job.audio_type }));
  form.append('model', 'whisper-1');
  form.append('response_format', 'verbose_json');
  if (rec) for (const g of ['word', 'segment']) form.append('timestamp_granularities[]', g); // 逐字時間才能對上稿子的每一句
  form.append('language', 'zh');
  form.append('prompt', '以下是台灣繁體中文的口語分享，有標點符號。');
  const r = await (env.fetcher ?? fetch)('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.whisperKey },
    body: form,
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  }).catch(() => null);
  if (!r?.ok) return (await fail('語音辨識暫時失敗'), false);
  const whisper = await r.json().catch(() => null);
  const seconds = Number(whisper?.duration) || 0;
  const aligned = rec ? svRecSegs(job.sv_script, whisper) : null;
  if (aligned && !aligned.free) {
    await jobs(db)
      .update({ status: 'review', segs: aligned.segs, title: aligned.title, seconds: Math.round(seconds), error: '', updated_at: stamp(env.now?.() ?? Date.now()) })
      .eq('id', job.id);
    return true;
  }
  const segs = svSegments(whisper);
  const said = segs.reduce((a, s) => a + segSeconds(s), 0);
  if (rec && said < 5) return (await fail('聽不太出內容，請換個安靜的地方重錄'), false);
  if (!rec && (seconds < SV_MIN_SOURCE - 5 || seconds > SV_MAX_SOURCE + 10)) return (await fail(`語音要 1–10 分鐘（這段 ${Math.round(seconds)} 秒）`), false);
  if (!rec && said < 30) return (await fail('聽不太出內容，請換個安靜的地方再錄一次'), false);
  const out = await askJson(env, SV_REVIEW_INSTRUCTIONS, { sentences: segs.map((s) => ({ i: s.i, sec: Math.round(segSeconds(s) * 10) / 10, text: s.text })) }, SV_REVIEW_SCHEMA, 8000);
  const review = out ? svCleanReview(out, segs) : { title: '', segs: fitPicks(segs) };
  if (rec) review.segs = svRecPicks(review.segs.map((s) => ({ ...s, pick: true }))); // 唸的和稿子不同：用唸的字，整段都先勾
  await jobs(db)
    .update({ status: 'review', segs: review.segs, title: review.title, seconds: Math.round(seconds), error: '', updated_at: stamp(env.now?.() ?? Date.now()) })
    .eq('id', job.id);
  return true;
}

/** A voice message in the 1:1 chat. Shorter than a minute: not ours (false). */
export async function svFromLine(
  event: any,
  userId: string,
  db: any,
  env: SvEnv & { reply: (...m: any[]) => Promise<unknown>; audio?: (id: string) => Promise<{ bytes: Uint8Array; type: string } | null> },
) {
  if (event?.message?.type !== 'audio') return false;
  const seconds = Number(event.message.duration) / 1000;
  if (!(seconds >= SV_MIN_SOURCE)) return false;
  const now = env.now?.() ?? Date.now();
  if (!(await isPaidMember(db, userId, now))) {
    await env.reply(svCard('🎬 語音轉短影音', '超過 1 分鐘的語音，皮可可以幫你剪成 30–60 秒的直式短影音。這是會員功能。', env.memberUrl, '打開會員中心'));
    return true;
  }
  if (seconds > SV_MAX_SOURCE) return (await env.reply(svCard('語音太長了', `短影音最長收 ${SV_MAX_SOURCE / 60} 分鐘的語音，請分段再傳。`)), true);
  if (!(await svCounts(db, userId, now)).voices)
    return (await env.reply(svCard('這個月的語音整理用完了', `每月可以整理 ${SV_TRY_MONTH} 段語音，加購 1 支影片就多 1 段，或下個月再來。`, env.memberUrl + '?tab=sv', '打開會員中心')), true);
  const { data: job } = await jobs(db).insert([{ line_user_id: userId, source: 'line', status: 'transcribing', seconds: Math.round(seconds), audio_type: 'audio/m4a' }]).select('*').single();
  if (!job) return (await env.reply(svCard('暫時收不到語音', '請稍後再傳一次。')), true);
  const m = Math.floor(seconds / 60),
    s = Math.round(seconds % 60);
  await env.reply({ type: 'text', text: `🎙️ 收到 ${m} 分 ${s} 秒的語音，皮可正在整理文字稿，大約 1 分鐘後傳給你確認。` });
  const got = await env.audio?.(event.message.id).catch(() => null);
  const up = got ? await db.storage.from(SV_BUCKET).upload(file(job, 'voice.m4a'), got.bytes, { contentType: 'audio/m4a', upsert: true }) : null;
  const ok = !!up && !up.error && (await svTranscribe(db, job, env));
  if (!ok && (!up || up.error)) await jobs(db).update({ status: 'failed', error: '下載語音失敗' }).eq('id', job.id);
  await env.push?.(userId, [
    ok
      ? svCard('📝 文字稿好了', '皮可已經挑好 30–60 秒的精華。打開確認文字和段落、選一個風格，就開始製作。', jobUrl(env, job.id))
      : svCard('語音整理失敗', '這段沒有扣額度，可以再傳一次，或到會員中心上傳。', jobUrl(env, job.id), '查看'),
  ]);
  return true;
}

async function dispatch(env: SvEnv) {
  if (!env.ghToken) return;
  await (env.fetcher ?? fetch)(`https://api.github.com/repos/${REPO}/actions/workflows/short-video.yml/dispatches`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.ghToken, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main' }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
}
export const signed = async (db: any, path: string, sec: number) => (await db.storage.from(SV_BUCKET).createSignedUrl(path, sec))?.data?.signedUrl ?? '';
const view = (j: any) => ({
  id: j.id, status: j.status, source: j.source, title: j.title, seconds: Number(j.seconds), style: j.style, error: j.error, createdAt: j.created_at, done: j.video_ok,
});

export async function svAction(b: any, db: any, subject: string, respond: Respond, env: SvEnv) {
  const now = env.now?.() ?? Date.now();
  if (b.action === 'sv_list') {
    const [{ data }, counts, paid] = await Promise.all([
      jobs(db).select('id,status,source,title,seconds,style,error,created_at,video_ok').eq('line_user_id', subject).not('status', 'in', '(script,recorded)').order('created_at', { ascending: false }).limit(20),
      svCounts(db, subject, now),
      isPaidMember(db, subject, now),
    ]);
    return respond({ jobs: (data ?? []).map(view), left: counts.left, month: counts.month, extra: counts.extra, voices: counts.voices, price: SV_EXTRA_PRICE, paid });
  }
  if (SV_REC_ACTIONS.includes(b.action)) return await svRecAction(b, db, subject, respond, env);
  if (b.action === 'sv_upload') {
    if (!(await isPaidMember(db, subject, now))) return respond({ error: '語音轉短影音是會員功能。', code: 'NOT_MEMBER' }, 403);
    const seconds = Number(b.seconds),
      type = AUDIO_TYPES.includes(b.type) ? b.type : '';
    if (!type) return respond({ error: '請選 m4a、mp3、wav 等語音檔。' }, 400);
    if (!(seconds >= SV_MIN_SOURCE && seconds <= SV_MAX_SOURCE)) return respond({ error: '語音要 1–10 分鐘。' }, 400);
    if (!(await svCounts(db, subject, now)).voices) return respond({ error: `這個月的 ${SV_TRY_MONTH} 段語音整理用完了，加購 1 支影片就多 1 段，或下個月再來。` }, 429);
    const { data: job } = await jobs(db).insert([{ line_user_id: subject, source: 'upload', status: 'uploading', seconds: Math.round(seconds), audio_type: type }]).select('*').single();
    if (!job) return respond({ error: '暫時無法上傳，請稍後再試' }, 503);
    const { data: up } = await db.storage.from(SV_BUCKET).createSignedUploadUrl(file(job, 'voice.' + ext(type)));
    if (!up?.signedUrl) return respond({ error: '暫時無法上傳，請稍後再試' }, 503);
    return respond({ id: job.id, url: up.signedUrl });
  }
  if (typeof b.id !== 'string' || !ID.test(b.id)) return respond({ error: '找不到這支短影音' }, 404);
  const { data: job } = await jobs(db).select('*').eq('id', b.id).eq('line_user_id', subject).limit(1).maybeSingle();
  if (!job) return respond({ error: '找不到這支短影音' }, 404);
  if (b.action === 'sv_get') {
    const [audioUrl, videoUrl, coverUrl] = await Promise.all([
      ['uploading', 'script'].includes(job.status) ? '' : signed(db, file(job, 'voice.' + ext(job.audio_type)), 3600),
      job.video_ok ? signed(db, file(job, 'video.mp4'), 3600) : '',
      job.video_ok ? signed(db, file(job, 'cover.jpg'), 3600) : '',
    ]);
    const { left, month, extra } = await svCounts(db, subject, now);
    return respond({ job: { ...view(job), segs: job.segs ?? [] }, audioUrl, videoUrl, coverUrl, left, month, extra, price: SV_EXTRA_PRICE });
  }
  if (b.action === 'sv_delete') {
    await db.storage.from(SV_BUCKET).remove(['voice.' + ext(job.audio_type), 'video.mp4', 'cover.jpg'].map((n) => file(job, n)));
    const { error } = await jobs(db).delete().eq('id', job.id);
    return error ? respond({ error: '暫時無法刪除' }, 503) : respond({ ok: true });
  }
  if (b.action === 'sv_upload_done') {
    if (job.status !== 'uploading') return respond({ job: view(job) });
    await jobs(db).update({ status: 'transcribing', updated_at: stamp(now) }).eq('id', job.id);
    const work = svTranscribe(db, job, env).catch(() => jobs(db).update({ status: 'failed', error: '語音辨識暫時失敗' }).eq('id', job.id));
    if (env.later) env.later(work);
    else await work;
    return respond({ job: { ...view(job), status: 'transcribing' } });
  }
  // sv_render: the member's words, picks, title and look → the cards → the worker's queue.
  if (!['review', 'failed'].includes(job.status) || !Array.isArray(job.segs) || !job.segs.length) return respond({ error: '這支現在不能製作' }, 409);
  if (!(await isPaidMember(db, subject, now))) return respond({ error: '語音轉短影音是會員功能。', code: 'NOT_MEMBER' }, 403);
  if (!SV_STYLES.includes(b.style)) return respond({ error: '請選一個風格' }, 400);
  // The month's first, then a bought one (extra = true; a failed one is not counted and can be made again).
  const counts = await svCounts(db, subject, now);
  if (counts.left <= 0) return respond({ error: `這個月的 ${SV_MONTH} 支已經用完了，可以加購 1 支 NT$${SV_EXTRA_PRICE}。`, code: 'SV_BUY' }, 429);
  const extra = counts.month <= 0;
  const edit = svApplyEdit(job.segs as SvSeg[], b.segs, job.source === 'record' ? SV_REC_PICK_MIN : undefined);
  if (edit.error) return respond({ error: edit.error }, 400);
  const title = String(b.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 20) || job.title || '我想說的事';
  const chosen = edit.segs.filter((s) => s.pick);
  const out = await askJson(env, SV_PLAN_INSTRUCTIONS, { title, sentences: chosen.map((s) => ({ i: s.i, sec: Math.round(segSeconds(s) * 10) / 10, text: s.text })) }, SV_PLAN_SCHEMA, 4000);
  const plan = svCleanPlan(out ?? {}, title, chosen);
  const { error } = await jobs(db)
    .update({ status: 'queued', segs: edit.segs, title, style: b.style, plan, month: svMonth(now), extra, error: '', tries: 0, video_ok: false, updated_at: stamp(now) })
    .eq('id', job.id)
    .in('status', ['review', 'failed']);
  if (error) return respond({ error: '暫時無法開始製作，請稍後再試' }, 503);
  await dispatch(env);
  return respond({ job: { ...view(job), status: 'queued' }, left: (await svCounts(db, subject, now)).left });
}

// ── The GitHub Actions worker (authenticated with LINE_OA_KIT_SV_WORKER_KEY by the caller) ──
const STALE_MS = 30 * 60 * 1000;
export async function svWorker(b: any, db: any, respond: Respond, env: SvEnv) {
  const now = env.now?.() ?? Date.now();
  if (b.op === 'peek') {
    const { count } = await jobs(db)
      .select('id', { count: 'exact', head: true })
      .or(`status.eq.queued,and(status.eq.rendering,updated_at.lt.${stamp(now - STALE_MS)})`)
      .lt('tries', 3);
    return respond({ waiting: count ?? 0 });
  }
  if (b.op === 'claim') {
    // Old jobs go first: finished videos are kept SV_KEEP_DAYS.
    const { data: old } = await jobs(db).select('id,line_user_id,audio_type').lt('created_at', stamp(now - SV_KEEP_DAYS * 86400000)).limit(10);
    for (const j of old ?? []) {
      await db.storage.from(SV_BUCKET).remove(['voice.' + ext(j.audio_type), 'video.mp4', 'cover.jpg'].map((n) => file(j, n)));
      await jobs(db).delete().eq('id', j.id);
    }
    const { data: next } = await jobs(db)
      .select('*')
      .or(`status.eq.queued,and(status.eq.rendering,updated_at.lt.${stamp(now - STALE_MS)})`)
      .lt('tries', 3)
      .order('updated_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!next) return respond({ job: null });
    const { data: got } = await jobs(db)
      .update({ status: 'rendering', tries: next.tries + 1, updated_at: stamp(now) })
      .eq('id', next.id)
      .eq('updated_at', next.updated_at)
      .select('id');
    if (!got?.length) return respond({ job: null, retry: true });
    const store = db.storage.from(SV_BUCKET);
    const [audioUrl, video, cover] = await Promise.all([
      signed(db, file(next, 'voice.' + ext(next.audio_type)), 3600),
      store.createSignedUploadUrl(file(next, 'video.mp4'), { upsert: true }),
      store.createSignedUploadUrl(file(next, 'cover.jpg'), { upsert: true }),
    ]);
    return respond({
      job: {
        id: next.id, style: next.style, title: next.title, plan: next.plan,
        segs: (next.segs as SvSeg[]).filter((s) => s.pick).map((s) => ({ i: s.i, start: s.start, end: s.end, text: s.text })),
        audioUrl, videoUpload: video?.data?.signedUrl ?? '', coverUpload: cover?.data?.signedUrl ?? '',
      },
    });
  }
  if (typeof b.id !== 'string' || !ID.test(b.id)) return respond({ error: 'bad id' }, 400);
  const { data: job } = await jobs(db).select('*').eq('id', b.id).eq('status', 'rendering').limit(1).maybeSingle();
  if (!job) return respond({ error: 'not rendering' }, 409);
  if (b.op === 'done') {
    await jobs(db).update({ status: 'done', video_ok: true, rendered_at: stamp(now), updated_at: stamp(now), error: '' }).eq('id', job.id);
    const keep = SV_KEEP_DAYS * 86400;
    const [video, cover] = await Promise.all([signed(db, file(job, 'video.mp4'), keep), signed(db, file(job, 'cover.jpg'), keep)]);
    if (video && cover)
      await env.push?.(job.line_user_id, [
        { type: 'video', originalContentUrl: video, previewImageUrl: cover },
        svCard('🎬 短影音做好了', `「${job.title}」做好了，可以直接轉傳。會員中心的「短影音」保留 ${SV_KEEP_DAYS} 天，可以下載。`, jobUrl(env, job.id), '打開短影音'),
      ]).catch(() => null);
    return respond({ ok: true });
  }
  if (b.op === 'fail') {
    const error = String(b.error ?? '').slice(0, 120) || '製作失敗';
    const last = job.tries >= 3;
    await jobs(db).update({ status: last ? 'failed' : 'queued', error, updated_at: stamp(now) }).eq('id', job.id);
    if (last) await env.push?.(job.line_user_id, [svCard('短影音製作失敗', '這支沒有扣額度，可以打開再製作一次。', jobUrl(env, job.id), '查看')]).catch(() => null);
    return respond({ ok: true });
  }
  return respond({ error: 'bad op' }, 400);
}

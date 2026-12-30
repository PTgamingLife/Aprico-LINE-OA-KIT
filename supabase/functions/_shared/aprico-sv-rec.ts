// 看稿錄音 (sv_rec_)：會員貼稿 → 一篇一篇錄 → 勾選要做的 → 只有勾選的才聽寫，之後和語音檔走同一條路
// （確認頁 → 排隊 → 製作）。稿子和錄音放在 line_oa_kit_sv_jobs（source = record），錄音直接傳到私有儲存空間。
import { isPaidMember } from './aprico-sec-ics.ts';
import { AUDIO_TYPES, ext, file, jobs, signed, stamp, SV_BUCKET, svCounts, svTranscribe, type SvEnv } from './aprico-sv.ts';
import { svAlign, SV_REC_BATCH, SV_REC_KEEP, svRecPicks, svRecScript, svRecTitle } from './aprico-sv-rec-model.ts';

type Respond = (data: unknown, status?: number) => Response;
const ID = /^[0-9a-f-]{36}$/;
const OPEN = ['script', 'recorded'];
const BUSY = ['transcribing', 'review'];
const LATER = '暫時無法使用，請稍後再試';

/** 聽寫結果對上稿子。free：唸的和稿子幾乎不同，交回去用聽到的字。 */
export function svRecSegs(script: string, whisper: any) {
  const { segs, free } = svAlign(script, whisper);
  return { segs: svRecPicks(segs), free: free || !segs.some((s) => s.pick), title: svRecTitle(script) };
}

/** 還可以勾幾支：剩下的支數扣掉已經在整理、等確認的錄音。 */
async function slots(db: any, user: string, now: number) {
  const [counts, { count }] = await Promise.all([
    svCounts(db, user, now),
    jobs(db).select('id', { count: 'exact', head: true }).eq('line_user_id', user).eq('source', 'record').in('status', BUSY),
  ]);
  return { left: counts.left, waiting: count ?? 0, slots: Math.max(0, counts.left - (count ?? 0)) };
}

export async function svRecAction(b: any, db: any, subject: string, respond: Respond, env: SvEnv) {
  const now = env.now?.() ?? Date.now();
  const mine = () => jobs(db).select('*').eq('line_user_id', subject).eq('source', 'record').in('status', OPEN);
  const paid = await isPaidMember(db, subject, now);

  if (b.action === 'sv_rec_list') {
    // 聽寫卡住超過 10 分鐘的退回「錄好了」，不會一直佔著一支。
    await jobs(db).update({ status: 'recorded', error: '整理沒有完成，請再試一次', updated_at: stamp(now) }).eq('line_user_id', subject).eq('source', 'record').eq('status', 'transcribing').lt('updated_at', stamp(now - 10 * 60000));
    const [{ data }, s] = await Promise.all([mine().order('created_at', { ascending: true }).order('sv_order', { ascending: true }).limit(SV_REC_KEEP), slots(db, subject, now)]);
    const rows = await Promise.all((data ?? []).map(async (j: any) => ({
      id: j.id, status: j.status, script: j.sv_script, seconds: Number(j.seconds), error: j.error, createdAt: j.created_at,
      audioUrl: j.status === 'recorded' ? await signed(db, file(j, 'voice.' + ext(j.audio_type)), 3600) : '',
    })));
    return respond({ rows, paid, ...s });
  }
  if (!paid) return respond({ error: '錄短影音是會員功能。', code: 'NOT_MEMBER' }, 403);

  if (b.action === 'sv_rec_save') {
    const list = Array.isArray(b.scripts) ? b.scripts : [];
    if (!list.length) return respond({ error: '請先貼上稿子' }, 400);
    if (list.length > SV_REC_BATCH) return respond({ error: `一次最多 ${SV_REC_BATCH} 篇` }, 400);
    const scripts = list.map(svRecScript);
    const bad = scripts.findIndex((s: { error?: string }) => s.error);
    if (bad >= 0) return respond({ error: `第 ${bad + 1} 篇：${scripts[bad].error}` }, 400);
    const { count } = await jobs(db).select('id', { count: 'exact', head: true }).eq('line_user_id', subject).eq('source', 'record').in('status', OPEN);
    if ((count ?? 0) + list.length > SV_REC_KEEP) return respond({ error: `最多留 ${SV_REC_KEEP} 篇還沒製作的，請先刪掉不要的。` }, 429);
    const { error } = await jobs(db).insert(scripts.map((s: { text: string }, i: number) => ({ line_user_id: subject, source: 'record', status: 'script', sv_script: s.text, sv_order: i })));
    return error ? respond({ error: LATER }, 503) : respond({ ok: true });
  }

  if (b.action === 'sv_rec_pick') {
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).filter((x: unknown) => typeof x === 'string' && ID.test(x)))].slice(0, SV_REC_KEEP);
    if (!ids.length) return respond({ error: '請先勾選要製作的錄音' }, 400);
    const s = await slots(db, subject, now);
    if (ids.length > s.slots)
      return respond({ error: s.waiting ? `還可以選 ${s.slots} 支，另外有 ${s.waiting} 支等你確認。` : `還可以做 ${s.slots} 支，請少選一點或加購。`, code: 'SV_BUY' }, 429);
    // 先換狀態再聽寫：連按兩次只會有一次拿到同一篇。
    const { data: got, error } = await jobs(db).update({ status: 'transcribing', error: '', updated_at: stamp(now) }).eq('line_user_id', subject).eq('source', 'record').eq('status', 'recorded').in('id', ids).select('*');
    if (error) return respond({ error: LATER }, 503);
    const work = Promise.all((got ?? []).map((job: any) =>
      svTranscribe(db, job, env).catch(() => jobs(db).update({ status: 'recorded', error: '語音辨識暫時失敗' }).eq('id', job.id))));
    if (env.later) env.later(work);
    else await work;
    return respond({ ids: (got ?? []).map((j: any) => j.id) });
  }

  // 以下都是針對一篇。
  if (typeof b.id !== 'string' || !ID.test(b.id)) return respond({ error: '找不到這一篇' }, 404);
  const { data: job } = await mine().eq('id', b.id).limit(1).maybeSingle();
  if (!job) return respond({ error: '找不到這一篇，可能已經在製作了' }, 404);
  const change = async (row: Record<string, unknown>) => {
    const { data, error } = await jobs(db).update({ ...row, updated_at: stamp(now) }).eq('id', job.id).in('status', OPEN).select('id');
    return error ? respond({ error: LATER }, 503) : data?.length ? respond({ ok: true }) : respond({ error: '這一篇已經在製作了' }, 409);
  };
  if (b.action === 'sv_rec_edit') {
    const s = svRecScript(b.script);
    return s.error ? respond({ error: s.error }, 400) : await change({ sv_script: s.text });
  }
  const type = AUDIO_TYPES.includes(b.type) ? b.type : '';
  if (!type) return respond({ error: '這支手機的錄音格式不支援' }, 400);
  const name = 'voice.' + ext(type);
  if (b.action === 'sv_rec_upload') {
    const { data: up } = await db.storage.from(SV_BUCKET).createSignedUploadUrl(file(job, name), { upsert: true });
    return up?.signedUrl ? respond({ url: up.signedUrl }) : respond({ error: '暫時無法上傳，請稍後再試' }, 503);
  }
  // sv_rec_done：確認檔案真的到了，才算錄好。
  const { data: found } = await db.storage.from(SV_BUCKET).list(`${subject}/${job.id}`, { search: name });
  if (!(found ?? []).some((f: any) => f.name === name && !(f.metadata?.size === 0))) return respond({ error: '錄音還沒傳完，請再試一次' }, 409);
  const old = 'voice.' + ext(job.audio_type);
  if (job.status === 'recorded' && old !== name) await db.storage.from(SV_BUCKET).remove([file(job, old)]);
  const seconds = Math.round(Number(b.seconds));
  return await change({ status: 'recorded', audio_type: type, seconds: seconds > 0 ? Math.min(900, seconds) : 0, error: '' });
}

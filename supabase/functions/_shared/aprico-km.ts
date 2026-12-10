// 專注訓練 (focus/): the member side. Paid members only, each query scoped to the verified LINE user.
//   * fq_load / fq_save: the 戰場 save (one row each).
//   * km_home: this week's theme, today's conversation, the 對話庫存 (their own, only they read it).
//   * km_turn: their answer in, 皮可's next question out (once a day, not on Sundays, not counted).
//   * km_finish: their one-sentence summary; the day's conversation is done.
//   * km_vote: today's 為今天的美好投票 — one of the three ideas, changeable until midnight.
//   * km_share / km_nominate / km_pick: 分享想法, 自薦審核員, 審核外部內容 (aprico-km-ext.ts).
import { claudeText } from './metered-text.ts';
import { isPaidMember } from './aprico-sec-ics.ts';
import { weekOf } from './aprico-km-synth-model.ts';
import { extAction, extHome } from './aprico-km-ext.ts';
import {
  KM_INSTRUCTIONS, KM_MAX_ANSWERS, KM_MIN_ANSWERS, KM_OWN, KM_REASON_MAX, KM_SCHEMA, KM_SUMMARY_ASK, KM_WARM_INSTRUCTIONS,
  KM_WARM_SCHEMA, type KmTurn, kmAddDays, kmAnswered, kmCleanNext, kmCleanWarm, kmEnergy, kmEnergyAsk, kmIsSunday,
  kmItemsText, kmReasonAsk, kmTalk, kmThemeOf, kmToday,
} from './aprico-km-model.ts';

type Respond = (data: unknown, status?: number) => Response;
export const KM_ACTIONS = ['fq_load', 'fq_save', 'km_home', 'km_turn', 'km_finish', 'km_vote', 'km_share', 'km_nominate', 'km_pick'];
const EXT_ACTIONS = ['km_share', 'km_nominate', 'km_pick'];
type Ctx = { owner?: string; name?: string };
const FQ_MAX_BYTES = 100_000;
const DIALOGUE_COLS = 'id,day,theme,item,turns,summary,status';
const themeView = (day: string) => {
  const t = kmThemeOf(day);
  return { key: t.key, name: t.name, why: t.why };
};
/** What the page shows of one conversation; the next question waits at the end of `turns`. */
const view = (d: any) =>
  d && { day: d.day, theme: d.theme, item: d.item, turns: d.turns ?? [], summary: d.summary, status: d.status };

async function todayRow(db: any, subject: string, day: string) {
  const { data } = await db.from('line_oa_kit_km_dialogues').select(DIALOGUE_COLS).eq('line_user_id', subject).eq('day', day).limit(1).maybeSingle();
  return data;
}

async function home(db: any, subject: string, now: number, respond: Respond, ctx: Ctx) {
  const day = kmToday(now);
  const { data, error } = await db
    .from('line_oa_kit_km_dialogues')
    .select(DIALOGUE_COLS)
    .eq('line_user_id', subject)
    .order('day', { ascending: false })
    .limit(60);
  if (error) return respond({ error: '暫時無法讀取，請稍後再試' }, 503);
  const rows = (data ?? []) as any[];
  const [{ data: syn }, { data: vote }, { data: cheer }, ext] = await Promise.all([
    db.from('line_oa_kit_km_syntheses').select('ideas').eq('vote_day', day).limit(1).maybeSingle(),
    db.from('line_oa_kit_km_votes').select('idea').eq('vote_day', day).eq('line_user_id', subject).limit(1).maybeSingle(),
    db.from('line_oa_kit_km_cheers').select('text').eq('week', weekOf(day)).eq('line_user_id', subject).limit(1).maybeSingle(),
    extHome(db, subject, ctx.owner ?? '', day),
  ]);
  return respond({
    // Only what to read and pick: no counts, no scores, no authors.
    ideas: ((syn?.ideas ?? []) as any[]).map((i) => ({ title: i.title, body: i.body, action: i.action, ...(i.share ? { share: true, by: i.by || '' } : {}) })),
    myVote: Number.isInteger(vote?.idea) ? vote.idea : null,
    cheer: cheer?.text ?? '',
    day,
    sunday: kmIsSunday(day),
    theme: themeView(day),
    today: view(rows.find((r) => r.day === day) ?? null),
    archive: rows.filter((r) => r.status === 'done').map(view),
    ...ext,
  });
}

/** 行程 a week back and ahead, open 待辦. */
const weekItems = (db: any, subject: string, day: string) =>
  db
    .from('line_oa_kit_sec_events')
    .select('kind,day,time,title')
    .eq('line_user_id', subject)
    .eq('archived', false)
    .in('kind', ['event', 'todo'])
    .gte('day', kmAddDays(day, -7))
    .lte('day', kmAddDays(day, 7))
    .order('day', { ascending: true })
    .limit(40);

async function askJson(aiKey: string, instructions: string, input: unknown, schema: any, fetcher: typeof fetch) {
  const r: any = await claudeText(aiKey, { instructions, input: JSON.stringify(input), schema }, 400, fetcher).catch(() => null);
  try {
    return r?.text ? JSON.parse(r.text) : null;
  } catch {
    return null;
  }
}

/** 開頭選擇題 1 or 2, from the theme and today's 行程 (null when the AI fails: the fixed one is used). */
async function warmQuestion(db: any, aiKey: string, subject: string, day: string, turns: KmTurn[], fetcher: typeof fetch) {
  const { data: items } = await weekItems(db, subject, day);
  const today = ((items ?? []) as any[]).filter((r) => r.kind !== 'event' || r.day === day);
  const first = turns.find((t) => t.pick);
  const step = first?.a ? 2 : 1;
  const out = await askJson(
    aiKey,
    KM_WARM_INSTRUCTIONS,
    { today: day, theme: kmThemeOf(day).name, list: kmItemsText(today), step, ...(step === 2 ? { first: { q: first!.q, tapped: first!.a } } : {}) },
    KM_WARM_SCHEMA,
    fetcher,
  );
  return kmCleanWarm(out, step);
}

/** 皮可's next question from the conversation so far. */
async function nextQuestion(db: any, aiKey: string, subject: string, day: string, turns: KmTurn[], fetcher: typeof fetch) {
  const [{ data: items }, { data: past }] = await Promise.all([
    weekItems(db, subject, day),
    db.from('line_oa_kit_km_dialogues').select('day,item,turns,summary').eq('line_user_id', subject).lt('day', day).order('day', { ascending: false }).limit(5),
  ]);
  const prev = (past ?? []) as any[];
  const answers = prev.flatMap((d) => kmTalk(d.turns ?? []).map((t) => t.a)).filter(Boolean);
  const yesterday = prev.find((d) => d.day === kmAddDays(day, -1) && d.item);
  const theme = kmThemeOf(day);
  const out = await askJson(
    aiKey,
    KM_INSTRUCTIONS,
    {
      today: day,
      theme: theme.name,
      energy: kmEnergy(turns),
      list: kmItemsText((items ?? []) as any[]),
      yesterday: yesterday ? { picked: yesterday.item, summary: yesterday.summary } : null,
      usual_answer_length: answers.length ? Math.round(answers.reduce((n, a) => n + a.length, 0) / answers.length) : null,
      conversation: kmTalk(turns),
    },
    KM_SCHEMA,
    fetcher,
  );
  return out ? kmCleanNext(out, kmAnswered(turns)) : null;
}

async function turn(b: any, db: any, subject: string, aiKey: string, now: number, fetcher: typeof fetch, respond: Respond) {
  const day = kmToday(now);
  if (kmIsSunday(day)) return respond({ error: '週日休息，不開新的對話；可以去投票，看看這週的自己。' }, 409);
  const answer = typeof b.answer === 'string' ? b.answer.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  const row = await todayRow(db, subject, day);
  if (row?.status === 'done') return respond({ error: '今天的對話已經完成了' }, 409);
  const turns: KmTurn[] = Array.isArray(row?.turns)
    ? row.turns.map((t: any) => ({
        q: String(t?.q ?? ''),
        a: String(t?.a ?? ''),
        ...(t?.pick ? { pick: true, choices: Array.isArray(t.choices) ? t.choices.map(String) : [] } : {}),
      }))
    : [];
  const last = turns[turns.length - 1];
  if (last?.q === KM_SUMMARY_ASK) return respond({ error: '請在下面寫一句總結' }, 409);
  const save = async (item: string) => {
    const patch = { item, turns, updated_at: new Date(now).toISOString() };
    const res = row
      ? await db.from('line_oa_kit_km_dialogues').update(patch).eq('id', row.id).eq('line_user_id', subject)
      : await db.from('line_oa_kit_km_dialogues').insert([{ line_user_id: subject, day, theme: kmThemeOf(day).key, ...patch }]);
    if (res.error) return respond({ error: '暫時無法儲存，請稍後再試' }, 503);
    return respond({ today: view({ ...(row ?? { day, theme: kmThemeOf(day).key, summary: '', status: 'open' }), ...patch }) });
  };
  // 開頭兩題選擇題 (no AI): today's energy, then what made it so.
  if (!turns.length) {
    turns.push((await warmQuestion(db, aiKey, subject, day, turns, fetcher)) ?? kmEnergyAsk(kmThemeOf(day).key));
    return save('');
  }
  if (last && !last.a) {
    if (!answer) return respond({ today: view(row) }); // reopened: the question is still waiting
    if (last.pick) {
      const level = (last.choices ?? []).indexOf(answer);
      const energy = turns.filter((t) => t.pick).length === 1; // the energy question takes no own words
      if (answer === KM_OWN || (level < 0 && energy)) return respond({ error: '請從選項裡選一個' }, 400);
      last.a = level < 0 ? answer.slice(0, KM_REASON_MAX) : answer;
      if (energy) {
        turns.push((await warmQuestion(db, aiKey, subject, day, turns, fetcher)) ?? kmReasonAsk(level));
        return save(row?.item ?? '');
      }
    } else last.a = answer;
  }
  let item = row?.item ?? '';
  const answered = kmAnswered(turns);
  let next: { question: string; item: string; ready: boolean } | null = null;
  if (answered < KM_MAX_ANSWERS) {
    next = await nextQuestion(db, aiKey, subject, day, turns, fetcher);
    if (!next) return respond({ error: '皮可暫時想不出下一題，等一下再按一次送出。' }, 503);
    if (next.item) item = next.item;
  }
  turns.push({ q: !next || (next.ready && answered >= KM_MIN_ANSWERS) ? KM_SUMMARY_ASK : next.question, a: '' });
  return save(item);
}

async function finish(b: any, db: any, subject: string, now: number, respond: Respond) {
  const day = kmToday(now);
  const summary = typeof b.summary === 'string' ? b.summary.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  if (summary.length < 4) return respond({ error: '寫一句完整的話再送出' }, 400);
  const row = await todayRow(db, subject, day);
  if (!row || row.status === 'done') return respond({ error: '找不到今天的對話' }, 404);
  const turns = (row.turns ?? []) as KmTurn[];
  if (turns[turns.length - 1]?.q !== KM_SUMMARY_ASK) return respond({ error: '還沒到總結這一步' }, 409);
  turns[turns.length - 1] = { q: KM_SUMMARY_ASK, a: summary };
  const patch = { turns, summary, status: 'done', updated_at: new Date(now).toISOString() };
  const { error } = await db.from('line_oa_kit_km_dialogues').update(patch).eq('id', row.id).eq('line_user_id', subject);
  if (error) return respond({ error: '暫時無法儲存，請稍後再試' }, 503);
  return respond({ today: view({ ...row, ...patch }), echo: `你說：「${summary}」\n這句話我幫你收好了 🌱` });
}

async function vote(b: any, db: any, subject: string, now: number, respond: Respond) {
  const day = kmToday(now);
  const { data: syn } = await db.from('line_oa_kit_km_syntheses').select('ideas').eq('vote_day', day).limit(1).maybeSingle();
  const n = Array.isArray(syn?.ideas) ? syn.ideas.length : 0;
  if (!n) return respond({ error: '今天還沒有想法可以投' }, 409);
  if (!Number.isInteger(b.idea) || b.idea < 0 || b.idea >= n) return respond({ error: '資料格式不正確' }, 400);
  const { error } = await db
    .from('line_oa_kit_km_votes')
    .upsert([{ vote_day: day, line_user_id: subject, idea: b.idea, updated_at: new Date(now).toISOString() }], { onConflict: 'vote_day,line_user_id' });
  if (error) return respond({ error: '暫時無法投票，請稍後再試' }, 503);
  return respond({ myVote: b.idea });
}

export async function kmAction(b: any, db: any, subject: string, respond: Respond, aiKey = '', now = Date.now(), fetcher: typeof fetch = fetch, ctx: Ctx = {}) {
  if (!(await isPaidMember(db, subject, now))) return respond({ error: '專注訓練是 Aprico 會員的功能', code: 'NOT_MEMBER' }, 403);
  if (b.action === 'fq_load') {
    const { data } = await db.from('line_oa_kit_fq_saves').select('state').eq('line_user_id', subject).limit(1).maybeSingle();
    return respond({ state: data?.state ?? null });
  }
  if (b.action === 'fq_save') {
    if (!b.state || typeof b.state !== 'object' || Array.isArray(b.state) || JSON.stringify(b.state).length > FQ_MAX_BYTES)
      return respond({ error: '資料格式不正確' }, 400);
    const { error } = await db
      .from('line_oa_kit_fq_saves')
      .upsert([{ line_user_id: subject, state: b.state, updated_at: new Date(now).toISOString() }], { onConflict: 'line_user_id' });
    return error ? respond({ error: '暫時無法儲存' }, 503) : respond({ ok: true });
  }
  if (b.action === 'km_home') return home(db, subject, now, respond, ctx);
  if (EXT_ACTIONS.includes(b.action))
    return extAction(b, db, subject, respond, { aiKey, owner: ctx.owner ?? '', name: ctx.name ?? '', day: kmToday(now), fetcher });
  if (b.action === 'km_turn') return turn(b, db, subject, aiKey, now, fetcher, respond);
  if (b.action === 'km_vote') return vote(b, db, subject, now, respond);
  return finish(b, db, subject, now, respond);
}

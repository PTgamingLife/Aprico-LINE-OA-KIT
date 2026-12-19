// lm-challenge-oa.ts: 皮可秘書裡的 7 天挑戰指令（日常管理 lm_）。
// 「發起挑戰」「加入挑戰」「打卡 3」「我的挑戰」「取消挑戰」和按鈕 lm_ch=...；所有人可用。
// 「加入挑戰」：發起人在送出邀請後 24 小時內追加邀請串接的朋友，整組（含發起人）最多 10 人。
// AI 草稿算 1 則（pico_take），會員／試用者另把這次 AI 費用記進 pico_ai_usage（purpose challenge），
// 扣每月 AI 額度；打卡和查看不算。邀請和確認推播由 lm-challenge 發出。
// 發起到一半的狀態存在 public.lm_ch_drafts，30 分鐘後作廢。
import { shareFriends } from './aprico-sec-share.ts';
import { logUsage } from './pico-brain.ts';

export const LM_POSTBACK = 'lm_ch=';
const LM_START = '發起挑戰';
const LM_MINE = '我的挑戰';
const LM_CANCEL = '取消挑戰';
const LM_ADD = '加入挑戰';
const LM_TTL = 30 * 60 * 1000;
/** 整組人數上限（含發起人、監督者、還沒回覆的人；婉拒的不算）。 */
export const LM_MAX_MEMBERS = 10;
const LM_MAX_INVITEES = LM_MAX_MEMBERS - 1;
/** 送出邀請後多久內還能用「加入挑戰」加人。 */
export const LM_ADD_MS = 24 * 3600 * 1000;
const LM_MAX_FRIEND_CHIPS = 11;
const LM_CATS: Record<string, string> = { contacts: '人脈', health: '健康', assets: '資產', skills: '專長' };
const LM_ROLE: Record<string, string> = { supervisor: '監督者', partner: '一起挑戰', owner: '發起人' };
const LM_WEEK = '日一二三四五六';
const LM_SKY = '#E4E8FF';
const LM_INK = '#2B2A4A';
const LM_PAPER = '#FFFFFF';
const LM_BLUE = '#5B6CFF';
/** lm-challenge-ai 沒回 usage 時的估計（Sonnet、effort low，一份草稿約 NT$0.35）。 */
export const LM_DRAFT_MODEL = 'claude-sonnet-5-5';
export const LM_DRAFT_USAGE = { input_tokens: 1500, output_tokens: 800 };

export type LmDeps = {
  now: number;
  fetcher?: typeof fetch;
  /** The secretary's own 「用完了」 card for a pico_take answer. */
  limit: (take: any) => any;
  memberUrl: string;
};

type LmDraft = { step: string; data: any };
type LmButton = { label: string; data: string; primary?: boolean };

// ---------- 訊息 ----------
const lmText = (text: string, quick?: LmButton[]) => ({ type: 'text', text, ...lmQuick(quick) });

function lmQuick(quick?: LmButton[]) {
  if (!quick?.length) return {};
  return {
    quickReply: {
      items: quick.slice(0, 13).map((q) => ({
        type: 'action',
        action: { type: 'postback', label: q.label.slice(0, 20), data: LM_POSTBACK + q.data, displayText: q.label.slice(0, 300) },
      })),
    },
  };
}

function lmCard(title: string, body: string, buttons: LmButton[] = [], quick?: LmButton[], uri?: { label: string; uri: string }) {
  const footer = [
    ...buttons.map((b) => ({
      type: 'button',
      style: b.primary ? 'primary' : 'secondary',
      color: b.primary ? LM_BLUE : undefined,
      height: 'sm',
      action: { type: 'postback', label: b.label.slice(0, 20), data: LM_POSTBACK + b.data, displayText: b.label },
    })),
    ...(uri ? [{ type: 'button', style: 'primary', color: LM_BLUE, height: 'sm', action: { type: 'uri', label: uri.label, uri: uri.uri } }] : []),
  ];
  return {
    type: 'flex',
    altText: `${title}：${body}`.slice(0, 400),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: LM_SKY,
        paddingAll: '12px',
        contents: [{ type: 'text', text: title, weight: 'bold', color: LM_INK, wrap: true }],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: LM_PAPER,
        contents: [{ type: 'text', text: body.slice(0, 1500), wrap: true, size: 'sm', color: LM_INK }],
      },
      ...(footer.length ? { footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footer } } : {}),
    },
    ...lmQuick(quick),
  };
}

// ---------- 日期 ----------
const lmTwDate = (now: number, plus = 0) => new Date(now + 8 * 3600 * 1000 + plus * 86400000).toISOString().slice(0, 10);
const lmDayLabel = (iso: string) => {
  const d = new Date(iso + 'T00:00:00Z');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${LM_WEEK[d.getUTCDay()]}）`;
};
const lmShort = (iso: string) => {
  const d = new Date(iso + 'T00:00:00Z');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};
const lmDaysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const lmNum = (n: unknown) => {
  const v = Number(n);
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
};

// ---------- 其他 Edge Function ----------
async function lmCall(fn: string, body: unknown, f: typeof fetch, ms: number) {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  try {
    const r = await f(`${url}/functions/v1/${fn}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
    let data: any = null;
    try {
      data = await r.json();
    } catch {
      data = null;
    }
    return { ok: r.ok, data };
  } catch (e) {
    console.error('lm-challenge-oa call', fn, String(e));
    return { ok: false, data: null };
  }
}

// ---------- 草稿 ----------
async function lmGetDraft(db: any, uid: string, now: number): Promise<LmDraft | null> {
  const { data } = await db.from('lm_ch_drafts').select('step,data,expires_at').eq('user_id', uid).maybeSingle();
  if (!data) return null;
  if (Date.parse(data.expires_at) < now) {
    await db.from('lm_ch_drafts').delete().eq('user_id', uid);
    return null;
  }
  return { step: data.step, data: data.data ?? {} };
}
async function lmSaveDraft(db: any, uid: string, step: string, data: any, now: number) {
  await db
    .from('lm_ch_drafts')
    .upsert({ user_id: uid, step, data, expires_at: new Date(now + LM_TTL).toISOString(), updated_at: new Date(now).toISOString() });
}
const lmDropDraft = (db: any, uid: string) => db.from('lm_ch_drafts').delete().eq('user_id', uid);

const LM_GONE = () => lmText('這次的挑戰草稿已經過期了，打「發起挑戰」重新開始。');

// ---------- 入口 ----------
/** Returns the messages to reply, or null when this event is not a challenge command. */
export async function lmChallengeOA(event: any, userId: string, db: any, deps: LmDeps): Promise<any[] | null> {
  if (event?.type === 'postback') {
    const data = String(event.postback?.data ?? '');
    if (!data.startsWith(LM_POSTBACK)) return null;
    return lmPostback(data.slice(LM_POSTBACK.length), userId, db, deps);
  }
  if (event?.type !== 'message' || event.message?.type !== 'text') return null;
  const text = String(event.message.text ?? '').trim().slice(0, 300);
  if (text === LM_START) return lmStart(userId, db, deps);
  if (text === LM_MINE) return lmMine(userId, db, deps.now);
  if (text === LM_ADD) return lmAddStart(userId, db, deps.now);
  if (text === LM_CANCEL) {
    await lmDropDraft(db, userId);
    return [lmText('好，這次的挑戰草稿取消了。')];
  }
  const ck = text.match(/^打卡\s*[:：]?\s*(\d+(?:\.\d+)?)\s*\S{0,10}$/);
  if (ck) return lmCheckin(userId, Number(ck[1]), null, db, deps);
  if (text === '打卡') return [lmText('打卡要加上今天的數字，例如「打卡 3」。')];
  const d = await lmGetDraft(db, userId, deps.now);
  if (!d) return null;
  if (d.step === 'goal') return lmMakeDraft(userId, { ...d.data, goal: text.slice(0, 200), edit: '' }, db, deps);
  if (d.step === 'draft' && text.startsWith('改成')) {
    const edit = text.replace(/^改成[\s:：]*/, '').slice(0, 150);
    if (edit) return lmMakeDraft(userId, { ...d.data, edit }, db, deps);
  }
  return null;
}

// ---------- 發起 ----------
async function lmStart(uid: string, db: any, deps: LmDeps) {
  await db.rpc('pico_user', { p_user: uid });
  const friends = await shareFriends(db, uid);
  if (!friends.length)
    return [
      lmCard(
        '🏁 發起 7 天挑戰',
        '挑戰要有朋友一起做或幫你監督才能開始。你還沒有串接朋友，先到會員中心串接一位朋友，再打「發起挑戰」。',
        [],
        undefined,
        { label: '打開會員中心', uri: deps.memberUrl },
      ),
    ];
  await lmSaveDraft(db, uid, 'cat', {}, deps.now);
  return [
    lmCard(
      '🏁 發起 7 天挑戰',
      '先選一個類別。\n挑戰固定 7 天，每天打卡一個數字，要有監督者或一起挑戰的朋友確認才算數。7 天都確認就成功，+50 XP。',
      [],
      [...Object.entries(LM_CATS).map(([k, v]) => ({ label: v, data: `cat:${k}` })), { label: '取消', data: 'cancel' }],
    ),
  ];
}

async function lmMakeDraft(uid: string, data: any, db: any, deps: LmDeps) {
  const peek = (await db.rpc('pico_take', { p_user: uid, p_commit: false })).data;
  if (!peek?.allowed) {
    await lmDropDraft(db, uid);
    return [deps.limit(peek ?? { kind: 'busy' })];
  }
  const goal = String(data.goal ?? '').slice(0, 200);
  const ask = data.edit ? `${goal}（修改要求：${data.edit}）`.slice(0, 200) : goal;
  const f = deps.fetcher ?? fetch;
  const r = await lmCall('lm-challenge-ai', { category: data.category, goal: ask, user_id: uid }, f, 50000);
  if (!r.ok || !r.data?.draft) {
    await lmSaveDraft(db, uid, 'draft', { category: data.category, goal, edit: data.edit ?? '', ai: data.ai ?? null }, deps.now);
    return [
      lmCard('草稿暫時做不出來', '皮可現在想不出來，請稍後按「重新產生」，或按「取消」。這次不算則數。', [
        { label: '重新產生', data: 'regen', primary: true },
        { label: '取消', data: 'cancel' },
      ]),
    ];
  }
  await db.rpc('pico_take', { p_user: uid, p_commit: true });
  // 這份草稿的 AI 費用算進每月額度（會員／試用者看的是費用，不是則數）。
  const u = r.data.usage;
  const known = u && (Number(u.input_tokens) > 0 || Number(u.output_tokens) > 0);
  await logUsage(db, uid, 'challenge', { model: String(r.data.model || LM_DRAFT_MODEL), usage: known ? u : LM_DRAFT_USAGE }).catch(() => {});
  const next = { category: data.category, goal, edit: data.edit ?? '', ai: r.data.draft };
  await lmSaveDraft(db, uid, 'draft', next, deps.now);
  return [lmDraftCard(next)];
}

const lmMetricLine = (ai: any) =>
  `${ai.metric_name}，每天${ai.direction === 'down' ? '最多' : '至少'} ${lmNum(ai.daily_target)} ${ai.metric_unit}`;

function lmDraftCard(d: any) {
  const ai = d.ai;
  const lines = [
    `目標：${d.goal}`,
    '',
    '每天要做：',
    ...(ai.process ?? []).map((p: string, i: number) => `${i + 1}. ${p}`),
    '',
    '不能做：',
    ...(ai.restrict_rules ?? []).map((p: string) => `・${p}`),
    '',
    `每日打卡：${lmMetricLine(ai)}`,
    ai.reason ? `\n💡 ${ai.reason}` : '',
    '\n想改可以直接打「改成…」，例如「改成每天 20 分鐘」。',
  ];
  return lmCard(`📝 ${LM_CATS[d.category] ?? ''}挑戰草稿`, lines.join('\n'), [
    { label: '用這個', data: 'use', primary: true },
    { label: '重新產生', data: 'regen' },
    { label: '取消', data: 'cancel' },
  ]);
}

const lmPickMax = (d: any) => Math.max(0, Math.min(LM_MAX_INVITEES, Number(d.left ?? LM_MAX_INVITEES)));

function lmFriendPicker(d: any) {
  const invited: any[] = d.invitees ?? [];
  const chosen = new Set(invited.map((x) => x.member_id));
  const left = (d.friends ?? []).map((f: any, i: number) => ({ ...f, i })).filter((f: any) => !chosen.has(f.id));
  const quick: LmButton[] = left.slice(0, LM_MAX_FRIEND_CHIPS).map((f: any) => ({ label: f.name, data: `f:${f.i}` }));
  if (invited.length) quick.push({ label: '選好了', data: 'done' });
  quick.push({ label: '取消', data: 'cancel' });
  const now = invited.length ? `\n已選：${invited.map((x) => `${x.name}（${LM_ROLE[x.role]}）`).join('、')}` : '';
  const max = lmPickMax(d);
  const ask = invited.length ? `還要邀請誰？選好了就按「選好了」。（還能再選 ${max - invited.length} 位）` : `要邀請誰？最多 ${max} 位。`;
  return lmText(`${ask}${now}`, quick);
}

function lmDatePicker() {
  return lmText('哪天開始？', [
    { label: '今天', data: 'd:0' },
    { label: '明天', data: 'd:1' },
    { label: '後天', data: 'd:2' },
    { label: '取消', data: 'cancel' },
  ]);
}

function lmConfirmCard(d: any, now: number) {
  const end = lmTwDate(Date.parse(d.start_date + 'T00:00:00Z') - 8 * 3600 * 1000, 6);
  const body = [
    `目標：${d.goal}`,
    `每日打卡：${lmMetricLine(d.ai)}`,
    `期間：${lmDayLabel(d.start_date)} 到 ${lmDayLabel(end)}`,
    `邀請：${(d.invitees ?? []).map((x: any) => `${x.name}（${LM_ROLE[x.role]}）`).join('、')}`,
    '',
    '送出後 48 小時內要有人接受，挑戰才會開始；沒人接受會自動取消。',
  ].join('\n');
  void now;
  return lmCard('🏁 確認挑戰內容', body, [
    { label: '送出邀請', data: 'send', primary: true },
    { label: '取消', data: 'cancel' },
  ]);
}

const LM_CREATE_ERR: Record<string, string> = {
  not_linked: '有朋友的串接已經解除了，請打「發起挑戰」重新選人。',
  bad_start_date: '開始日期要在今天到 7 天內，請打「發起挑戰」重新開始。',
  bad_metric: '每日指標有問題，請按「取消」後重新發起。',
  bad_target: '每日目標數字要大於 0，請打「改成…」調整後重新發起。',
};

async function lmPostback(p: string, uid: string, db: any, deps: LmDeps): Promise<any[]> {
  if (p.startsWith('ck:')) {
    const [, ch, v] = p.split(':');
    return lmCheckin(uid, Number(v), ch, db, deps);
  }
  if (p === 'cancel') {
    await lmDropDraft(db, uid);
    return [lmText('好，這次的挑戰草稿取消了。')];
  }
  if (p.startsWith('a:')) return lmAddPick(uid, p.slice(2), db, deps.now);
  // 「我的挑戰」按鈕常在草稿刪掉之後才按，不需要草稿。
  if (p === 'mine') return lmMine(uid, db, deps.now);
  const d = await lmGetDraft(db, uid, deps.now);
  if (!d) return [LM_GONE()];
  const now = deps.now;

  if (p.startsWith('cat:') && d.step === 'cat') {
    const cat = p.slice(4);
    if (!LM_CATS[cat]) return [LM_GONE()];
    await lmSaveDraft(db, uid, 'goal', { category: cat }, now);
    const eg: Record<string, string> = {
      contacts: '每天主動聯絡一位朋友',
      health: '每天走路 30 分鐘',
      assets: '每天記帳',
      skills: '每天練英文 20 分鐘',
    };
    return [lmText(`用一句話說這 7 天想做到什麼，例如「${eg[cat]}」。皮可會幫你寫成每天的做法和打卡數字。`)];
  }
  if (p === 'regen' && d.step === 'draft') return lmMakeDraft(uid, d.data, db, deps);
  if (p === 'use' && d.step === 'draft') {
    if (!d.data.ai) return [LM_GONE()];
    const friends = (await shareFriends(db, uid)).map((f: any) => ({ id: f.friend, name: String(f.name ?? '朋友').slice(0, 20) }));
    if (!friends.length) {
      await lmDropDraft(db, uid);
      return [lmText('你目前沒有串接的朋友，挑戰要有朋友一起做或監督。先到會員中心串接一位朋友，再打「發起挑戰」。')];
    }
    const next = { ...d.data, friends, invitees: [] };
    await lmSaveDraft(db, uid, 'friends', next, now);
    return [lmFriendPicker(next)];
  }
  if (p.startsWith('f:') && d.step === 'friends') {
    const i = Number(p.slice(2));
    const f = d.data.friends?.[i];
    if (!f) return [lmFriendPicker(d.data)];
    await lmSaveDraft(db, uid, 'role', { ...d.data, pick: i }, now);
    return [
      lmText(`${f.name} 要當監督者，還是跟你一起挑戰？`, [
        { label: '監督者', data: 'r:supervisor' },
        { label: '一起挑戰', data: 'r:partner' },
        { label: '取消', data: 'cancel' },
      ]),
    ];
  }
  if (p.startsWith('r:') && d.step === 'role') {
    const role = p.slice(2);
    const f = d.data.friends?.[d.data.pick];
    if (!f || !['supervisor', 'partner'].includes(role)) return [lmFriendPicker(d.data)];
    const invitees = [...(d.data.invitees ?? []).filter((x: any) => x.member_id !== f.id), { member_id: f.id, name: f.name, role }];
    const next = { ...d.data, invitees, pick: null };
    const full = invitees.length >= lmPickMax(d.data) || invitees.length >= (d.data.friends ?? []).length;
    if (full && d.data.add) return lmAddSend(uid, next, db, deps);
    await lmSaveDraft(db, uid, full ? 'date' : 'friends', next, now);
    return [full ? lmDatePicker() : lmFriendPicker(next)];
  }
  if (p === 'done' && d.step === 'friends') {
    if (!(d.data.invitees ?? []).length) return [lmFriendPicker(d.data)];
    if (d.data.add) return lmAddSend(uid, d.data, db, deps);
    await lmSaveDraft(db, uid, 'date', d.data, now);
    return [lmDatePicker()];
  }
  if (p.startsWith('d:') && d.step === 'date') {
    const plus = Math.max(0, Math.min(2, Number(p.slice(2)) || 0));
    const next = { ...d.data, start_date: lmTwDate(now, plus) };
    await lmSaveDraft(db, uid, 'confirm', next, now);
    return [lmConfirmCard(next, now)];
  }
  if (p === 'send' && d.step === 'confirm') {
    const x = d.data;
    const r = await lmCall(
      'lm-challenge',
      {
        action: 'create',
        challenge: {
          owner: uid,
          category: x.category,
          goal: x.goal,
          process: x.ai.process,
          restrict_rules: x.ai.restrict_rules,
          metric_name: String(x.ai.metric_name ?? '').slice(0, 40),
          metric_unit: String(x.ai.metric_unit ?? '').slice(0, 10),
          daily_target: x.ai.daily_target,
          direction: x.ai.direction,
          ai_draft: x.ai,
          start_date: x.start_date,
          invitees: (x.invitees ?? []).map((i: any) => ({ member_id: i.member_id, role: i.role })),
        },
      },
      deps.fetcher ?? fetch,
      20000,
    );
    if (!r.ok || !r.data?.challenge_id) {
      const why = LM_CREATE_ERR[r.data?.error] ?? '邀請暫時送不出去，請稍後再按一次「送出邀請」。';
      if (LM_CREATE_ERR[r.data?.error]) await lmDropDraft(db, uid);
      return [lmText(why)];
    }
    await lmDropDraft(db, uid);
    const names = (x.invitees ?? []).map((i: any) => i.name).join('、');
    const sent = Number(r.data.invites_sent ?? 0);
    const miss = sent < (x.invitees ?? []).length ? '\n有邀請沒推播成功，可以直接跟朋友說一聲。' : '';
    return [
      lmText(
        `✅ 邀請已送出給 ${names}。\n48 小時內有人接受，挑戰就會在 ${lmDayLabel(x.start_date)} 開始；沒人接受會自動取消並通知你。${miss}\n開始後每天打「打卡 數字」就好。\n24 小時內想再邀人，打「${LM_ADD}」（整組最多 ${LM_MAX_MEMBERS} 人）。`,
        [{ label: '我的挑戰', data: 'mine' }],
      ),
    ];
  }
  return [lmText('這個按鈕已經過期了。打「發起挑戰」重新開始，或打「我的挑戰」看進度。')];
}

// ---------- 加入挑戰（發起人追加邀請） ----------
const LM_ADD_ERR: Record<string, string> = {
  add_closed: `送出邀請已經超過 24 小時，這個挑戰不能再加人了。`,
  full: `這個挑戰已經 ${LM_MAX_MEMBERS} 人，不能再加人了。`,
  challenge_closed: '這個挑戰已經結束或取消了，不能再加人。',
  not_owner: '只有發起人可以邀請朋友加入挑戰。',
  not_linked: '有朋友的串接已經解除了，請再打「加入挑戰」重新選人。',
  already_in: '有朋友已經在這個挑戰裡了，請再打「加入挑戰」重新選人。',
};
const lmAddOpen = (c: any, now: number) => Date.parse(c.created_at) + LM_ADD_MS > now;
const lmAddUntil = (c: any) => {
  const d = new Date(Date.parse(c.created_at) + LM_ADD_MS + 8 * 3600 * 1000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

async function lmAddStart(uid: string, db: any, now: number): Promise<any[]> {
  const list = (await lmMyChallenges(uid, db, ['pending', 'active'], ['owner'], ['accepted'])).filter((c) => lmAddOpen(c, now));
  if (!list.length)
    return [lmText(`你沒有可以加人的挑戰。送出邀請後 ${LM_ADD_MS / 3600000} 小時內，發起人才能打「${LM_ADD}」邀請更多朋友；想開新的，打「發起挑戰」。`)];
  if (list.length === 1) return lmAddPick(uid, list[0].id, db, now);
  return [
    lmText(
      '要在哪個挑戰加人？',
      [...list.slice(0, 12).map((c) => ({ label: String(c.goal).slice(0, 20), data: `a:${c.id}` })), { label: '取消', data: 'cancel' }],
    ),
  ];
}

async function lmAddPick(uid: string, ch: string, db: any, now: number): Promise<any[]> {
  const { data: c } = await db.from('lm_challenges').select('id,owner_id,goal,status,created_at').eq('id', ch).maybeSingle();
  if (!c || c.owner_id !== uid) return [lmText(LM_ADD_ERR.not_owner)];
  if (!['pending', 'active'].includes(c.status)) return [lmText(LM_ADD_ERR.challenge_closed)];
  if (!lmAddOpen(c, now)) return [lmText(LM_ADD_ERR.add_closed)];
  const { data: mem } = await db.from('lm_challenge_members').select('member_id,status').eq('challenge_id', ch).limit(50);
  const rows = (mem ?? []) as any[];
  const left = LM_MAX_MEMBERS - rows.filter((m) => m.status !== 'declined').length;
  if (left <= 0) return [lmText(LM_ADD_ERR.full)];
  const inIt = new Set(rows.map((m) => m.member_id));
  const friends = (await shareFriends(db, uid))
    .filter((f: any) => !inIt.has(f.friend))
    .map((f: any) => ({ id: f.friend, name: String(f.name ?? '朋友').slice(0, 20) }));
  if (!friends.length)
    return [lmText('你串接的朋友都已經在這個挑戰裡了（婉拒過的不能再邀）。想邀別人，先到會員中心串接朋友。')];
  const next = { add: true, ch, goal: String(c.goal).slice(0, 200), status: c.status, left, friends, invitees: [] };
  await lmSaveDraft(db, uid, 'friends', next, now);
  return [
    lmText(`在「${next.goal}」加人，整組最多 ${LM_MAX_MEMBERS} 人，可以在 ${lmAddUntil(c)} 前邀請。`),
    lmFriendPicker(next),
  ];
}

async function lmAddSend(uid: string, x: any, db: any, deps: LmDeps): Promise<any[]> {
  const r = await lmCall(
    'lm-challenge',
    {
      action: 'add',
      challenge_id: x.ch,
      owner: uid,
      invitees: (x.invitees ?? []).map((i: any) => ({ member_id: i.member_id, role: i.role })),
    },
    deps.fetcher ?? fetch,
    20000,
  );
  if (!r.ok || !r.data?.challenge_id) {
    const why = LM_ADD_ERR[r.data?.error] ?? '邀請暫時送不出去，請稍後再打「加入挑戰」。';
    await lmDropDraft(db, uid);
    return [lmText(why)];
  }
  await lmDropDraft(db, uid);
  const names = (x.invitees ?? []).map((i: any) => i.name).join('、');
  const sent = Number(r.data.invites_sent ?? 0);
  const miss = sent < (x.invitees ?? []).length ? '\n有邀請沒推播成功，可以直接跟朋友說一聲。' : '';
  const late =
    r.data.status === 'active'
      ? `\n挑戰已經開始（現在第 ${r.data.day_no} 天），晚加入的人前面的天數不算，7 天都確認才有 XP；邀請裡已經跟他們說了。`
      : '';
  return [
    lmText(`✅ 已邀請 ${names} 加入「${x.goal}」，他們按接受就算加入。${late}${miss}`, [{ label: '我的挑戰', data: 'mine' }]),
  ];
}

// ---------- 打卡 ----------
const LM_CHECKIN_ERR: Record<string, string> = {
  not_active: '這個挑戰目前不在進行中。',
  not_player: '你在這個挑戰是監督者，不用打卡。',
  bad_value: '數字要是 0 以上。',
  bad_day: '這天不在挑戰期間內。',
  day_closed: '這天已經不能補報了，補報最晚到隔天中午 12 點。',
  already_confirmed: '今天已經確認過了，不能再改。',
};

async function lmMyChallenges(uid: string, db: any, statuses: string[], roles: string[], memberStatus: string[]) {
  const { data: rows } = await db
    .from('lm_challenge_members')
    .select('challenge_id,role,status')
    .eq('member_id', uid)
    .in('role', roles)
    .in('status', memberStatus)
    .limit(50);
  const ids = (rows ?? []).map((r: any) => r.challenge_id);
  if (!ids.length) return [];
  const { data } = await db
    .from('lm_challenges')
    .select('id,goal,category,metric_name,metric_unit,start_date,end_date,status,invite_expires_at,created_at')
    .in('id', ids)
    .in('status', statuses)
    .order('created_at', { ascending: false })
    .limit(10);
  return (data ?? []) as any[];
}

async function lmCheckin(uid: string, value: number, ch: string | null, db: any, deps: LmDeps): Promise<any[]> {
  if (!Number.isFinite(value) || value < 0) return [lmText(LM_CHECKIN_ERR.bad_value)];
  const list = await lmMyChallenges(uid, db, ['active'], ['owner', 'partner'], ['accepted']);
  const pick = ch ? list.find((c) => c.id === ch) : list.length === 1 ? list[0] : null;
  if (!list.length) return [lmText('你現在沒有進行中的挑戰。打「發起挑戰」開始一個，或打「我的挑戰」看等待中的邀請。')];
  if (!pick) {
    if (ch) return [lmText('這個挑戰已經不在進行中了。')];
    return [
      lmText(
        `你有 ${list.length} 個挑戰在進行，${lmNum(value)} 要記在哪一個？`,
        list.slice(0, 12).map((c) => ({ label: String(c.goal).slice(0, 20), data: `ck:${c.id}:${value}` })),
      ),
    ];
  }
  const r = await lmCall('lm-challenge', { action: 'checkin', challenge_id: pick.id, member_id: uid, value }, deps.fetcher ?? fetch, 20000);
  if (!r.ok || r.data?.day_no == null) return [lmText(LM_CHECKIN_ERR[r.data?.error] ?? '打卡暫時記不起來，請稍後再試一次。')];
  const sent = Number(r.data.confirmers_notified ?? 0);
  const tail = sent > 0 ? '已請確認的人在 24 小時內按確認，確認後才算數。' : '確認通知沒有送出去，可以直接請監督者或隊友確認。';
  return [
    lmText(
      `✅ 第 ${r.data.day_no} 天記下了：${lmNum(value)} ${pick.metric_unit}（${pick.metric_name}），分數 ${lmNum(r.data.score)}。\n${tail}`,
      [{ label: '我的挑戰', data: 'mine' }],
    ),
  ];
}

// ---------- 我的挑戰 ----------
function lmDays(m: any, upto: number) {
  const byDay = new Map<number, any>((m.days ?? []).map((x: any) => [Number(x.day), x]));
  let s = '';
  for (let i = 1; i <= 7; i++) {
    const x = byDay.get(i);
    s += x ? (x.confirmed ? '✅' : '⏳') : i <= upto ? '・' : '　';
  }
  return s;
}

async function lmMine(uid: string, db: any, now: number): Promise<any[]> {
  const today = lmTwDate(now);
  const list = (await lmMyChallenges(uid, db, ['pending', 'active', 'done'], ['owner', 'partner', 'supervisor'], ['invited', 'accepted']))
    .filter((c) => c.status !== 'done' || lmDaysBetween(c.end_date, today) <= 3)
    .slice(0, 5);
  if (!list.length)
    return [lmText('你目前沒有挑戰。打「發起挑戰」開始一個 7 天挑戰。')];
  const blocks: string[] = [];
  for (const c of list) {
    const { data: v } = await db.rpc('lm_ch_view', { p_ch: c.id, p_viewer: uid });
    if (!v || v.error) continue;
    const dayNo = Math.min(7, Math.max(0, lmDaysBetween(c.start_date, today) + 1));
    const state =
      c.status === 'pending'
        ? `等待朋友接受，${lmShort(c.start_date)} 開始`
        : c.status === 'active'
          ? `進行中，第 ${dayNo}/7 天（到 ${lmShort(c.end_date)}）`
          : '已結束';
    const lines = [`🏁 ${c.goal}（${LM_CATS[c.category] ?? ''}）`, state];
    const mineOwn = (v.members ?? []).some((m: any) => m.me && m.role === 'owner');
    if (mineOwn && c.status !== 'done' && lmAddOpen(c, now)) lines.push(`${lmAddUntil(c)} 前可打「${LM_ADD}」邀更多人`);
    for (const m of v.members ?? []) {
      const who = m.role === 'owner' && !m.me ? m.label : m.me ? '我' : m.label;
      if (m.status === 'invited') {
        lines.push(`${who}（${LM_ROLE[m.role] ?? ''}）邀請中`);
        continue;
      }
      if (m.role === 'supervisor') {
        lines.push(`${who}（監督者）`);
        continue;
      }
      const res = m.result
        ? m.result.success
          ? ` 成功 ${m.result.confirmed_days}/7，+${m.result.xp} XP`
          : ` ${m.result.confirmed_days}/7 未成功`
        : '';
      lines.push(`${who}　${c.status === 'pending' ? '尚未開始' : lmDays(m, dayNo)}${res}`);
    }
    blocks.push(lines.join('\n'));
  }
  if (!blocks.length) return [lmText('你目前沒有挑戰。打「發起挑戰」開始一個 7 天挑戰。')];
  return [
    lmCard('📊 我的挑戰', `${blocks.join('\n\n')}\n\n✅ 已確認　⏳ 等確認　・ 沒打卡\n每天打「打卡 數字」記錄。`),
  ];
}

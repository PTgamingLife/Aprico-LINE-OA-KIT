// 領航者版: the owner's second official account (事業官方帳號) and its link to their 秘書版
// account. Both are projects of one owner (same line_subject) and share that owner's quota.
//   - outwardOpen: the build page marks a new project as the outward account.
//   - navigatorState: what /status tells an app about itself.
//   - pairLink: /link op 'pair' — the two apps are linked by ownership, no code typed. The
//     outward app asks first; the 秘書版 app sees `pair` in /status and answers.
import { cleanScope, inboxUrl, linkLabel, linkView, pubKey, type Scope } from './oaw-links.ts';

type Grant = { project_id: string; line_subject: string };
type Respond = (data: unknown, status?: number) => Response;

const all = { manual: true, events: true, todos: true, expenses: true, notices: true };
const words = { manual: true, events: false, todos: false, expenses: false, notices: true };
/** The outward account reports to the secretary; the secretary only sends words back. */
export const OUTWARD_SCOPE: Scope = { send: all, accept: words, autoDigest: false, daily: 100 };
export const SECRETARY_SCOPE: Scope = { send: words, accept: all, autoDigest: true, daily: 20 };

/** The owner's outward project id, or null. */
export async function outwardProject(db: any, subject: string): Promise<string | null> {
  const { data } = await db
    .from('line_oa_kit_navigator')
    .select('project_id')
    .eq('line_subject', subject)
    .eq('source', 'plan')
    .maybeSingle();
  return data?.project_id ?? null;
}

/**
 * plan 'navigator' opens the account to the public. An outward account keeps that when its
 * owner leaves the 領航者版, but everything that uses AI pauses (aiPaused) until they return.
 */
/** 秘書設定 → 暫停個人 OA 的秘書: the owner paused the secretary in their own OA (not an outward account). */
export async function ownPaused(db: any, grant: Grant) {
  if (!/^U[0-9a-f]{32}$/.test(String(grant?.line_subject ?? ''))) return false;
  try {
    const { data } = await db.from('line_oa_kit_sec_users').select('settings').eq('line_user_id', grant.line_subject).maybeSingle();
    return data?.settings?.ownPaused === true;
  } catch {
    return false; // cannot tell: keep the secretary working
  }
}
export async function navigatorState(db: any, grant: Grant, quota?: any) {
  const { data, error } = await db
    .from('line_oa_kit_navigator')
    .select('project_id,source')
    .eq('project_id', grant.project_id)
    .maybeSingle();
  if (error) {
    // Before the source column exists: the older meaning, a row is an unlocked account.
    const old = await db
      .from('line_oa_kit_navigator')
      .select('project_id')
      .eq('project_id', grant.project_id)
      .maybeSingle();
    return { plan: old.data ? 'navigator' : 'secretary', outward: false, aiPaused: false };
  }
  if (!data) return { plan: 'secretary', outward: false, aiPaused: false };
  if (data.source !== 'plan') return { plan: 'navigator', outward: false, aiPaused: false };
  const q =
    quota ?? (await db.rpc('line_oa_kit_quota_status', { p_subject: grant.line_subject })).data;
  return {
    plan: 'navigator',
    outward: true,
    aiPaused: !(q?.paid === true && q.plan === 'navigator'),
  };
}

/**
 * True when this app should call /link { op: 'pair' } now: the owner's other account asked and
 * is waiting, or this is the outward account, its secretary account is connected, and nothing
 * links the two yet. After the call the answer is false, so an app never asks twice.
 */
export async function pairWaiting(db: any, grant: Grant, outward = false) {
  const me = grant.project_id;
  const { data } = await db
    .from('line_oa_kit_links')
    .select('id')
    .eq('b_project', me)
    .eq('auto', true)
    .eq('status', 'pending')
    .limit(1);
  if (data?.length) return true;
  if (!outward) return false;
  const [other] = await sibling(db, grant);
  if (!other) return false;
  const { data: any } = await db
    .from('line_oa_kit_links')
    .select('id')
    .or(
      `and(a_project.eq.${me},b_project.eq.${other}),and(a_project.eq.${other},b_project.eq.${me})`,
    )
    .neq('status', 'revoked')
    .limit(1);
  return !any?.length;
}

/**
 * The 領航者版 part of a /status reply: plan; for an outward account whether its AI is paused;
 * and `pair` when the app should link with the owner's other account now. Also remembers
 * which Supabase project the app says it runs in (failing to save that changes nothing).
 */
export async function statusExtras(db: any, grant: Grant, quota: any, body: any) {
  const state = await navigatorState(db, grant, quota);
  if (typeof body?.ref === 'string' && /^[a-z]{20}$/.test(body.ref))
    await db
      .from('line_oa_kit_runtime_keys')
      .update({ app_ref: body.ref })
      .eq('project_id', grant.project_id)
      .or(`app_ref.is.null,app_ref.neq.${body.ref}`)
      .then(
        () => null,
        () => null,
      );
  return {
    plan: state.plan,
    // The owner is on the 領航者版 right now, whichever of their accounts is asking. The
    // secretary account opens its fourth orb (事業官方帳號) only then.
    ...(quota?.paid === true && quota.plan === 'navigator' ? { navigatorMember: true } : {}),
    ...(state.outward ? { outward: true, aiPaused: state.aiPaused } : (await ownPaused(db, grant)) ? { secretaryPaused: true } : {}),
    ...((await pairWaiting(db, grant, state.outward)) ? { pair: true } : {}),
  };
}

/** Studio action outward_open { projectId }: mark a fresh project as the outward account. */
export async function outwardOpen(db: any, subject: string, projectId: string, respond: Respond) {
  const { data, error } = await db.rpc('line_oa_kit_outward_mark', {
    p_subject: subject,
    p_project: projectId,
  });
  if (error) return respond({ error: '暫時無法建立，請稍後再試。' }, 503);
  if (data?.error)
    return respond(
      {
        error:
          data.error === 'navigator_required'
            ? '需要先開通領航者版，才能打造事業官方帳號。'
            : '這個專案無法作為事業官方帳號，請重新整理後再試。',
        code: data.error,
      },
      data.error === 'navigator_required' ? 402 : 409,
    );
  return respond({ projectId: data.projectId, created: data.created === true });
}

/** The owner's other account for pairing: [project id, is this app the outward one]. */
async function sibling(db: any, grant: Grant): Promise<[string | null, boolean]> {
  const outward = await outwardProject(db, grant.line_subject);
  if (!outward) return [null, false];
  if (outward !== grant.project_id) return [outward, false];
  const { data } = await db
    .from('line_oa_kit_runtime_keys')
    .select('project_id,updated_at')
    .eq('line_subject', grant.line_subject)
    .is('revoked_at', null)
    .neq('project_id', grant.project_id)
    .order('updated_at', { ascending: false })
    .limit(1);
  return [data?.[0]?.project_id ?? null, true];
}

/** POST /link { op: 'pair', key, inbox, label? }. */
export async function pairLink(
  body: any,
  db: any,
  grant: Grant,
  respond: Respond,
  ping: (url: string | null) => void,
) {
  const key = pubKey(body.key),
    inbox = inboxUrl(body.inbox);
  if (!key || !inbox) return respond({ error: 'invalid_input' }, 400);
  const me = grant.project_id;
  const [other, outward] = await sibling(db, grant);
  if (!other) return respond({ error: 'no_sibling' }, 404);
  const label = linkLabel(body.label) ?? (outward ? '事業官方帳號' : 'AI 秘書');
  const scope = outward ? OUTWARD_SCOPE : SECRETARY_SCOPE;
  const { data: rows, error } = await db
    .from('line_oa_kit_links')
    .select('*')
    .or(
      `and(a_project.eq.${me},b_project.eq.${other}),and(a_project.eq.${other},b_project.eq.${me})`,
    )
    .neq('status', 'revoked')
    .limit(20);
  if (error) return respond({ error: 'link_unavailable' }, 503);
  const active = (rows ?? []).find((l: any) => l.status === 'active');
  if (active) return respond({ link: linkView(active, active.a_project === me ? 'a' : 'b') });
  const theirs = (rows ?? []).find(
    (l: any) => l.auto && l.status === 'pending' && l.a_project === other,
  );
  if (theirs) {
    const { data: done } = await db
      .from('line_oa_kit_links')
      .update({
        b_label: label,
        b_key: key,
        b_inbox: inbox,
        b_scope: cleanScope(scope),
        status: 'active',
        accepted_at: new Date().toISOString(),
      })
      .eq('id', theirs.id)
      .eq('status', 'pending')
      .select('*')
      .single();
    if (!done) return respond({ error: 'link_unavailable' }, 503);
    await db.from('line_oa_kit_link_queue').insert({
      link_id: done.id,
      to_project: done.a_project,
      from_label: label,
      kind: 'accepted',
      sealed: null,
    });
    ping(done.a_inbox);
    return respond({ link: linkView(done, 'b') });
  }
  const mine = (rows ?? []).find(
    (l: any) => l.auto && l.status === 'pending' && l.a_project === me,
  );
  if (mine) {
    // Asked before (for example the app was set up again): keep the newest key and address.
    await db
      .from('line_oa_kit_links')
      .update({ a_key: key, a_inbox: inbox, a_label: label })
      .eq('id', mine.id);
    return respond({ pending: true });
  }
  const made = await db.from('line_oa_kit_links').insert({
    a_project: me,
    a_label: label,
    a_key: key,
    a_inbox: inbox,
    a_scope: cleanScope(scope),
    b_project: other,
    status: 'pending',
    auto: true,
  });
  if (made.error) return respond({ error: 'link_unavailable' }, 503);
  return respond({ pending: true });
}

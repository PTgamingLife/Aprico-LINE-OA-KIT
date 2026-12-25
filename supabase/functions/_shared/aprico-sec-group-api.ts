// 會員中心 → 👥 群組: the groups the friend bound with 「皮可 加入」, what each collects
// (行事曆, 待辦備忘, 自訂整理, AI 回覆), whether its messages are kept 7 days, and the latest
// 整理結果. Only the friend's own bindings.
// brain: which parts of the friend's 大腦 a 挑戰草稿 they start in that group may use (pico_scopes,
// the same four as 連接其他 AI, none by default; the database applies it in lm_group_brain).
import { SCOPES } from './pico-mcp-model.ts';
type Respond = (data: unknown, status?: number) => Response;

export const GROUP_ACTIONS = ['sec_groups', 'sec_group_save', 'sec_group_leave'];

async function list(db: any, subject: string, respond: Respond) {
  const { data: mine, error } = await db
    .from('pico_group_members')
    .select('id,group_id,features,tally,keep7,digested_at,pico_scopes')
    .eq('line_user_id', subject)
    .order('id', { ascending: true })
    .limit(50);
  if (error) return respond({ error: '暫時無法讀取，請稍後再試' }, 503);
  const ids = [...new Set((mine ?? []).map((m: any) => m.group_id))];
  const [{ data: groups }, { data: notes }] = ids.length
    ? await Promise.all([
        db.from('pico_groups').select('group_id,name,active').in('group_id', ids),
        db.from('pico_group_notes').select('id,group_id,title,body,created_at').eq('line_user_id', subject).in('group_id', ids).order('created_at', { ascending: false }).limit(60),
      ])
    : [{ data: [] }, { data: [] }];
  return respond({
    groups: (mine ?? []).map((m: any) => {
      const g = (groups ?? []).find((x: any) => x.group_id === m.group_id);
      return {
        id: m.id,
        name: g?.name || '未命名的群組',
        active: g?.active !== false,
        calendar: m.features?.calendar !== false,
        todo: m.features?.todo !== false,
        ai: m.features?.ai !== false,
        leftclear: m.features?.leftclear !== false,
        tally: m.tally ?? '',
        keep7: !!m.keep7,
        brain: SCOPES.filter((s) => (m.pico_scopes ?? []).includes(s)),
        digestedAt: m.digested_at,
        notes: (notes ?? []).filter((n: any) => n.group_id === m.group_id).slice(0, 5).map(({ id, title, body, created_at }: any) => ({ id, title, body, at: created_at })),
      };
    }),
  });
}

export async function groupAction(b: any, db: any, subject: string, respond: Respond) {
  if (b.action === 'sec_groups') return list(db, subject, respond);
  if (!Number.isSafeInteger(b.id) || b.id < 1) return respond({ error: '資料格式不正確' }, 400);
  const mine = () => db.from('pico_group_members');
  if (b.action === 'sec_group_leave') {
    const { data: row } = await mine().select('group_id').eq('id', b.id).eq('line_user_id', subject).limit(1).maybeSingle();
    if (!row) return respond({ error: '找不到這個群組' }, 404);
    // Also removes this member's own copy of the group's messages.
    const { error } = await db.rpc('pico_group_leave', { p_group: row.group_id });
    if (error) return respond({ error: '暫時無法解除，請稍後再試' }, 503);
    return list(db, subject, respond);
  }
  const flag = (k: string) => b[k] === true;
  const tally = typeof b.tally === 'string' ? b.tally.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  // 舊版頁面沒送 brain 就不動；空的 = 完全不讀。
  const brain = Array.isArray(b.brain) ? { pico_scopes: SCOPES.filter((s) => b.brain.includes(s)) } : {};
  const { data, error } = await mine()
    // 「有人退群就清掉他的訊息」預設開；舊版頁面沒送這個欄位就維持開。
    .update({ features: { calendar: flag('calendar'), todo: flag('todo'), ai: flag('ai'), leftclear: b.leftclear !== false }, tally, keep7: flag('keep7'), ...brain })
    .eq('id', b.id)
    .eq('line_user_id', subject)
    .select('id');
  if (error) return respond({ error: '暫時無法儲存，請稍後再試' }, 503);
  if (!data?.length) return respond({ error: '找不到這個群組' }, 404);
  return list(db, subject, respond);
}

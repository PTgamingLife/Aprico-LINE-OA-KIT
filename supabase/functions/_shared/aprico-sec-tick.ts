// POST /sec-tick (pg_cron every half hour, one-use tick): the Aprico OA secretary's clock.
//   * 整理: whoever's 整理時間 it is gets the day's kept messages organised into 行事曆 and
//     備註待辦 (everyone; members are also sent the summary).
//   * 提醒 (members only): the morning reminder at 提醒時間, and each 定時提醒 at its time.
// Members whose own OA is connected are left alone: their secretary lives there.
import { claudeText } from './metered-text.ts';
import { useTick } from './aprico-member.ts';
import { DIGEST_INSTRUCTIONS, DIGEST_SCHEMA, digestRows, digestText, morningText, remindSlot, secSettings, secSlot } from './aprico-sec-model.ts';

type Push = (to: string, messages: any[]) => Promise<unknown>;
const WEEK = '日一二三四五六';
const MAX_USERS = 24; // organised per tick (each one AI call)

async function paidMembers(db: any, today: string) {
  const { data: subs } = await db
    .from('line_oa_kit_subscriptions')
    .select('line_subject')
    .eq('status', 'active')
    .gte('paid_until', today)
    .limit(2000);
  const ids = (subs ?? []).map((s: any) => s.line_subject).filter((id: string) => /^U[0-9a-f]{32}$/.test(id));
  if (!ids.length) return new Set<string>();
  const { data: own } = await db.from('line_oa_kit_runtime_keys').select('line_subject').in('line_subject', ids).is('revoked_at', null);
  const away = new Set((own ?? []).map((k: any) => k.line_subject));
  return new Set<string>(ids.filter((id: string) => !away.has(id)));
}

async function settingsOf(db: any, ids: string[]) {
  if (!ids.length) return new Map<string, ReturnType<typeof secSettings>>();
  const { data } = await db.from('line_oa_kit_sec_users').select('line_user_id,settings').in('line_user_id', ids);
  const map = new Map(ids.map((id) => [id, secSettings(null)]));
  for (const u of data ?? []) map.set(u.line_user_id, secSettings(u.settings));
  return map;
}

const taipei = (iso: string) => new Date(Date.parse(iso) + 8 * 3600 * 1000).toISOString().slice(5, 16).replace('T', ' ');

export async function secTick(req: Request, db: any, aiKey: string, push: Push, now = Date.now(), fetcher: typeof fetch = fetch) {
  if (!(await useTick(req, db))) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const slot = secSlot(now);
  const members = await paidMembers(db, slot.day);
  let organised = 0,
    pushed = 0;

  // 整理: kept messages of the people whose 整理時間 is now.
  const { data: waiting } = await db
    .from('line_oa_kit_sec_messages')
    .select('id,line_user_id,text,created_at')
    .is('digested_at', null)
    .order('created_at', { ascending: true })
    .limit(3000);
  const byUser = new Map<string, any[]>();
  for (const m of waiting ?? []) byUser.set(m.line_user_id, [...(byUser.get(m.line_user_id) ?? []), m]);
  const settings = await settingsOf(db, [...new Set([...byUser.keys(), ...members])]);
  const due = [...byUser.keys()].filter((id) => settings.get(id)?.organize === slot.time).slice(0, MAX_USERS);
  const today = `${slot.day}（週${WEEK[new Date(slot.day + 'T00:00:00Z').getUTCDay()]}）`;
  for (let i = 0; i < due.length; i += 4) {
    await Promise.all(
      due.slice(i, i + 4).map(async (id) => {
        const list = byUser.get(id)!.slice(-60);
        const input = JSON.stringify({ today, messages: list.map((m) => ({ sent: taipei(m.created_at), text: m.text })) });
        const r: any = await claudeText(aiKey, { instructions: DIGEST_INSTRUCTIONS, input, schema: DIGEST_SCHEMA }, 1500, fetcher).catch(() => null);
        let out: any = null;
        try {
          out = r?.text ? JSON.parse(r.text) : null;
        } catch {
          out = null;
        }
        if (!out) return; // kept for the next 整理時間; nothing is lost
        const rows = digestRows(out, id, slot.day);
        if (rows.length) {
          const { error } = await db.from('line_oa_kit_sec_events').insert(rows);
          if (error) return;
        }
        await db
          .from('line_oa_kit_sec_messages')
          .update({ digested_at: new Date(now).toISOString() })
          .in('id', byUser.get(id)!.map((m) => m.id));
        organised++;
        if (members.has(id) && rows.length) {
          await push(id, [{ type: 'text', text: `🗂️ 秘書幫你整理好了\n\n${digestText(rows)}`.slice(0, 4900) }]).catch(() => {});
          pushed++;
        }
      }),
    );
  }

  // 提醒: members only.
  if (members.size) {
    const ids = [...members];
    const morning = ids.filter((id) => settings.get(id)?.morning === slot.time);
    const [{ data: events }, { data: todos }, { data: reminds }] = await Promise.all([
      morning.length
        ? db.from('line_oa_kit_sec_events').select('line_user_id,kind,day,time,title').in('line_user_id', morning).eq('kind', 'event').eq('day', slot.day).eq('archived', false).order('time', { ascending: true })
        : { data: [] },
      morning.length
        ? db.from('line_oa_kit_sec_events').select('line_user_id,kind,day,time,title').in('line_user_id', morning).eq('kind', 'todo').eq('archived', false).order('id', { ascending: true }).limit(2000)
        : { data: [] },
      db.from('line_oa_kit_sec_events').select('line_user_id,kind,day,time,title').in('line_user_id', ids).eq('kind', 'remind').eq('archived', false).limit(2000),
    ]);
    const of = (rows: any[] | null, id: string) => (rows ?? []).filter((r) => r.line_user_id === id);
    for (const id of morning) {
      const text = morningText(of(events, id), of(todos, id));
      if (text) await push(id, [{ type: 'text', text: text.slice(0, 4900) }]).catch(() => {}), pushed++;
    }
    for (const r of (reminds ?? []).filter((r: any) => remindSlot(r.time) === slot.time)) {
      await push(r.line_user_id, [{ type: 'text', text: `⏰ 提醒你：${r.title}` }]).catch(() => {});
      pushed++;
    }
  }
  return Response.json({ slot: slot.time, organised, pushed });
}

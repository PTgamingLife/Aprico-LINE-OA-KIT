// pico-mcp 寫入：提議（LINE 按「記住」才寫）、限時寫入（每筆記錄前後內容）、全部復原、開放寫入結束摘要。
// 寫入一律以 service_role 執行，但每一筆都帶 .eq('line_user_id', 本人)；身分只來自 token 或 LINE 簽章。
// 新寫入的資料 brain_at 為空，補抽排程會抽實體、算向量。外部 app 送來的內容是資料，不是指令。
import { evdCheck } from './aprico-evd.ts';
import { cleanItems, describe, type Item, latestOnly, MAX_ITEMS, PROPOSALS_PER_DAY, UNDO_HOURS } from './pico-mcp-write-model.ts';

export type Push = (to: string, messages: any[]) => Promise<unknown>;
export type WriteConn = { id: number; line_user_id: string; app_name: string; scopes: string[]; write_until?: string | null; write_started_at?: string | null; write_count?: number };
const MAX_MEMORIES = 300;
const taipeiDay = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const OLD_COLS = 'id,category,topic,fact,layer,weight,source,connection_id,report_id,created_at';
const appOf = (c: { app_name?: string }) => c.app_name || '外部 AI app';

/** 藍紫卡片（和 connect.html 同色）；buttons 是 postback。 */
export function picoCard(title: string, body: string, buttons: { label: string; data: string; main?: boolean }[] = []) {
  return {
    type: 'flex',
    altText: `${title}：${body}`.slice(0, 400),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: { type: 'box', layout: 'vertical', backgroundColor: '#EEF0FF', paddingAll: '12px', contents: [{ type: 'text', text: title, weight: 'bold', color: '#2B2D55', wrap: true }] },
      body: { type: 'box', layout: 'vertical', contents: [{ type: 'text', text: body.slice(0, 1500), wrap: true, size: 'sm', color: '#2B2D55' }] },
      ...(buttons.length
        ? {
            footer: {
              type: 'box',
              layout: 'horizontal',
              spacing: 'sm',
              contents: buttons.map((b) => ({ type: 'button', style: b.main ? 'primary' : 'secondary', color: b.main ? '#5B54D6' : '#EEF0FF', height: 'sm', action: { type: 'postback', label: b.label, data: b.data, displayText: b.label } })),
            },
          }
        : {}),
    },
  };
}

export async function rulesVersion(db: any) {
  const { data } = await db.from('pico_rules').select('version').order('version', { ascending: false }).limit(1).maybeSingle();
  return Number(data?.version) || 1;
}

const insertRow = async (db: any, table: string, row: Record<string, unknown>) => {
  const { data, error } = await db.from(table).insert([row]).select('id');
  if (error || !data?.[0]) throw Error('寫入失敗');
  return data[0].id as number;
};

/**
 * 同一位使用者、同一個 app、同一主題，之前的報告留下的重點（只看有 report_id 的，所以本人說的、
 * app 直接存的記憶都不在內）。day＝那份報告的日期，最晚算到它存進來那天（日期寫錯成未來時不會一直擋住後面的）。
 */
async function oldHighlights(db: any, userId: string, appName: string, topic: string, newReport: number) {
  const { data: mems } = await db.from('pico_memories').select(OLD_COLS).eq('line_user_id', userId).eq('source', 'app').eq('topic', topic.slice(0, 12)).not('report_id', 'is', null).neq('report_id', newReport);
  if (!mems?.length) return [];
  const { data: reports } = await db.from('pico_reports').select('id,day,created_at').eq('line_user_id', userId).eq('app_name', appName).eq('topic', topic).in('id', [...new Set(mems.map((m: any) => m.report_id))]);
  const days = new Map((reports ?? []).map((r: any) => [r.id, [String(r.day), taipeiDay(Date.parse(r.created_at))].sort()[0]]));
  return mems.filter((m: any) => days.has(m.report_id)).map((m: any) => ({ row: m, day: days.get(m.report_id) as string }));
}

/**
 * 把驗證過的 items 寫進大腦。log = true 時（限時寫入）每一筆都記到 pico_write_log 以便復原。
 * 回傳每筆的結果文字。
 */
export async function applyItems(db: any, userId: string, conn: { id: number | null; app_name: string }, items: Item[], log: boolean, now: number) {
  const at = new Date(now).toISOString();
  const app = { source_kind: 'app', source_name: appOf(conn).slice(0, 40), connection_id: conn.id };
  const results: string[] = [];
  const record = (table: string, row_id: number, op: 'insert' | 'update' | 'delete', before: unknown = null) =>
    log ? db.from('pico_write_log').insert([{ line_user_id: userId, connection_id: conn.id, table_name: table, row_id, op, before }]) : null;
  /** freeing：馬上會被換掉的筆數，不算進上限。 */
  const addMemory = async (m: { category: string; topic: string; fact: string; layer: string; report_id?: number }, freeing = 0) => {
    const { count } = await db.from('pico_memories').select('id', { count: 'exact', head: true }).eq('line_user_id', userId);
    if ((count ?? 0) - freeing >= MAX_MEMORIES) throw Error('記憶已滿（300 筆）');
    const id = await insertRow(db, 'pico_memories', { line_user_id: userId, ...m, source: 'app', connection_id: conn.id });
    await record('pico_memories', id, 'insert');
    return id;
  };
  /** 修改：只改有帶的欄位，先存舊值；改過的資料要重新抽實體、算向量。 */
  const update = async (table: string, id: number, patch: Record<string, unknown>, guard: (row: any) => boolean) => {
    const { data: row } = await db.from(table).select('*').eq('id', id).eq('line_user_id', userId).limit(1).maybeSingle();
    if (!row || !guard(row)) throw Error('找不到這一筆，或不能修改');
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, row[k]]));
    const { error } = await db.from(table).update({ ...patch, embedding: null, brain_at: null, ...(table === 'pico_events' ? {} : { updated_at: at }) }).eq('id', id).eq('line_user_id', userId);
    if (error) throw Error('修改失敗');
    await record(table, id, 'update', before);
  };
  /** 拿掉被換掉的重點：先記下內容（限時寫入可復原），再刪記憶和它在關聯網的連結。 */
  const dropMemories = async (rows: any[]) => {
    for (const row of rows) if ((await record('pico_memories', row.id, 'delete', row))?.error) return; // 記不下來就不刪
    const ids = rows.map((x) => x.id);
    const { error } = await db.from('pico_memories').delete().eq('line_user_id', userId).in('id', ids);
    if (!error) await db.from('pico_relations').delete().eq('line_user_id', userId).eq('dst_kind', 'memory').in('dst_id', ids);
  };
  for (const it of items as any[]) {
    let note = '';
    try {
      const id = it.ref ? Number(it.ref.slice(1)) : 0;
      if (it.kind === 'event' || it.kind === 'todo' || it.kind === 'memo') {
        if (it.op === 'create') {
          const row = it.kind === 'event'
            ? { kind: 'event', day: it.day, time: it.time ?? '', end_time: it.time && it.end && it.end > it.time ? it.end : '', title: it.title, location: it.location ?? '', note: it.note ?? '' }
            : { kind: it.kind, day: taipeiDay(now), time: '', end_time: '', title: it.title, location: '', note: '' };
          // 已經有的行程不再存一次（aprico-evd.ts）。外部 app 不補舊的那筆（要能完整復原）。
          const { dup } = row.kind === 'event' ? await evdCheck(db, userId, [row]) : { dup: [] };
          if (dup.length) {
            results.push(`= ${describe([it])}：已經有了，沒有再存`);
            continue;
          }
          const newId = await insertRow(db, 'pico_events', { line_user_id: userId, ...row, ...app });
          await record('pico_events', newId, 'insert');
        } else {
          const patch: Record<string, unknown> = {};
          for (const [k, col] of [['day', 'day'], ['time', 'time'], ['end', 'end_time'], ['title', 'title'], ['location', 'location'], ['note', 'note']]) if (it[k] !== undefined) patch[col] = it[k];
          await update('pico_events', id, patch, (r) => r.kind === it.kind && !r.archived);
        }
      } else if (it.kind === 'memory') {
        if (it.op === 'create') await addMemory({ category: it.category, topic: it.topic, fact: it.fact, layer: it.layer });
        else {
          const patch = Object.fromEntries(['category', 'topic', 'fact', 'layer'].filter((k) => it[k] !== undefined).map((k) => [k, it[k]]));
          await update('pico_memories', id, patch, (r) => r.layer === 'L0' || r.layer === 'L1');
        }
      } else if (it.op === 'create') {
        const day = it.day ?? taipeiDay(now);
        const appName = appOf(conn).slice(0, 60);
        const newId = await insertRow(db, 'pico_reports', { line_user_id: userId, day, title: it.title, body: it.body, topic: it.topic ?? '', source: 'app', connection_id: conn.id, app_name: appName });
        await record('pico_reports', newId, 'insert');
        const highlights: string[] = it.highlights ?? [];
        const old = highlights.length && latestOnly(it.topic) ? await oldHighlights(db, userId, appName, it.topic, newId) : [];
        if (old.some((o: any) => o.day > day)) note = '：已經有較新的重點，這份只存全文';
        else {
          // 使用者自己又提過的（weight > 1）留著。新的全部存好才拿掉舊的；中途失敗會跳到 catch，舊的還在。
          const gone = old.map((o: any) => o.row).filter((m: any) => (m.weight ?? 1) <= 1);
          for (const h of highlights) await addMemory({ category: '工作', topic: String(it.topic || it.title).slice(0, 12), fact: h, layer: 'L1', report_id: newId }, gone.length);
          if (gone.length) await dropMemories(gone);
        }
      } else {
        const patch = Object.fromEntries(['day', 'title', 'body', 'topic'].filter((k) => it[k] !== undefined).map((k) => [k, it[k]]));
        await update('pico_reports', id, patch, () => true);
      }
      results.push(`✓ ${describe([it])}${note}`);
    } catch (e) {
      results.push(`✗ ${describe([it])}：${(e as Error).message}`);
    }
  }
  return results;
}

/** pico_propose：存成提議，「記住／不要」卡片排進推播佇列，在本人的早上或晚上時間送。 */
export async function propose(db: any, push: Push, conn: WriteConn, args: any, now: number) {
  if (Number(args?.rules_version) !== (await rulesVersion(db))) return { error: `規則已更新，請先讀 pico_rules（目前版本 ${await rulesVersion(db)}）` };
  const c = cleanItems(args?.items, conn.scopes);
  if ('error' in c) return c;
  const since = new Date(Date.parse(taipeiDay(now) + 'T00:00:00+08:00')).toISOString();
  const { count } = await db.from('pico_proposals').select('id', { count: 'exact', head: true }).eq('connection_id', conn.id).gte('created_at', since);
  if ((count ?? 0) >= PROPOSALS_PER_DAY) return { error: '今天的提議次數已達上限，明天再試。' };
  const id = await insertRow(db, 'pico_proposals', { line_user_id: conn.line_user_id, connection_id: conn.id, app_name: appOf(conn), items: c.items, status: 'pending', expires_at: new Date(now + 7 * 86400000).toISOString() });
  await push(conn.line_user_id, [
    picoCard(`🔌 ${appOf(conn)} 想記住`, `${describe(c.items)}\n\n按「記住」才會寫進你的皮可；7 天內沒回覆就作廢。`, [
      { label: '記住', data: `pico_prop:${id}:y`, main: true },
      { label: '不要', data: `pico_prop:${id}:n` },
    ]),
  ]).catch(() => {});
  return { ok: true, proposal: id, status: 'pending', note: '已排進使用者的 LINE 通知，會在使用者自己設定的早上或晚上時間送到；使用者按「記住」才會寫入。' };
}

/** pico_write：只在開放寫入期間，直接寫，每筆可復原。 */
export async function write(db: any, push: Push, conn: WriteConn, args: any, now: number) {
  if (!conn.write_until || Date.parse(conn.write_until) <= now) return { error: '使用者沒有開放寫入，請改用 pico_propose。' };
  if (Number(args?.rules_version) !== (await rulesVersion(db))) return { error: `規則已更新，請先讀 pico_rules（目前版本 ${await rulesVersion(db)}）` };
  const c = cleanItems(args?.items, conn.scopes);
  if ('error' in c) return c;
  const used = conn.write_count ?? 0;
  if (used + c.items.length > MAX_ITEMS) return { error: `這次開放最多 ${MAX_ITEMS} 筆，還剩 ${MAX_ITEMS - used} 筆。` };
  const results = await applyItems(db, conn.line_user_id, conn, c.items, true, now);
  const count = used + c.items.length;
  const full = count >= MAX_ITEMS;
  await db.from('pico_connections').update({ write_count: count, ...(full ? { write_until: new Date(now).toISOString() } : {}) }).eq('id', conn.id);
  if (full) await sendSummary(db, push, { ...conn, write_count: count }, now);
  return { ok: true, results, left: MAX_ITEMS - count, ...(full ? { note: '已達 20 筆，這次開放寫入結束。' } : {}) };
}

/** 一次開放寫入結束：推摘要＋「全部復原」，並標記已送。 */
export async function sendSummary(db: any, push: Push, conn: WriteConn, now: number) {
  if (!conn.write_started_at) return;
  const { data: logs } = await db.from('pico_write_log').select('op').eq('connection_id', conn.id).eq('line_user_id', conn.line_user_id).gte('at', conn.write_started_at).is('undone_at', null);
  const added = (logs ?? []).filter((l: any) => l.op === 'insert').length;
  const changed = (logs ?? []).filter((l: any) => l.op === 'update').length;
  await db.from('pico_connections').update({ write_summary_sent_at: new Date(now).toISOString() }).eq('id', conn.id);
  const swapped = (logs ?? []).length - added - changed;
  if (!added && !changed) return;
  await push(conn.line_user_id, [
    picoCard(`🔌 ${appOf(conn)} 開放寫入結束`, `這次新增 ${added} 筆、修改 ${changed} 筆${swapped ? `、換掉舊重點 ${swapped} 筆` : ''}。\n\n不滿意可以在 ${UNDO_HOURS} 小時內全部復原（修改過的會回到原本的內容）。`, [
      { label: '全部復原', data: `pico_undo:${conn.id}:${Date.parse(conn.write_started_at)}` },
    ]),
  ]).catch(() => {});
}

/** 全部復原：這個連線從 since 起、24 小時內、還沒復原的寫入，由新到舊撤銷。回傳筆數。 */
export async function undoWindow(db: any, userId: string, connectionId: number, since: number, now: number) {
  const from = new Date(Math.max(since, now - UNDO_HOURS * 3600000)).toISOString();
  const { data: logs } = await db.from('pico_write_log').select('*').eq('line_user_id', userId).eq('connection_id', connectionId).gte('at', from).is('undone_at', null).order('id', { ascending: false }).limit(200);
  let n = 0;
  for (const l of logs ?? []) {
    // delete（被新報告換掉的重點）→ 原樣放回去，實體與向量由補抽排程重算。
    const { error } = l.op === 'delete'
      ? await db.from(l.table_name).insert([{ ...l.before, id: l.row_id, line_user_id: userId }])
      : await (l.op === 'insert' ? db.from(l.table_name).delete() : db.from(l.table_name).update({ ...l.before, embedding: null, brain_at: null })).eq('id', l.row_id).eq('line_user_id', userId);
    if (error) continue;
    await db.from('pico_write_log').update({ undone_at: new Date(now).toISOString() }).eq('id', l.id);
    n++;
  }
  return n;
}

/** 排程（每 10 分鐘）：到期的開放寫入送摘要；過期的提議標記 expired。 */
export async function writeTick(db: any, push: Push, now: number) {
  const at = new Date(now).toISOString();
  await db.from('pico_proposals').update({ status: 'expired' }).eq('status', 'pending').lte('expires_at', at);
  const { data } = await db.from('pico_connections').select('id,line_user_id,app_name,scopes,write_until,write_started_at,write_count').not('write_started_at', 'is', null).is('write_summary_sent_at', null).lte('write_until', at).limit(50);
  for (const c of data ?? []) await sendSummary(db, push, c, now);
  return (data ?? []).length;
}

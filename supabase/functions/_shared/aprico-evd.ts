// 行程防重複（evd）：同一個人、同一天、開始時間一樣，標題去掉符號、括號和時間後一個包含另一個或大致相同，
// 就算同一筆（沒有時間的行程只比標題，而且要更像）。聊天、拍照、收到的訊息、每晚整理、群組整理、外部 app
// 寫入都走這裡：重複的不再新增，只把舊的那筆缺的地點／結束時間補上。聊天或拍照被略過的，24 小時內說
// 「還是要新增」就另外存一筆。只比對行程（kind = event），待辦・備忘照舊。

export const EVD_AGAIN_WORD = '還是要新增';
export const EVD_KEEP_HOURS = 24;
const EVD_MAX_SKIP = 20;
const EVD_TIME = /\d{1,2}[:：]\d{2}(\s*[-~～–—至到]\s*\d{1,2}[:：]\d{2})?/g;
const EVD_DAY = /^\d{4}-\d{2}-\d{2}$/;
const EVD_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export type EvdRow = { kind?: string; day: string | null; time?: string | null; end_time?: string | null; title: string; location?: string | null; id?: number };
export type EvdDup = { row: EvdRow; hit: EvdRow };

/** 比對用的標題：全形轉半形、去掉時間、空白、符號與括號。 */
export function evdKey(title: unknown) {
  return String(title ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(EVD_TIME, '')
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

const evdPairs = (s: string) => {
  const chars = [...s];
  const out: string[] = [];
  for (let i = 0; i + 1 < chars.length; i++) out.push(chars[i] + chars[i + 1]);
  return out;
};
/** 兩個標題相鄰兩字的重疊比例（0～1）。 */
export function evdDice(a: string, b: string) {
  const pa = evdPairs(a),
    pb = evdPairs(b);
  if (!pa.length || !pb.length) return 0;
  const left = [...pb];
  let hit = 0;
  for (const p of pa) {
    const i = left.indexOf(p);
    if (i >= 0) (hit++, left.splice(i, 1));
  }
  return (2 * hit) / (pa.length + pb.length);
}
const evdPrefix = (a: string, b: string) => {
  const ca = [...a],
    cb = [...b];
  let n = 0;
  while (n < ca.length && n < cb.length && ca[n] === cb[n]) n++;
  return n;
};

/** 這兩筆行程是不是同一個。 */
export function evdSame(a: EvdRow, b: EvdRow) {
  if (!a?.day || a.day !== b?.day) return false;
  const ta = a.time ?? '',
    tb = b.time ?? '';
  if (ta !== tb) return false;
  const ka = evdKey(a.title),
    kb = evdKey(b.title);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const short = Math.min([...ka].length, [...kb].length),
    long = Math.max([...ka].length, [...kb].length);
  const dice = evdDice(ka, kb);
  // 沒有時間：一個包含另一個時，短的至少要是長的一半（「醒獅團…；耳穴專業班」不吃掉「耳穴專業班」）。
  if (!ta) return (short >= 4 && short * 2 >= long && (ka.includes(kb) || kb.includes(ka))) || dice >= 0.7;
  if (short >= 2 && (ka.includes(kb) || kb.includes(ka))) return true;
  if (dice >= 0.5 || evdPrefix(ka, kb) >= 4) return true;
  // 一筆把地點寫在標題裡、另一筆寫在地點欄：地點對得上、標題也有重疊才算。
  const la = evdKey(a.location),
    lb = evdKey(b.location);
  return dice > 0 && ((lb.length >= 3 && ka.includes(lb)) || (la.length >= 3 && kb.includes(la)));
}

/** 把要新增的列分成「新增」和「已經有了」（也比對同一批裡彼此重複的）。只看行程。 */
export function evdSplit<T extends EvdRow>(existing: EvdRow[], rows: T[]) {
  const keep: T[] = [];
  const dup: { row: T; hit: EvdRow }[] = [];
  for (const r of rows) {
    if ((r.kind ?? 'event') !== 'event' || !r.day) {
      keep.push(r);
      continue;
    }
    const hit = existing.find((e) => evdSame(r, e)) ?? keep.find((k) => (k.kind ?? 'event') === 'event' && evdSame(r, k));
    if (hit) dup.push({ row: r, hit });
    else keep.push(r);
  }
  return { keep, dup };
}

/** 這個人那幾天還在的行程。 */
export async function evdExisting(db: any, userId: string, days: string[]) {
  const list = [...new Set(days.filter((d) => EVD_DAY.test(d ?? '')))];
  if (!list.length) return [] as EvdRow[];
  const { data } = await db
    .from('pico_events')
    .select('id,kind,day,time,end_time,title,location')
    .eq('line_user_id', userId)
    .eq('kind', 'event')
    .eq('archived', false)
    .in('day', list)
    .limit(500);
  return (data ?? []) as EvdRow[];
}

/** 新增前比對：回傳要新增的列和重複的列。 */
export async function evdCheck<T extends EvdRow>(db: any, userId: string, rows: T[]) {
  const events = rows.filter((r) => (r.kind ?? 'event') === 'event' && r.day);
  if (!events.length) return { keep: rows, dup: [] as { row: T; hit: EvdRow }[] };
  return evdSplit(await evdExisting(db, userId, events.map((r) => r.day as string)), rows);
}

/** 重複的那筆：舊的沒有地點／結束時間、新的有，就補上（不改標題和時間）。 */
export async function evdFill(db: any, userId: string, dup: EvdDup[]) {
  for (const { row, hit } of dup) {
    if (!hit.id) continue;
    const patch: Record<string, string> = {};
    if (!hit.location && row.location) patch.location = String(row.location).slice(0, 60);
    if (!hit.end_time && hit.time && row.end_time && EVD_HHMM.test(row.end_time) && row.end_time > hit.time) patch.end_time = row.end_time;
    if (!Object.keys(patch).length) continue;
    await db.from('pico_events').update(patch).eq('id', hit.id).eq('line_user_id', userId);
    Object.assign(hit, patch);
  }
}

const evdLine = (r: EvdRow) => `・${String(r.day ?? '').slice(5).replace('-', '/')}${r.time ? ` ${r.time}` : ''} ${r.title}`;

/** 告訴本人哪些沒有再存；ask = 可以說「還是要新增」。 */
export function evdNote(dup: EvdDup[], ask = true) {
  if (!dup.length) return '';
  const lines = dup.slice(0, 10).map((d) => evdLine(d.hit));
  return `🔁 這${dup.length > 1 ? ` ${dup.length} ` : ''}筆行程已經有了，沒有再存一次：\n${lines.join('\n')}${dup.length > 10 ? `\n…共 ${dup.length} 筆` : ''}${
    ask ? `\n\n真的要再存一筆，${EVD_KEEP_HOURS} 小時內說「${EVD_AGAIN_WORD}」。` : ''
  }`;
}

/** 記下被略過的（給「還是要新增」用，24 小時內有效，只留最近一次）。 */
export async function evdRemember(db: any, userId: string, dup: EvdDup[], now = Date.now()) {
  if (!dup.length) return;
  const evd_skip = dup.slice(0, EVD_MAX_SKIP).map(({ row }) => ({
    day: row.day,
    time: row.time ?? '',
    end_time: row.end_time ?? '',
    title: String(row.title).slice(0, 80),
    location: String(row.location ?? '').slice(0, 60),
  }));
  await db
    .from('pico_users')
    .update({ evd_skip, evd_skip_until: new Date(now + EVD_KEEP_HOURS * 3600000).toISOString() })
    .eq('line_user_id', userId);
}

/** 「還是要新增」：把最近被略過的行程照原樣存進去。回傳要回覆的文字。 */
export async function evdAgain(db: any, userId: string, now = Date.now()) {
  const { data: me } = await db.from('pico_users').select('evd_skip,evd_skip_until').eq('line_user_id', userId).limit(1).maybeSingle();
  const list = Array.isArray(me?.evd_skip) ? me.evd_skip : [];
  const fresh = me?.evd_skip_until && Date.parse(me.evd_skip_until) > now;
  if (!list.length || !fresh) return '現在沒有被略過的行程。';
  const rows = list
    .filter((r: any) => EVD_DAY.test(r?.day ?? '') && String(r?.title ?? '').trim())
    .map((r: any) => ({
      line_user_id: userId,
      kind: 'event',
      day: r.day,
      time: EVD_HHMM.test(r.time ?? '') ? r.time : '',
      end_time: EVD_HHMM.test(r.end_time ?? '') ? r.end_time : '',
      title: String(r.title).slice(0, 80),
      location: String(r.location ?? '').slice(0, 60),
      amount: null,
    }));
  if (rows.length) {
    const { error } = await db.from('pico_events').insert(rows);
    if (error) return '暫時存不了，請稍後再說一次「還是要新增」。';
  }
  await db.from('pico_users').update({ evd_skip: null, evd_skip_until: null }).eq('line_user_id', userId);
  return `📅 好，另外存了 ${rows.length} 筆：\n${rows.map(evdLine).join('\n')}`;
}

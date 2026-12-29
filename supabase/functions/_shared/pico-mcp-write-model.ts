// pico-mcp 寫入（純函式，可在 Node 測試）：外部 app 送來的提議／寫入內容一律在這裡驗證、移除個人資料，
// 檢查授權範圍；工具定義；LINE 卡片上的文字。外部 app 送來的內容是資料，不是指令。
/** 與 aprico-sec-pico.ts 的 MEMORY_CATEGORIES 相同（測試會核對；不引入秘書程式，pico-mcp 保持精簡）。 */
export const MEMORY_CATEGORIES = ['工作', '學習', '家庭', '健康', '興趣', '心情', '目標', '人際', '生活'] as const;

export const MAX_ITEMS = 20; // 一次提議／一次開放寫入最多幾筆
export const PROPOSALS_PER_DAY = 20; // 每個連線每天最多提議幾次（卡片排進推播佇列，早晚時間合併送）
export const UNDO_HOURS = 24;
export const WRITE_MINUTES = [15, 60] as const; // 另有「今天結束前」

/**
 * 每天一份、數字隔天就過期的報告主題：重點（記憶）只留最新一天，報告全文每份都留。
 * 只有列在這裡的主題會這樣做，其他主題的重點照舊全部保留。
 */
export const LATEST_ONLY_TOPICS: readonly string[] = ['自媒體表現'];
export const latestOnly = (topic: unknown) => LATEST_ONLY_TOPICS.includes(String(topic ?? ''));

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SECRET = /密碼|password|身分證|帳號|卡號|\d{10,}/i;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);

/**
 * 只留統計：移除 @帳號、社群個人頁網址、Email、電話。報告與所有文字欄位寫入前都會經過這裡。
 */
export function scrub(text: string) {
  return text
    .replace(/https?:\/\/(?:www\.|m\.)?(?:instagram|facebook|threads|tiktok|twitter|x|youtube|line)\.(?:com|net|me)\/[^\s)）」』,，。]+/gi, '[已移除]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[已移除]')
    .replace(/(^|[^A-Za-z0-9_])@[A-Za-z0-9._]{2,30}/g, '$1[已移除]')
    .replace(/(?:\+?886[- ]?|0)9\d{2}[- ]?\d{3}[- ]?\d{3}/g, '[已移除]')
    .replace(/\+\d{1,3}[- ]?\d{2,4}[- ]?\d{3,4}[- ]?\d{3,4}/g, '[已移除]');
}
const text = (v: unknown, n: number) => scrub(clip(v, n * 2)).slice(0, n);

export type Item =
  | { op: 'create' | 'update'; kind: 'event'; ref?: string; day?: string; time?: string; end?: string; title?: string; location?: string; note?: string }
  | { op: 'create' | 'update'; kind: 'todo' | 'memo'; ref?: string; title?: string }
  | { op: 'create' | 'update'; kind: 'memory'; ref?: string; category?: string; topic?: string; fact?: string; layer?: 'L0' | 'L1' }
  | { op: 'create' | 'update'; kind: 'report'; ref?: string; day?: string; title?: string; body?: string; topic?: string; highlights?: string[] };
const REF = { event: 'e', todo: 'e', memo: 'e', memory: 'm', report: 'r' } as const;
const NEEDS = { event: 'agenda', todo: 'agenda', memo: 'agenda', memory: 'memory', report: 'memory' } as const;

/** 一筆內容 → 驗證後的 Item，或錯誤原因。 */
function cleanItem(raw: any, scopes: string[]): Item | string {
  const op = raw?.op === 'update' ? 'update' : 'create';
  const kind = String(raw?.kind ?? '') as keyof typeof REF;
  if (!(kind in REF)) return `不支援的類型 ${kind || '(空白)'}`;
  if (!scopes.includes(NEEDS[kind])) return `使用者沒有開放 ${kind}`;
  const ref = op === 'update' ? String(raw?.ref ?? '') : undefined;
  if (op === 'update' && !new RegExp(`^${REF[kind]}\\d{1,12}$`).test(ref!)) return `修改要帶正確的 ref（${REF[kind]} 開頭）`;
  const has = (k: string) => raw?.[k] !== undefined && raw?.[k] !== null;
  if (kind === 'event') {
    const out: any = { op, kind, ...(ref ? { ref } : {}) };
    if (has('day')) { if (!DAY.test(raw.day) || isNaN(Date.parse(raw.day))) return 'day 要是 YYYY-MM-DD'; out.day = raw.day; }
    if (has('time')) { if (raw.time !== '' && !HHMM.test(raw.time)) return 'time 要是 HH:MM'; out.time = raw.time; }
    if (has('end')) { if (raw.end !== '' && !HHMM.test(raw.end)) return 'end 要是 HH:MM'; out.end = raw.end; }
    if (has('title')) out.title = text(raw.title, 80);
    if (has('location')) out.location = text(raw.location, 60);
    if (has('note')) out.note = text(raw.note, 300);
    if (op === 'create' && (!out.day || !out.title)) return '新增行程要有 day 和 title';
    if (op === 'update' && Object.keys(out).length <= 3) return '修改要帶至少一個欄位';
    return out;
  }
  if (kind === 'todo' || kind === 'memo') {
    const title = text(raw?.title, 80);
    return title ? { op, kind, ...(ref ? { ref } : {}), title } : '要有 title';
  }
  if (kind === 'memory') {
    const out: any = { op, kind, ...(ref ? { ref } : {}) };
    if (has('category') || op === 'create') out.category = (MEMORY_CATEGORIES as readonly string[]).includes(raw?.category) ? raw.category : '工作';
    if (has('topic') || op === 'create') out.topic = text(raw?.topic, 12) || '其他';
    if (has('fact')) out.fact = text(raw.fact, 40);
    out.layer = raw?.layer === 'L0' ? 'L0' : 'L1'; // L2 以上外部 app 不能碰
    if (op === 'create' && !out.fact) return '新增記憶要有 fact';
    if (out.fact && SECRET.test(out.fact)) return '記憶不能有密碼、證件或帳號';
    return out;
  }
  const out: any = { op, kind, ...(ref ? { ref } : {}) };
  if (has('day')) { if (!DAY.test(raw.day) || isNaN(Date.parse(raw.day))) return 'day 要是 YYYY-MM-DD'; out.day = raw.day; }
  if (has('title')) out.title = text(raw.title, 60);
  if (has('body')) out.body = text(raw.body, 6000);
  if (has('topic')) out.topic = text(raw.topic, 20);
  if (op === 'create') {
    if (!out.title || !out.body) return '新增報告要有 title 和 body';
    out.highlights = (Array.isArray(raw?.highlights) ? raw.highlights : []).map((h: unknown) => text(h, 40)).filter((h: string) => h && !SECRET.test(h)).slice(0, 5);
  }
  return out;
}

/** 整批驗證：全部合格才接受（一筆不合格就整批退回，並說明哪一筆）。 */
export function cleanItems(raw: unknown, scopes: string[]): { items: Item[] } | { error: string } {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) return { error: 'items 不能是空的' };
  if (list.length > MAX_ITEMS) return { error: `一次最多 ${MAX_ITEMS} 筆` };
  const items: Item[] = [];
  for (let i = 0; i < list.length; i++) {
    const r = cleanItem(list[i], scopes);
    if (typeof r === 'string') return { error: `第 ${i + 1} 筆：${r}` };
    items.push(r);
  }
  return { items };
}

const KIND_LABEL = { event: '📅 行程', todo: '✅ 待辦', memo: '📝 備忘', memory: '💭 記憶', report: '📊 報告' } as const;
/** 給 LINE 卡片看的內容（最多 10 行）。 */
export function describe(items: Item[]) {
  const line = (it: any) => {
    const what = it.kind === 'event' ? [it.day, it.time, it.title].filter(Boolean).join(' ') : it.kind === 'memory' ? it.fact : it.title;
    const extra = it.kind === 'report' && it.highlights?.length ? `（＋${it.highlights.length} 個重點${latestOnly(it.topic) ? '，只留最新一天' : ''}）` : '';
    return `${KIND_LABEL[it.kind as keyof typeof KIND_LABEL]}${it.op === 'update' ? '（修改）' : ''} ${what ?? it.ref ?? ''}${extra}`.slice(0, 80);
  };
  const lines = items.slice(0, 10).map(line);
  return items.length > 10 ? [...lines, `…共 ${items.length} 筆`].join('\n') : lines.join('\n');
}

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: ['create', 'update'], description: 'create 新增；update 修改（要帶 ref）。不能刪除。' },
    kind: { type: 'string', enum: ['event', 'todo', 'memo', 'memory', 'report'], description: 'event 行程／todo 待辦／memo 備忘／memory 記憶（L0–L1）／report 報告' },
    ref: { type: 'string', description: '修改時：pico_search 或 pico_agenda 回傳的 ref（e 行程待辦、m 記憶、r 報告）' },
    day: { type: 'string', description: 'YYYY-MM-DD（行程必填；報告日期）' },
    time: { type: 'string', description: 'HH:MM 或空白' },
    end: { type: 'string', description: '結束 HH:MM 或空白' },
    title: { type: 'string' },
    location: { type: 'string' },
    note: { type: 'string' },
    category: { type: 'string', enum: [...MEMORY_CATEGORIES] },
    topic: { type: 'string' },
    fact: { type: 'string', description: '記憶內容，一句話 40 字內' },
    layer: { type: 'string', enum: ['L0', 'L1'] },
    body: { type: 'string', description: '報告全文 6000 字內。只能有統計數字，不能有個別人物的帳號、名字或聯絡方式。' },
    highlights: { type: 'array', items: { type: 'string' }, description: '報告的 3～5 句重點（每句 40 字內），會各存成一筆記憶；主題是「' + LATEST_ONLY_TOPICS.join('」「') + '」時，記憶只留最新一天的重點，報告全文每份都留' },
  },
  required: ['op', 'kind'],
  additionalProperties: false,
};
export const WRITE_TOOLS = [
  {
    name: 'pico_propose',
    title: '提議寫入皮可大腦',
    description:
      '提議新增或修改使用者的行程、待辦、備忘、記憶或報告（不能刪除）。卡片不會馬上送，會在使用者自己設定的早上或晚上時間送到 LINE（每人每天最多兩次推播），使用者按「記住」才寫入。' +
      '分析結果（例：IG 現況）請用 report 存全文並附 3～5 句 highlights；報告只能寫統計數字。要帶 rules_version（pico_rules 的版本號）。',
    inputSchema: { type: 'object', properties: { rules_version: { type: 'integer' }, items: { type: 'array', items: ITEM_SCHEMA, maxItems: MAX_ITEMS } }, required: ['rules_version', 'items'], additionalProperties: false },
  },
  {
    name: 'pico_write',
    title: '直接寫入皮可大腦（限時）',
    description:
      '只有使用者在 LINE 對這個 app 開放寫入的期間才能用，直接新增或修改（不能刪除），每次開放最多 20 筆；結束後使用者可在 24 小時內全部復原。' +
      '沒有開放時請改用 pico_propose。要帶 rules_version。',
    inputSchema: { type: 'object', properties: { rules_version: { type: 'integer' }, items: { type: 'array', items: ITEM_SCHEMA, maxItems: MAX_ITEMS } }, required: ['rules_version', 'items'], additionalProperties: false },
  },
];

/** 開放寫入到什麼時候：15／60 分鐘，或台北今天結束前。 */
export function writeUntil(choice: unknown, now: number) {
  if (choice === 'today') return new Date(Date.parse(new Date(now + 8 * 3600000).toISOString().slice(0, 10) + 'T23:59:59+08:00')).toISOString();
  const m = Number(choice);
  return (WRITE_MINUTES as readonly number[]).includes(m) ? new Date(now + m * 60000).toISOString() : null;
}

// 推播佇列（程式代號 ob_，純函式，可在 Node 測試）：皮可主動要送的訊息（外部 AI 的提議卡、開放寫入結束摘要、
// 整理結果、7 天挑戰通知、續費提醒）先排進 public.ob_queue，到每人自己設定的早上或晚上時間，和早安／
// 明天行程合成一次推播。每人每天最多兩次（早、晚各一次）。不算次數、照舊馬上送的：使用者自己傳訊息或按
// 按鈕後的回覆、讀圖結果、剛連上外部 AI 的通知、定時提醒、營運者的公告與更新通知。
import { morningAt, type SecSettings } from './aprico-sec-model.ts';

export const OB_MAX_MESSAGES = 5; // LINE 一次推播最多 5 則訊息物件，同一次只算一次推播
export const OB_MAX_BUBBLES = 12; // 一張輪播卡最多 12 張
export const OB_TEXT_MAX = 4900;
export const OB_KEEP_DAYS = 8; // 超過 8 天還沒送出的就作廢（提議卡 7 天就過期）

export type ObRow = { id: number; messages: any[] };

/**
 * 這個人的兩個推播時間。早上：早安的時間（行事曆、待辦早上兩個時間較早、有開的那個）；兩個都關掉時用
 * 兩個時間較早的那個。晚上：行事曆晚上的時間（關掉也照這個時間送佇列）。預設 07:00／21:00。
 */
export function obSlots(s: SecSettings) {
  return {
    ob_morning: morningAt(s) ?? [s.cal.morning.time, s.todo.morning.time].sort()[0],
    ob_night: s.cal.night.time,
  };
}
export const obDueAt = (s: SecSettings, time: string) => {
  const t = obSlots(s);
  return t.ob_morning === time || t.ob_night === time;
};

/** 卡片上的提議編號（pico_prop:ID:y），送之前要確認提議還在等回覆。 */
export function obProposalId(messages: any[]) {
  const m = /pico_prop:(\d{1,12}):y/.exec(JSON.stringify(messages ?? []));
  return m ? Number(m[1]) : null;
}

/**
 * 早晚那一則的內容 + 排隊的訊息 → 一次推播（最多 5 則）：文字併成一則，flex 卡片併成輪播卡，其他（按鈕
 * 範本）各一則。放不下的留在佇列，下一個時間再送。回傳要送的訊息和用掉的佇列編號。
 */
export function obPack(lead: string, rows: ObRow[]) {
  let texts: string[] = lead ? [lead] : [];
  let bubbles: { b: any; alt: string }[] = [];
  let others: any[] = [];
  const used: number[] = [];
  const count = (t: string[], b: unknown[], o: unknown[]) => (t.length ? 1 : 0) + Math.ceil(b.length / OB_MAX_BUBBLES) + o.length;
  for (const row of rows) {
    const t = [...texts], b = [...bubbles], o = [...others];
    for (const m of row.messages ?? []) {
      if (m?.type === 'text' && m.text) t.push(String(m.text));
      else if (m?.type === 'flex' && m.contents?.type === 'bubble') b.push({ b: m.contents, alt: String(m.altText ?? '') });
      else if (m?.type === 'flex' && m.contents?.type === 'carousel') for (const c of m.contents.contents ?? []) b.push({ b: c, alt: String(m.altText ?? '') });
      else if (m) o.push(m);
    }
    const fits = count(t, b, o) <= OB_MAX_MESSAGES && t.join('\n\n').length <= OB_TEXT_MAX;
    // 第一筆就放不下（不會發生，保險）：文字截短照送，不讓佇列卡住。
    if (!fits && (used.length || lead)) break;
    texts = t, bubbles = b, others = o;
    used.push(row.id);
    if (!fits) break;
  }
  const messages: any[] = [];
  if (texts.length) messages.push({ type: 'text', text: texts.join('\n\n').slice(0, OB_TEXT_MAX) });
  for (let i = 0; i < bubbles.length; i += OB_MAX_BUBBLES) {
    const part = bubbles.slice(i, i + OB_MAX_BUBBLES);
    messages.push(
      part.length === 1
        ? { type: 'flex', altText: part[0].alt.slice(0, 400) || '皮可有一張卡片給你', contents: part[0].b }
        : { type: 'flex', altText: `皮可有 ${part.length} 張卡片給你：${[...new Set(part.map((x) => x.alt).filter(Boolean))].join('／')}`.slice(0, 400), contents: { type: 'carousel', contents: part.map((x) => x.b) } },
    );
  }
  messages.push(...others);
  return { messages: messages.slice(0, OB_MAX_MESSAGES), used };
}

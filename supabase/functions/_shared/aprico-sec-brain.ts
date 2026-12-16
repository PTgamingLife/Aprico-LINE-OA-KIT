// 秘書 ↔ 皮可大腦的接點：把大腦背景與「順便抽實體」加進現有那一次 AI 呼叫（不多呼叫一次），
// 回覆後存實體與關係、記錄 token 用量。沒有 brain（測試、舊流程）時完全照舊。
import { BRAIN_INSTRUCTIONS, cleanSources, RECALL_INSTRUCTIONS, type Recall, type Saved, withBrain } from './pico-brain-model.ts';
import { type Brain, catchUp, knownNames, logUsage, pendingRows, saveBrain } from './pico-brain.ts';
import { useTick } from './aprico-member.ts';
import { type Push, writeTick } from './pico-mcp-write.ts';

export type Ask = { instructions: string; input: Record<string, unknown>; schema: any };

/**
 * 要送給 AI 的請求。on：要抽實體；rec：有大腦背景（提問、皮可聊天）就帶上，並要 AI 回 sources。
 */
export function brainAsk(base: Ask, on: boolean, rec: Recall | null, known: string[] = []) {
  if (!on) return { instructions: base.instructions, input: JSON.stringify(base.input), schema: base.schema };
  return {
    instructions: base.instructions + BRAIN_INSTRUCTIONS + (rec ? RECALL_INSTRUCTIONS : ''),
    input: JSON.stringify({ ...base.input, brain: rec ? { known: rec.known, items: rec.items, profile: rec.profile } : { known } }),
    schema: withBrain(base.schema, !!rec),
  };
}

/** 抽實體但沒有大腦背景時，先拿已知實體名稱（讓 AI 沿用）。 */
export const knownFor = (db: any, brain: Brain | undefined, userId: string) =>
  brain ? knownNames(db, userId).catch(() => [] as string[]) : Promise.resolve([] as string[]);

/**
 * AI 回覆後：記錄用量；把這一輪新存的資料（以標題找回）連上抽出的實體。
 * rows：[{kind, titles}] 新存的行程／記憶；extra：已知 id 的資料（例如整理過的訊息）。
 */
export async function brainAfter(
  db: any,
  brain: Brain | undefined,
  userId: string,
  purpose: string,
  r: any,
  out: any,
  rec: Recall | null,
  rows: { kind: Saved['kind']; titles: string[] }[],
  now: number,
  extra: Saved[] = [],
) {
  // 費用每次都記（會員／試用的月額度用它算），大腦關著也一樣。
  await logUsage(db, userId, purpose, r, rec?.items.length ?? 0, rec ? cleanSources(out?.sources, rec.items) : []).catch(() => {});
  if (!brain) return;
  try {
    if (!out) return;
    const saved = (await Promise.all(rows.map((x) => pendingRows(db, userId, x.kind, x.titles)))).flat();
    await saveBrain(db, brain, userId, out.brain, [...saved, ...extra], now);
  } catch {
    // 大腦是加分項，不影響回覆。
  }
}

/**
 * POST /pico-brain（pg_cron 每 10 分鐘，一次性 tick）：補抽一批還沒抽過實體的資料。
 * 從 sec-tick 拆出來：sec-tick 本身工作多，加上補抽會超過 Edge Function 的 CPU 上限。
 */
export async function picoBrainTick(req: Request, db: any, aiKey: string, brain: Brain, push: Push, now = Date.now(), fetcher: typeof fetch = fetch) {
  if (!(await useTick(req, db))) return Response.json({ error: 'unauthorized' }, { status: 401 });
  // 外部 app 開放寫入到期：送摘要＋「全部復原」；過期提議作廢。
  const windows = await writeTick(db, push, now).catch(() => 0);
  const brained = await catchUp(db, aiKey, brain, now, fetcher, 1).catch(() => 0);
  return Response.json({ brained, windows });
}

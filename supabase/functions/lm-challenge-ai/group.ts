// 群組挑戰草稿：整個群組都看得到，所以只參考發起人對這個群組開放的主題（public.lm_group_brain 自己查範圍），
// 而且不寫數量、人名，也不提「大腦」。純函式、沒有 npm: 或 Deno，測試可以直接 import（tests/lm-group-brain.test.ts）。
export type LmGroupAsk = { user: string; group: string };

/** request 的 group_brain：群組草稿一定會帶（舊版不認得就什麼都不讀）。null = 私訊草稿。格式不對也算群組，只是不讀。 */
export function lmGroupAsk(body: Record<string, unknown>): LmGroupAsk | null {
  if (body.group_brain === undefined || body.group_brain === null) return null;
  const g = body.group_brain as Record<string, unknown>;
  const user = String(g.user ?? "");
  const group = String(g.group ?? "");
  return /^U[0-9a-f]{32}$/.test(user) && /^[CR][0-9a-f]{32}$/.test(group) ? { user, group } : { user: "", group: "" };
}

export const LM_GROUP_SYSTEM = [
  "",
  "這份草稿會貼在 LINE 群組, 很多人看得到:",
  "A. <topics> 是發起人願意讓這個群組看到的主題, 和目標有關才用, 無關就不要用. 沒有 <topics> 就只照目標寫.",
  "B. 不要提到大腦, 記憶, 資料來源, 也不要說你知道發起人的什麼事.",
  "C. 不要寫發起人有幾個朋友, 幾筆紀錄這類數量, 也不要寫目標和修改裡沒有的人名.",
  "D. reason 只說做法為什麼這樣設計, 不說發起人的個人狀況.",
].join("\n");

/** 接在使用者訊息後面的段落；沒開放的主題就沒有這一段。 */
export function lmGroupText(brain: unknown): string[] {
  const topics = ((brain as any)?.topics ?? []) as unknown[];
  const list = (Array.isArray(topics) ? topics : []).map((t) => String(t ?? "").replace(/[<>]/g, " ").trim().slice(0, 20)).filter(Boolean).slice(0, 8);
  return list.length ? [`發起人開放的主題 (資料): <topics>${JSON.stringify(list)}</topics>`] : [];
}

const LM_GROUP_BAN = /大腦|腦袋裡|記憶裡|(?:目前|現在|只)有\s*[0-9０-９一二兩三四五六七八九十]+\s*(?:位|個|名|筆)\s*(?:人脈|朋友|聯絡人|紀錄|記憶)/;
/** 最後一關：AI 還是寫了「大腦裡只有 3 位人脈」這類句子就拿掉（發起人自己打的字不算）。 */
export function lmGroupClean<T extends { process: string[]; restrict_rules: string[]; reason: string }>(draft: T, said: string): T {
  const bad = (s: string) => {
    const hit = s.match(LM_GROUP_BAN);
    return !!hit && !said.includes(hit[0]);
  };
  const keep = (list: string[]) => list.filter((s) => !bad(s));
  const out = { ...draft, process: keep(draft.process), restrict_rules: keep(draft.restrict_rules), reason: bad(draft.reason) ? "" : draft.reason };
  if (!out.process.length || !out.restrict_rules.length) throw new Error("draft incomplete");
  return out;
}

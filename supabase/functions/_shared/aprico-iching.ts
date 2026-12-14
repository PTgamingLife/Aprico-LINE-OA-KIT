// 秘書版「卜卦」模組(三錢法・周易 64 卦)
// 使用者傳「卜卦」→ 回卡片;卡片按鈕「搖一爻」(postback)按 6 次成卦 → 回卦辭卡。一天一卦。
// 只用 reply(免費),不 push。Deno / Supabase Edge Function 可直接 import;Node 22 也可跑(測試用)。
//
// 接法(在 webhook 裡):
//   if (ichingIsCommand(text))            → reply(await ichingOnCommand(uid, store))
//   if (ichingIsPostback(postback.data))  → reply(await ichingOnPostback(uid, store))
// store:由秘書版自己實作(見 README 的 SQL),只需 get / set 兩個方法。
// 參數前綴 sec_ic_(秘書版程式代號);存檔表 pico_iching;付費會員才能用(接法見 aprico-secretary.ts)。

import SEC_IC_DATA from "./aprico-iching-data.json" with { type: "json" };
import { isPaidMember } from "./aprico-sec-ics.ts";
import { CENTER_LIFF } from "../../../src/center-menu.ts";

export const SEC_IC_PAGE = CENTER_LIFF + "/iching/index.html";

export type IcHex = { no: number; name: string; full: string; bits: string; judg: string; plain: string; lines: string[]; extra: string | null };
export type IcRecord = { sec_ic_lines: number[]; sec_ic_coins: number[][] }; // 初爻→上爻;6 老陰 7 少陽 8 少陰 9 老陽
export interface IcStore {
  get(uid: string, date: string): Promise<IcRecord | null>;
  set(uid: string, date: string, rec: IcRecord): Promise<void>;
}

export const SEC_IC_COMMAND = "卜卦";
export const SEC_IC_POSTBACK = "sec_ic=yao";

// 配色 A 煙雨水墨
const SEC_IC_C = { paper: "#F4F4F2", ink: "#1E1E1E", ink2: "#3A3A38", gray: "#7A7A78", gold: "#E3BE2B", goldDeep: "#B8951A", line: "#D9DAD6" };

const SEC_IC_HEX = SEC_IC_DATA as IcHex[];
const SEC_IC_BY_BITS = new Map(SEC_IC_HEX.map((h) => [h.bits, h]));
const SEC_IC_YAO_NAME: Record<number, string> = { 6: "老陰", 7: "少陽", 8: "少陰", 9: "老陽" };
const SEC_IC_POS = ["初", "二", "三", "四", "五", "上"];

// ---------- 規則 ----------
export function icTodayTaipei(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

// 三枚錢:正面 3、反面 2,合計 6–9
export function icCastYao(rand = Math.random): { value: number; coins: number[] } {
  const coins = [0, 1, 2].map(() => (rand() < 0.5 ? 2 : 3));
  return { value: coins.reduce((a, b) => a + b, 0), coins };
}

const icBit = (v: number) => (v === 7 || v === 9 ? "1" : "0");
export const icBits = (lines: number[]) => lines.map(icBit).join(""); // 由下而上 1=陽
export function icChangedBits(lines: number[]): string {
  if (!lines.some((v) => v === 6 || v === 9)) return "";
  return lines.map((v) => (v === 6 ? "1" : v === 9 ? "0" : icBit(v))).join("");
}
export const icHex = (bits: string) => SEC_IC_BY_BITS.get(bits) ?? null;
export const icYaoLabel = (i: number, v: number) => {
  const n = icBit(v) === "1" ? "九" : "六";
  return i === 0 || i === 5 ? `${SEC_IC_POS[i]}${n}` : `${n}${SEC_IC_POS[i]}`;
};

// ---------- 卡片 ----------
// 爻象:由上往下畫(上爻在最上);陽爻一整條、陰爻中間斷開;變爻右側標「變」
function icYaoRows(lines: number[]) {
  return lines.map((v, i) => {
    const yang = icBit(v) === "1", moving = v === 6 || v === 9;
    const bar = (flex: number) => ({ type: "box", layout: "vertical", flex, height: "10px", backgroundColor: moving ? SEC_IC_C.goldDeep : SEC_IC_C.ink, cornerRadius: "2px", contents: [] });
    return {
      type: "box", layout: "horizontal", spacing: "sm", alignItems: "center",
      contents: [
        { type: "text", text: icYaoLabel(i, v), size: "xs", color: SEC_IC_C.gray, flex: 2 },
        { type: "box", layout: "horizontal", flex: 6, spacing: "md", contents: yang ? [bar(1)] : [bar(1), bar(1)] },
        { type: "text", text: `${SEC_IC_YAO_NAME[v]}${moving ? "・變" : ""}`, size: "xs", color: moving ? SEC_IC_C.goldDeep : SEC_IC_C.gray, flex: 3, align: "end" },
      ],
    };
  }).reverse();
}

function icBubble(title: string, body: unknown[], button?: { label: string; data: string; display: string }) {
  return {
    type: "bubble",
    styles: { body: { backgroundColor: SEC_IC_C.paper }, footer: { backgroundColor: SEC_IC_C.paper } },
    body: {
      type: "box", layout: "vertical", spacing: "md",
      contents: [
        { type: "text", text: "今日一卦", size: "xs", color: SEC_IC_C.goldDeep, weight: "bold" },
        { type: "text", text: title, size: "lg", color: SEC_IC_C.ink, weight: "bold", wrap: true },
        { type: "separator", color: SEC_IC_C.gold },
        ...body,
      ],
    },
    ...(button ? {
      footer: {
        type: "box", layout: "vertical",
        contents: [{ type: "button", style: "primary", color: SEC_IC_C.ink, height: "sm",
          action: { type: "postback", label: button.label, data: button.data, displayText: button.display } }],
      },
    } : {}),
  };
}

const icText = (text: string, opt: Record<string, unknown> = {}) => ({ type: "text", text, size: "sm", color: SEC_IC_C.ink2, wrap: true, ...opt });

// 起卦中(0–5 爻)
export function icProgressCard(rec: IcRecord | null) {
  const lines = rec?.sec_ic_lines ?? [];
  const n = lines.length;
  const body = n
    ? [icText(`已得 ${n} 爻,再搖 ${6 - n} 次成卦。`), { type: "box", layout: "vertical", spacing: "sm", contents: icYaoRows(lines) }]
    : [icText("心裡默想今天最在意的一件事,按下「搖一爻」擲三枚古錢;搖滿 6 次成卦。一天只占一卦。")];
  return {
    type: "flex", altText: n ? `今日一卦:已得 ${n} 爻` : "今日一卦:心裡默想一件事,按下搖一爻",
    contents: icBubble(n ? "繼續搖卦" : "靜心起卦", body, { label: `搖一爻(第 ${n + 1}/6 爻)`, data: SEC_IC_POSTBACK, display: "搖一爻" }),
  };
}

// 成卦:本卦、變爻、變卦
export function icResultCard(rec: IcRecord) {
  const lines = rec.sec_ic_lines;
  const main = icHex(icBits(lines));
  const changedBits = icChangedBits(lines);
  const changed = changedBits ? icHex(changedBits) : null;
  if (!main) return { type: "text", text: "卦象資料讀取失敗,請稍後再傳「卜卦」。" };
  const moving = lines.map((v, i) => (v === 6 || v === 9 ? i : -1)).filter((i) => i >= 0);
  const tag = (t: string) => ({ type: "text", text: t, size: "xs", color: SEC_IC_C.goldDeep, weight: "bold", margin: "lg" });
  const body: unknown[] = [
    { type: "box", layout: "vertical", spacing: "sm", contents: icYaoRows(lines) },
    tag("本卦"),
    icText(`第 ${main.no} 卦・${main.full}`, { weight: "bold", color: SEC_IC_C.ink, size: "md" }),
    icText(`${main.name}:${main.judg}`),
    icText(main.plain, { color: SEC_IC_C.gray }),
    tag(moving.length ? "變爻" : "爻象"),
    ...(moving.length === 6 && main.extra ? [icText(main.extra)]
      : moving.length ? moving.map((i) => icText(main.lines[i])) : [icText("六爻皆不變,以本卦卦辭為主。")]),
  ];
  if (changed) {
    body.push(tag("變卦・事情的走向"), icText(`第 ${changed.no} 卦・${changed.full}`, { weight: "bold", color: SEC_IC_C.ink }), icText(changed.plain, { color: SEC_IC_C.gray }));
  }
  body.push({ type: "text", text: "卦象只是提醒,怎麼走仍由你決定。", size: "xxs", color: SEC_IC_C.gray, margin: "lg", wrap: true });
  return { type: "flex", altText: `今日一卦:${main.full}${changed ? ` → ${changed.full}` : ""}`, contents: icBubble(main.full, body) };
}

// ---------- 給 webhook 用的入口 ----------
// 「卜卦」 and short asks like 「我想卜卦」「幫我占卜」「卜一卦」「今日一卦」; a sentence that only mentions
// it (「明天去廟裡卜卦」) stays a 行程.
const SEC_IC_ASK = /^(我)?(想要|想|要|幫我|來|可以|讓我)?(卜|占|算|求)(一)?卦(吧|嗎|一下|好嗎)?$|^(我)?(想要|想|要|幫我|來|可以|讓我)?占卜(吧|嗎|一下|好嗎)?$|^今日一卦$/;
export const ichingIsCommand = (text: string) => SEC_IC_ASK.test(String(text ?? "").trim().replace(/[\s!！~～。.?？]+$/g, ""));
export const ichingIsPostback = (data: string) => data === SEC_IC_POSTBACK;

// 「卜卦」:今天已成卦 → 回結果卡;還沒 → 回起卦 / 繼續卡
export async function ichingOnCommand(uid: string, store: IcStore, today = icTodayTaipei()) {
  const rec = await store.get(uid, today);
  return [rec && rec.sec_ic_lines.length >= 6 ? icResultCard(rec) : icProgressCard(rec)];
}

// 「搖一爻」:加一爻並存回;滿 6 爻回結果卡(之後再按只會再看到今天這一卦)
export async function ichingOnPostback(uid: string, store: IcStore, today = icTodayTaipei(), rand = Math.random) {
  const rec: IcRecord = (await store.get(uid, today)) ?? { sec_ic_lines: [], sec_ic_coins: [] };
  if (rec.sec_ic_lines.length >= 6) return [icResultCard(rec)];
  const yao = icCastYao(rand);
  rec.sec_ic_lines.push(yao.value);
  rec.sec_ic_coins.push(yao.coins);
  await store.set(uid, today, rec);
  const coins = { type: "text", text: `得一爻:${yao.coins.map((c) => (c === 3 ? "正" : "反")).join("、")} → ${SEC_IC_YAO_NAME[yao.value]}` };
  return [coins, rec.sec_ic_lines.length >= 6 ? icResultCard(rec) : icProgressCard(rec)];
}

// ---------- 秘書版的存檔(一天一卦,每人每天一列) ----------
export function secIcStore(db: any): IcStore {
  return {
    async get(uid, date) {
      const { data } = await db.from("pico_iching").select("record").eq("line_user_id", uid).eq("day", date).limit(1).maybeSingle();
      return (data?.record as IcRecord) ?? null;
    },
    async set(uid, date, rec) {
      const { error } = await db
        .from("pico_iching")
        .upsert([{ line_user_id: uid, day: date, record: rec, updated_at: new Date().toISOString() }], { onConflict: "line_user_id,day" });
      if (error) throw new Error("iching save failed");
    },
  };
}

/** The secretary's entry: the reply for 「卜卦」 or 搖一爻 (null = not this). Paid members only. */
export async function secIching(event: any, uid: string, db: any, now: number, memberCard: (title: string, body: string) => unknown) {
  const hit = event?.type === "postback" ? ichingIsPostback(String(event.postback?.data ?? "")) : event?.type === "message" && event.message?.type === "text" && ichingIsCommand(event.message.text);
  if (!hit) return null;
  if (!(await isPaidMember(db, uid, now))) return [memberCard("卜卦是會員功能", "加入 Aprico 會員,每天都能卜一卦。")];
  const day = new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const store = secIcStore(db);
  const out = await (event.type === "postback" ? ichingOnPostback(uid, store, day) : store.get(uid, day).then(icOpenCard)).catch(() => null);
  return out ?? [{ type: "text", text: "卦象暫時讀不到,等一下再試一次。" }];
}

/** 「卜卦」 in the chat: a card that opens the page (where the question is written). */
export function icOpenCard(rec: (IcRecord & { sec_ic_question?: string }) | null) {
  const n = rec?.sec_ic_lines?.length ?? 0;
  const done = n >= 6;
  const main = done ? icHex(icBits(rec!.sec_ic_lines)) : null;
  const moved = done ? icChangedBits(rec!.sec_ic_lines) : "";
  const name = main ? `${main.full}${moved ? ` → ${icHex(moved)?.full ?? ""}` : ""}` : "";
  const body = done
    ? [icText(`今天已經卜過:${name}`), ...(rec?.sec_ic_question ? [icText(`問:${rec.sec_ic_question}`, { color: SEC_IC_C.gray })] : []), icText("打開看完整的卦和皮可的白話解讀。")]
    : n
      ? [icText(`今天這一卦已得 ${n} 爻,打開接著搖。`)]
      : [icText("寫下今天最想問的一件事,靜下心搖六次古錢。一天只占一卦,皮可會用白話幫你解讀。")];
  const bubble: any = icBubble(done ? "今日一卦" : n ? "繼續搖卦" : "靜心起卦", body);
  bubble.footer = {
    type: "box", layout: "vertical",
    contents: [{ type: "button", style: "primary", color: SEC_IC_C.ink, height: "sm", action: { type: "uri", label: done ? "看解讀" : "打開卜卦", uri: SEC_IC_PAGE } }],
  };
  return [{ type: "flex", altText: done ? `今日一卦:${name}` : "今日一卦:寫下想問的事,靜心起卦", contents: bubble }];
}

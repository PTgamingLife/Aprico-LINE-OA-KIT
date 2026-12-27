// lm-challenge: 7-day challenges (create, add, invite, respond, checkin, confirm, tick, view).
// POST auth: Bearer = service role key, or a one-time x-lm-tick from public.lm_new_tick().
// GET ?a=accept|decline|confirm&t=<one-time link token>: the buttons in LINE pushes open these.
// LINE pushes go through the 皮可秘書 OA (LINE_OA_KIT_MESSAGING_ACCESS_TOKEN).
// 2026-12-19: copied into the repo from production v1, plus action "add" (「加入挑戰」).
// 2026-12-20: 「接受」「確認」成功後 302 到網站上的挑戰圖表頁 challenge.html#lmb_v=<看板 token>；
//   GET ?a=board&v=<看板 token> 回圖表 JSON（只給網站讀，CORS 限 LMB_ORIGIN）。看板 token 拿不到時照舊回一行字。
// 2026-12-20: 通知和邀請不再馬上推播，排進推播佇列 public.ob_queue（ob_），在每人自己的早上或晚上時間
//   和早安／明天行程一起送（每人每天最多兩次）；確認期限 36 小時。只有 selftest_push 仍馬上推給 OA 擁有者。
// 2026-12-22: 群組挑戰 actions "group_create"（群組發起，24 小時招募）和 "group_join"（群組 +1，限付費會員）。
// 2026-12-27: 新規則（lm_rules = 2）打卡多回 rules、done、total；一輪結束的通知帶「續下一輪」按鈕（kind "renew"）。
// Not in deploy-functions.yml: deploy by hand (verify_jwt false).
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LINE_TOKEN = Deno.env.get("LINE_OA_KIT_MESSAGING_ACCESS_TOKEN") ?? "";
const OWNER_ID = Deno.env.get("LINE_OA_KIT_OWNER_LINE_USER_ID") ?? "";
const SELF = `${SUPABASE_URL}/functions/v1/lm-challenge`;
/** 挑戰圖表頁（GitHub Pages）。Supabase 預設網域只能回純文字，所以圖表放網站上。 */
export const LMB_ORIGIN = "https://ptgaminglife.github.io";
export const LMB_PAGE = `${LMB_ORIGIN}/Aprico-LINE-OA-KIT/challenge.html`;

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
const lmbJson = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": LMB_ORIGIN,
      "Cache-Control": "no-store",
      "Vary": "Origin",
    },
  });
/** 看板 token 放在 # 後面，不會送到網站伺服器，也不會跟著 Referer 出去。 */
const lmbRedirect = (lmbView: string, lmbOk: string, lmbDay?: number | null) => {
  const lmbHash = new URLSearchParams({ lmb_v: lmbView, lmb_ok: lmbOk });
  if (lmbDay) lmbHash.set("lmb_day", String(lmbDay));
  return new Response(null, { status: 302, headers: { Location: `${LMB_PAGE}#${lmbHash}`, "Cache-Control": "no-store" } });
};
/** 剛按過的邀請／確認連結 → 同一人的看板 token；舊資料庫沒有 lm_ch_board_link 時回 null。 */
async function lmbViewFor(t: string): Promise<string | null> {
  const { data, error } = await db.rpc("lm_ch_board_link", { p_token: t });
  if (error) {
    console.error("lm_ch_board_link", error.message);
    return null;
  }
  return typeof data === "string" && /^[0-9a-f]{48}$/.test(data) ? data : null;
}

const isUid = (s: unknown) => typeof s === "string" && /^U[0-9a-f]{32}$/.test(s);
const isUuid = (s: unknown) => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);
const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);

async function authorized(req: Request): Promise<boolean> {
  const auth = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (auth && auth === SERVICE_KEY) return true;
  const tick = req.headers.get("x-lm-tick");
  if (tick && /^[0-9a-f]{64}$/.test(tick)) {
    const { data } = await db.rpc("lm_use_tick", { p_key: tick });
    return data === true;
  }
  return false;
}

async function push(to: string, messages: unknown[]): Promise<boolean> {
  if (!isUid(to) || !LINE_TOKEN) return false;
  try {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { Authorization: "Bearer " + LINE_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({ to, messages }),
    });
    if (!res.ok) console.error("push failed", res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.error("push error", String(e));
    return false;
  }
}

/** 排進推播佇列（ob_queue）：sec-tick 會在這個人的早上或晚上時間送出。 */
async function obQueue(to: string, kind: string, messages: unknown[]): Promise<boolean> {
  if (!isUid(to) || !messages.length) return false;
  const { error } = await db.from("ob_queue").insert([{ to_user: to, kind, messages }]);
  if (error) console.error("ob_queue insert failed", error.message);
  return !error;
}

const link = (a: string, t: string) => `${SELF}?a=${a}&t=${t}`;

function buttons(body: string, actions: { label: string; uri: string }[]) {
  return {
    type: "template",
    altText: clip(body, 400),
    template: {
      type: "buttons",
      text: clip(body, 160),
      actions: actions.map((x) => ({ type: "uri", label: x.label, uri: x.uri })),
    },
  };
}

type Note = { to: string; text: string; kind?: string; token?: string; challenge_id?: string };

/** 一輪結束：在 LINE 裡直接按續輪（lm-habit.ts 處理 lm_ch=hb:n:…）。 */
function renewButtons(body: string, ch: string) {
  const act = (label: string, how: string) => ({ type: "postback", label, data: `lm_ch=hb:n:${ch}:${how}`, displayText: label });
  return {
    type: "template",
    altText: clip(body, 400),
    template: { type: "buttons", text: clip(body, 160), actions: [act("續下一輪", "same"), act("減一點續輪", "less"), act("先暫停", "stop")] },
  };
}

async function sendNotes(notes: Note[] | null | undefined) {
  let sent = 0;
  for (const n of notes ?? []) {
    const msg = n.kind === "confirm" && n.token
      ? buttons(n.text, [{ label: "確認", uri: link("confirm", n.token) }])
      : n.kind === "renew" && isUuid(n.challenge_id)
      ? renewButtons(n.text, n.challenge_id!)
      : { type: "text", text: clip(n.text, 1000) };
    if (await obQueue(n.to, n.kind === "confirm" ? "lm_confirm" : "lm_note", [msg])) sent++;
  }
  return sent;
}

/** One invite push: 接受 / 婉拒 buttons. A challenge already under way says which day it is on. */
function inviteBody(inv: { from_name: string; role: string }, goal: string, startDate: string, dayNo?: number | null) {
  const role = inv.role === "supervisor" ? "當監督者" : "一起挑戰";
  if (dayNo) {
    const late = inv.role === "supervisor" ? "" : "前面的天數不算，";
    return `${inv.from_name} 邀請你${role}：「${goal}」，已經進行到第 ${dayNo} 天，${late}48 小時內回覆。`;
  }
  return `${inv.from_name} 邀請你${role}：「${goal}」，${startDate} 開始 7 天。48 小時內回覆。`;
}

async function sendInvites(invites: any[] | null | undefined, goal: string, startDate: string, dayNo?: number | null) {
  let sent = 0;
  for (const inv of invites ?? []) {
    const ok = await obQueue(inv.to, "lm_invite", [buttons(inviteBody(inv, goal, startDate, dayNo), [
      { label: "接受", uri: link("accept", inv.token) },
      { label: "婉拒", uri: link("decline", inv.token) },
    ])]);
    if (ok) sent++;
  }
  return sent;
}

const ERR: Record<string, string> = {
  link_invalid: "這個連結已經用過或過期了。",
  challenge_closed: "這個挑戰已經結束或取消了。",
  already_answered: "你已經回覆過這個邀請了。",
  already_confirmed: "這天已經確認過了。",
  confirm_expired: "已超過 36 小時，這天不能再確認。",
  not_active: "這個挑戰目前不在進行中。",
  not_confirmer: "你不是這個挑戰的確認者。",
};

async function handleGet(url: URL): Promise<Response> {
  const a = url.searchParams.get("a") ?? "";
  const t = url.searchParams.get("t") ?? "";
  if (a === "ping") return text("皮可秘書：按鈕可以用，測試成功。");
  if (a === "board") {
    const lmbV = url.searchParams.get("v") ?? "";
    if (!/^[0-9a-f]{48}$/.test(lmbV)) return lmbJson({ error: "link_invalid" }, 400);
    const { data, error } = await db.rpc("lm_ch_board", { p_view: lmbV });
    if (error) return lmbJson({ error: "busy" }, 500);
    return lmbJson(data, data?.error ? 404 : 200);
  }
  if (!/^[0-9a-f]{48}$/.test(t)) return text("連結不正確。", 400);
  if (a === "accept" || a === "decline") {
    const { data, error } = await db.rpc("lm_ch_respond", { p_token: t, p_accept: a === "accept" });
    if (error) return text("系統忙碌，請稍後再試。", 500);
    if (data?.error) return text(ERR[data.error] ?? "無法處理這個連結。", 400);
    await sendNotes(data.notify);
    if (a === "accept") {
      const lmbView = await lmbViewFor(t);
      if (lmbView) return lmbRedirect(lmbView, "accept");
    }
    return text(a === "accept"
      ? `已接受挑戰「${data.goal}」。回到 LINE 就可以了。`
      : `已婉拒挑戰「${data.goal}」。回到 LINE 就可以了。`);
  }
  if (a === "confirm") {
    const { data, error } = await db.rpc("lm_ch_confirm_token", { p_token: t });
    if (error) return text("系統忙碌，請稍後再試。", 500);
    if (data?.error) {
      // 別人已經確認過這天：一樣帶去看圖表。
      if (data.error === "already_confirmed") {
        const lmbView = await lmbViewFor(t);
        if (lmbView) return lmbRedirect(lmbView, "already");
      }
      return text(ERR[data.error] ?? "無法處理這個連結。", 400);
    }
    await sendNotes(data.notify);
    const lmbView = await lmbViewFor(t);
    if (lmbView) return lmbRedirect(lmbView, "confirm", data.day_no);
    return text(`已確認「${data.goal}」第 ${data.day_no} 天。回到 LINE 就可以了。`);
  }
  return text("連結不正確。", 400);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") return handleGet(url);
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!(await authorized(req))) return json({ error: "forbidden" }, 403);
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "bad_json" }, 400); }

  switch (b?.action) {
    case "create": {
      const { data, error } = await db.rpc("lm_ch_create", { p: b.challenge ?? {} });
      if (error) return json({ error: "db" }, 500);
      if (data?.error) return json(data, 400);
      const sent = await sendInvites(data.invites, data.goal, data.start_date);
      return json({ challenge_id: data.challenge_id, start_date: data.start_date, status: data.status, invite_expires_at: data.invite_expires_at, invites_sent: sent });
    }
    case "add": {
      // 「加入挑戰」: the owner invites more linked friends within 24 hours of sending the first invites.
      if (!isUuid(b.challenge_id) || !isUid(b.owner)) return json({ error: "bad_input" }, 400);
      const { data, error } = await db.rpc("lm_ch_add", { p_owner: b.owner, p_ch: b.challenge_id, p_invitees: b.invitees ?? [] });
      if (error) return json({ error: "db" }, 500);
      if (data?.error) return json(data, 400);
      const sent = await sendInvites(data.invites, data.goal, data.start_date, data.day_no);
      return json({ challenge_id: data.challenge_id, status: data.status, day_no: data.day_no, invites_sent: sent });
    }
    case "group_create": {
      // 群組發起：不用先選人，送出後皮可在群組貼招募卡（24 小時內 +1）。
      const { data, error } = await db.rpc("lm_ch_group_create", { p: b.challenge ?? {} });
      if (error) return json({ error: "db" }, 500);
      if (data?.error) return json(data, 400);
      return json({ challenge_id: data.challenge_id, start_date: data.start_date, invite_expires_at: data.invite_expires_at, created_at: data.created_at });
    }
    case "group_join": {
      // 群組 +1：付費會員直接以「一起挑戰」加入，通知發起人。
      if (!isUuid(b.challenge_id) || !isUid(b.member) || typeof b.group_id !== "string" || !/^[CR][0-9a-f]{32}$/.test(b.group_id))
        return json({ error: "bad_input" }, 400);
      const { data, error } = await db.rpc("lm_ch_group_join", {
        p_ch: b.challenge_id, p_group: b.group_id, p_member: b.member, p_name: clip(b.name, 40),
      });
      if (error) return json({ error: "db" }, 500);
      if (data?.error) return json(data, 400);
      await sendNotes(data.notify);
      return json({ challenge_id: data.challenge_id, goal: data.goal, status: data.status, day_no: data.day_no, count: data.count });
    }
    case "checkin": {
      if (!isUuid(b.challenge_id) || !isUid(b.member_id)) return json({ error: "bad_input" }, 400);
      const { data, error } = await db.rpc("lm_ch_checkin", {
        p_ch: b.challenge_id, p_member: b.member_id, p_value: Number(b.value), p_day: b.day_no ?? null,
      });
      if (error) return json({ error: "db" }, 500);
      if (data?.error) return json(data, 400);
      const sent = await sendNotes(data.notify);
      return json({ checkin_id: data.checkin_id, day_no: data.day_no, score: data.score, rules: data.rules, done: data.done, total: data.total, confirmers_notified: sent });
    }
    case "confirm": {
      if (!isUuid(b.checkin_id) || !isUid(b.by)) return json({ error: "bad_input" }, 400);
      const { data, error } = await db.rpc("lm_ch_confirm", { p_checkin: b.checkin_id, p_by: b.by });
      if (error) return json({ error: "db" }, 500);
      if (data?.error) return json(data, 400);
      await sendNotes(data.notify);
      return json({ ok: true, day_no: data.day_no });
    }
    case "tick": {
      const { data, error } = await db.rpc("lm_ch_tick", {});
      if (error) return json({ error: "db" }, 500);
      const sent = await sendNotes(data);
      return json({ notices: (data ?? []).length, sent });
    }
    case "view": {
      if (!isUuid(b.challenge_id)) return json({ error: "bad_input" }, 400);
      const { data, error } = await db.rpc("lm_ch_view", { p_ch: b.challenge_id, p_viewer: isUid(b.viewer) ? b.viewer : null });
      if (error) return json({ error: "db" }, 500);
      return json(data, data?.error ? 404 : 200);
    }
    case "selftest_push": {
      // One test push, only to the OA owner, with a button that opens ?a=ping.
      if (!isUid(OWNER_ID)) return json({ error: "no_owner" }, 500);
      const ok = await push(OWNER_ID, [buttons(
        "皮可秘書挑戰功能測試：按下面的按鈕，看到「測試成功」就代表挑戰邀請的按鈕可以用。",
        [{ label: "測試按鈕", uri: `${SELF}?a=ping` }],
      )]);
      return json({ sent: ok });
    }
    default:
      return json({ error: "unknown_action" }, 400);
  }
});

import { apricoServiceClient, picoDbFor } from '../_shared/pico-db.ts';
import { validLineSignature, trialLine } from '../_shared/trial-line.ts';
import { exitTrial } from '../_shared/trial-handler.ts';
import { routeAssistantEvent } from '../_shared/assistant-trial.ts';
import { broadcastGateway } from '../_shared/broadcast-gateway.ts';
import { connectGateway } from '../_shared/oaw-connect.ts';
import { lockGateway } from '../_shared/oaw-security.ts';
import { menuGateway } from '../_shared/menu-switch.ts';
import { MEMBER_URL, secretaryGateway } from '../_shared/aprico-secretary.ts';
import { embedLogger, openaiBrain } from '../_shared/pico-brain.ts';
import { picoAppGateway } from '../_shared/pico-mcp-line.ts';
import { groupGateway } from '../_shared/aprico-sec-group.ts';
import { pictureOf } from '../_shared/aprico-sec-image.ts';
import { courseGateway } from '../_shared/aprico-course.ts';
import { operatorGateway } from '../_shared/aprico-operator.ts';
import { chatDesignGateway } from '../_shared/chat-design.ts';
import { introFollowGateway, processIntroJob } from '../_shared/intro-delivery.ts';
import { pclEnabled, pclHeard, pclInbound, pclOutbound, pclWriter } from '../_shared/pico-chatlog.ts';
// Aprico LINE webhook (Supabase Edge Function, Deno).
//
// The former 「小A」 group Q&A assistant was removed on 2026-12-08: this function no longer
// calls an AI model for the assistant channel. That channel still gets its signature checked,
// the 「群組id」 helper and the 1:1 help text; everything else is ignored.
//
// Secrets: ASSIST_LINE_CHANNEL_SECRET / ASSIST_LINE_CHANNEL_ACCESS_TOKEN (assistant channel),
// LINE_OA_KIT_MESSAGING_* (Aprico OA). Deploy with --no-verify-jwt: LINE sends no Supabase JWT.

const LINE_CHANNEL_SECRET = Deno.env.get('ASSIST_LINE_CHANNEL_SECRET') ?? '';
const LINE_CHANNEL_ACCESS_TOKEN = Deno.env.get('ASSIST_LINE_CHANNEL_ACCESS_TOKEN') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const DIRECT_HELP =
  '這裡是 Aprico 建置中心，收到你的訊息了 🙌\n\n' +
  '・要調整你自己的官方帳號（例如停止推播、改通知、改選單），請到「你的官方帳號」直接跟 AI 秘書說，它會先給你確認卡。\n' +
  '・建置、續訂、版本更新：點下方選單「開始建置」。\n' +
  '・其他問題：點選單「聯絡專員」，負責人員會回覆你。';

const textEncoder = new TextEncoder();
// ---- LINE 簽章驗證 (HMAC-SHA256, base64) ----
async function verifySignature(rawBody: string, signature: string): Promise<boolean> {
  if (!LINE_CHANNEL_SECRET || !signature) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(LINE_CHANNEL_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, textEncoder.encode(rawBody));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  // 長度不同直接 false,避免 timing-unsafe 比對拋錯
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++)
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
// ---- 回覆 LINE ----
async function replyMessage(replyToken: string, text: string): Promise<void> {
  await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`,
    },
    body: JSON.stringify({
      replyToken,
      // LINE 單則訊息上限 5000 字
      messages: [{ type: 'text', text: text.slice(0, 5000) }],
    }),
  });
}

// ---- 處理單一訊息事件 ----
async function handleEvent(event: any): Promise<void> {
  if (event.type !== 'message' || event.message?.type !== 'text') return;

  const replyToken: string = event.replyToken;
  const groupId: string | undefined = event.source?.groupId ?? event.source?.roomId;
  const raw: string = (event.message.text ?? '').trim();

  // 群組 ID 查詢(任何來源都可用)
  if (raw === '群組id' || raw.toLowerCase() === 'groupid') {
    await replyMessage(replyToken, `groupId:\n${groupId ?? '(此訊息不是來自群組)'}`);
    return;
  }

  // 1:1 messages that are not a command used to get no answer at all. Say where things are
  // done instead: settings of a customer's own OA are changed in that OA, not here.
  if (!groupId && event.source?.type === 'user') {
    await replyMessage(replyToken, DIRECT_HELP);
    return;
  }

}

// Supabase 執行環境注入的背景工作 API
declare const EdgeRuntime: { waitUntil?: (p: Promise<unknown>) => void } | undefined;

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    // 健康檢查 / 用瀏覽器直接打開時回 200,方便確認函式活著。
    // 注意:LINE Console 的 Verify 按鈕是送「帶簽章的 POST」,會走下面的驗簽,
    // 所以 ASSIST_LINE_CHANNEL_SECRET 沒設對之前,Verify 一定會失敗(401)。
    return Response.json({
      ok: true,
      trialChatReady: Boolean(
        Deno.env.get('LINE_OA_KIT_MESSAGING_CHANNEL_SECRET') &&
        Deno.env.get('LINE_OA_KIT_MESSAGING_ACCESS_TOKEN'),
      ),
    });
  }

  const rawBody = await req.text();
  const signature = req.headers.get('x-line-signature') ?? '';

  const assistantAuthenticated = await verifySignature(rawBody, signature);
  const trialAuthenticated = await validLineSignature(
    new TextEncoder().encode(rawBody),
    signature,
    Deno.env.get('LINE_OA_KIT_MESSAGING_CHANNEL_SECRET') || '',
  );
  if (!assistantAuthenticated && !trialAuthenticated) {
    return new Response('invalid signature', { status: 401 });
  }

  let payload: { events?: any[] };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response('bad request', { status: 400 });
  }

  // Claude 要跑好幾秒,但 LINE 期望 webhook 一秒内回應(逾時會重送 → 重複回覆)。
  // 所以先把處理丟到背景、立刻回 200;replyToken 有效期約一分鐘,來得及。
  if (!Array.isArray(payload.events) || payload.events.length > 100)
    return new Response('bad events', { status: 400 });
  const trialDb = trialAuthenticated
    ? apricoServiceClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;
  // A verified LINE user's own handle (pico_app JWT): friend sharing and group actions act only as them.
  const picoFor = (userId: string) => picoDbFor(trialDb, userId);
  const trialToken = Deno.env.get('LINE_OA_KIT_MESSAGING_ACCESS_TOKEN') || '';
  // 對話紀錄（pico-chatlog.ts）：後台開關開著才記 1 對 1 私訊，3 天後自動刪；記不了也不擋回覆。
  const pcl = pclWriter(trialDb, trialDb ? pclEnabled(trialDb) : false);
  const pclPush = (to: string, messages: any[]) =>
    trialLine(trialToken)('/v2/bot/message/push', 'POST', { to, messages }).finally(() => pcl(pclOutbound(to, messages)));
  // Persist follow/unfollow before acknowledging LINE. Sending remains background
  // work. If persistence fails, return 503 so a redelivery can safely enroll again.
  const introHandled = new Set<any>(),
    introFirstJobs: string[] = [];
  try {
    await Promise.all(
      payload.events.map(async (e) => {
        // New Aprico OA: a new friend is greeted by the secretary instead of the intro cards.
        if (Deno.env.get('APRICO_SECRETARY_ENABLED') === 'true' && e?.type === 'follow') return;
        if (
          await introFollowGateway(e, {
            authenticated: trialAuthenticated,
            db: trialDb,
            token: trialToken,
            process: async (id) => {
              introFirstJobs.push(id);
            },
          })
        )
          introHandled.add(e);
      }),
    );
  } catch {
    return new Response('event persistence unavailable', { status: 503 });
  }
  const pending = (payload.events ?? []).filter((e) => !introHandled.has(e));
  const work = Promise.all(
    [
      ...introFirstJobs.map((id) => processIntroJob(trialDb, trialToken, id)),
      ...pending.map(async (e) => {
          const reply = (token: string, messages: any[]) =>
            trialLine(trialToken)('/v2/bot/message/reply', 'POST', {
              replyToken: token,
              messages,
            }).finally(() => e?.source?.type === 'user' && pcl(pclOutbound(e.source.userId, messages)));
          // 外部 AI app（pico-mcp）卡片按鈕：提議的「記住／不要」、開放寫入的「全部復原」。
          if (Deno.env.get('APRICO_SECRETARY_ENABLED') === 'true' && (await picoAppGateway(e, { authenticated: trialAuthenticated, db: trialDb, reply }))) return;
          // 群組 (Aprico secretary): the OA in a LINE group only answers, never pushes.
          if (
            Deno.env.get('APRICO_SECRETARY_ENABLED') === 'true' &&
            (await groupGateway(e, {
              authenticated: trialAuthenticated,
              db: trialDb,
              picoFor,
              aiKey: Deno.env.get('ANTHROPIC_API_KEY') || '',
              reply,
              pageUrl: `${MEMBER_URL}?tab=member&view=groups`,
              groupName: async (id) => (id.startsWith('C') ? ((await trialLine(trialToken)(`/v2/bot/group/${id}/summary`))?.groupName ?? '') : ''),
              memberName: async (id, user) =>
                (await trialLine(trialToken)(`/v2/bot/${id.startsWith('C') ? 'group' : 'room'}/${id}/member/${user}`, 'GET', undefined, false, true))?.displayName ?? '',
            }))
          )
            return;
          // 建置中心關閉：自建 OA 的鎖定／連結指令不再處理（secret APRICO_BUILD_CENTER_OPEN=true 才開）。
          if (Deno.env.get('APRICO_BUILD_CENTER_OPEN') === 'true' && await lockGateway(e, { authenticated: trialAuthenticated, db: trialDb, reply }))
            return;
          // 秘書版 has one fixed menu: the old 展示中心／建置中心 switch is not offered.
          if (Deno.env.get('APRICO_SECRETARY_ENABLED') !== 'true' && await menuGateway(e, { authenticated: trialAuthenticated, token: trialToken, reply }))
            return;
          if (Deno.env.get('APRICO_BUILD_CENTER_OPEN') === 'true' && await connectGateway(e, { authenticated: trialAuthenticated, db: trialDb, reply }))
            return;
          // Operator only: 「通知更新」 (a new version is out) and 「加值碼」 (a 15-minute code).
          if (
            await operatorGateway(e, {
              authenticated: trialAuthenticated,
              db: trialDb,
              operator: Deno.env.get('LINE_OA_KIT_OWNER_LINE_USER_ID') || '',
              reply,
              push: (to, messages) => trialLine(trialToken)('/v2/bot/message/push', 'POST', { to, messages }),
            })
          )
            return;
          // Course day: 「課程開始」 gets the mascot and a spoken welcome, for every friend.
          if (
            await courseGateway(e, {
              authenticated: trialAuthenticated,
              db: trialDb,
              ttsKey: Deno.env.get('LINE_OA_KIT_TTS_OPENAI_API_KEY') || Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '',
              storageUrl: Deno.env.get('SUPABASE_URL') || '',
              reply,
            })
          )
            return;
          // New Aprico OA: every 1:1 text or picture goes to the secretary (tour, 10 free, then members).
          // Off until APRICO_SECRETARY_ENABLED is set, so the older flows below keep working.
          if (
            Deno.env.get('APRICO_SECRETARY_ENABLED') === 'true' &&
            (await secretaryGateway(e, {
              authenticated: trialAuthenticated,
              db: trialDb,
              picoFor,
              aiKey: Deno.env.get('ANTHROPIC_API_KEY') || '',
              operator: Deno.env.get('LINE_OA_KIT_OWNER_LINE_USER_ID') || '',
              reply,
              // 皮可大腦：每則有 AI 回覆的訊息先查大腦、順便抽實體（PICO_BRAIN=off 可關）。
              brain: Deno.env.get('PICO_BRAIN') === 'off' ? undefined : openaiBrain(Deno.env.get('PICO_OPENAI_API_KEY') || Deno.env.get('OPENAI_API_KEY') || Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '', fetch, embedLogger(trialDb)),
              // 自由回答：沒「？」的私訊先用便宜模型分類（PICO_ROUTER=off 可關，關了就照舊存起來等整理）。
              route: Deno.env.get('PICO_ROUTER') !== 'off',
              // 畫圖（付費會員，PICO_DRAW=off 可關）。
              drawKey: Deno.env.get('PICO_DRAW') === 'off' ? '' : Deno.env.get('PICO_OPENAI_API_KEY') || Deno.env.get('OPENAI_API_KEY') || Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '',
              push: pclPush,
              heard: (userId: string, text: string) => pcl(pclHeard(userId, text)),
              // 讀圖: the picture a friend sent, fetched from LINE (not stored).
              content: async (id) => {
                const r = await fetch(`https://api-data.line.me/v2/bot/message/${id}/content`, {
                  headers: { Authorization: `Bearer ${trialToken}` },
                  signal: AbortSignal.timeout(20000),
                });
                return r.ok ? pictureOf(new Uint8Array(await r.arrayBuffer()), r.headers.get('content-type') ?? '') : null;
              },
              // 語音轉短影音: the voice message (up to 10 minutes), kept in the private sv bucket.
              whisperKey: Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '',
              audio: async (id) => {
                const r = await fetch(`https://api-data.line.me/v2/bot/message/${id}/content`, {
                  headers: { Authorization: `Bearer ${trialToken}` },
                  signal: AbortSignal.timeout(60000),
                });
                const bytes = r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
                return bytes && bytes.length < 50_000_000 ? { bytes, type: r.headers.get('content-type') ?? 'audio/m4a' } : null;
              },
            }))
          )
            return;
          if (
            await broadcastGateway(e, {
              authenticated: trialAuthenticated,
              owner: Deno.env.get('LINE_OA_KIT_OWNER_LINE_USER_ID') || '',
              db: trialDb,
              reply: (token, messages) =>
                trialLine(trialToken)('/v2/bot/message/reply', 'POST', {
                  replyToken: token,
                  messages,
                }),
            })
          )
            return;
          if (
            Deno.env.get('APRICO_BUILD_CENTER_OPEN') === 'true' &&
            await chatDesignGateway(e, {
              authenticated: trialAuthenticated,
              db: trialDb,
              aiKey:
                Deno.env.get('LINE_OA_KIT_POINTS_OFFER_ENABLED') === 'true'
                  ? Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY')
                  : undefined,
              reply: (token, messages) =>
                trialLine(trialToken)('/v2/bot/message/reply', 'POST', {
                  replyToken: token,
                  messages,
                }),
            })
          )
            return;
          return routeAssistantEvent(e, {
            trialAuthenticated,
            assistantAuthenticated,
            db: trialDb,
            reply: (token, messages) =>
              trialLine(trialToken)('/v2/bot/message/reply', 'POST', {
                replyToken: token,
                messages,
              }),
            exit: (subject) => exitTrial(trialDb, subject, trialToken),
            assistant: handleEvent,
          });
        }),
      // 收到的訊息記進對話紀錄（放最後，前面的索引才對得上 pending）。
      ...(trialDb ? payload.events.map((e) => pcl(pclInbound(e))) : []),
    ].map((p, i) =>
      // 記下原因（錯誤訊息＋事件類型，不含使用者內容），下次發生才查得到。
      p.catch((err) => {
        const e = pending[i - introFirstJobs.length];
        console.error('LINE event routing failed', `${e?.type ?? 'intro'}/${e?.message?.type ?? e?.source?.type ?? ''}`, String(err?.stack ?? err?.message ?? err).slice(0, 400));
      }),
    ),
  );
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(work);
  else await work; // 本機 serve 沒有 EdgeRuntime 時的退路

  return new Response('ok', { status: 200 });
});

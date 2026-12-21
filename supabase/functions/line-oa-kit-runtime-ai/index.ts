import { apricoServiceClient } from '../_shared/pico-db.ts';
import { APRICO_CLOSED_MESSAGE, apricoBuildCenterOpen } from '../_shared/aprico-closed.ts';
import { runtimeAI } from '../_shared/runtime-ai.ts';
import { oawApi } from '../_shared/oaw-api.ts';
import { reportDigest } from '../_shared/aprico-member.ts';
import { embedLogger, openaiBrain } from '../_shared/pico-brain.ts';
import { picoBrainTick } from '../_shared/aprico-sec-brain.ts';
import { secTick } from '../_shared/aprico-sec-tick.ts';
import { drawTick } from '../_shared/aprico-sec-draw.ts';
import { oawConnect } from '../_shared/oaw-connect.ts';
import { healthScan } from '../_shared/oaw-health.ts';
import { visionScan } from '../_shared/oaw-vision.ts';
import { billingReminders } from '../_shared/oaw-billing.ts';
import { obQueue } from '../_shared/aprico-ob.ts';

// OAW template apps call /status, /design, /digest, /connect and /health-scan under this function.
const OAW_ROUTES = new Set(['status', 'design', 'digest', 'settings', 'link', 'compose', 'orb', 'tally', 'unlock', 'voice', 'fit', 'study', 'morning', 'night', 'speak', 'review', 'impact', 'image', 'suggest']);

Deno.serve((req) => {
  // Both routes bill the subscription quota and run on Claude.
  const key = Deno.env.get('ANTHROPIC_API_KEY') || '';
  const db = apricoServiceClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const route = new URL(req.url).pathname.split('/').pop() ?? '';
  // 建置中心關閉：客戶自建 OA 的 AI 通道（範本路徑、connect、health-scan、vision、runtime）全部停用，
  // 只留 Aprico 自己的三個排程（續費提醒、問題回報摘要、整理時間）。
  const systemRoute = route === 'billing-reminders' || route === 'report-digest' || route === 'sec-tick' || route === 'pico-brain' || route === 'pico-draw';
  if (!apricoBuildCenterOpen() && !systemRoute)
    return Response.json({ error: 'aprico_runtime_closed', message: APRICO_CLOSED_MESSAGE }, { status: 410 });
  if (route === 'health-scan') return healthScan(req, db, key);
  if (route === 'vision') return visionScan(req, db, key); // 讀圖: one picture → events, expenses, todos
  if (route === 'billing-reminders')
    // 續費提醒排進推播佇列：跟早上或晚上那一則一起送。
    return billingReminders(req, db, obQueue(db, 'billing'));
  if (route === 'report-digest')
    return reportDigest(req, db, key, Deno.env.get('LINE_OA_KIT_OWNER_LINE_USER_ID') || '', (to, messages) =>
      fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${Deno.env.get('LINE_OA_KIT_MESSAGING_ACCESS_TOKEN') || ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to, messages }),
      }),
    );
  // 皮可大腦補抽：自己的排程（每 10 分鐘一批），和 sec-tick 分開，各有自己的 CPU 額度。
  if (route === 'pico-brain')
    // 開放寫入結束摘要（全部復原）排進推播佇列：跟早上或晚上那一則一起送。
    return picoBrainTick(req, db, key, openaiBrain(Deno.env.get('PICO_OPENAI_API_KEY') || Deno.env.get('OPENAI_API_KEY') || Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '', fetch, embedLogger(db)), obQueue(db, 'pico_write'));
  // 每日畫圖：自己的排程（:02、:32），和 sec-tick 分開，畫圖要等比較久（PICO_DRAW=off 可關）。
  if (route === 'pico-draw')
    return drawTick(req, db, Deno.env.get('PICO_DRAW') === 'off' ? '' : Deno.env.get('PICO_OPENAI_API_KEY') || Deno.env.get('OPENAI_API_KEY') || Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '', (to, messages) =>
      fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${Deno.env.get('LINE_OA_KIT_MESSAGING_ACCESS_TOKEN') || ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to, messages }),
      }),
    );
  if (route === 'sec-tick')
    // The Aprico OA secretary's half-hour clock: 整理 for everyone, reminders for members.
    return secTick(req, db, key, (to, messages) =>
      fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${Deno.env.get('LINE_OA_KIT_MESSAGING_ACCESS_TOKEN') || ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to, messages }),
      }),
      Date.now(),
      fetch,
      Deno.env.get('PICO_BRAIN') === 'off' ? undefined : openaiBrain(Deno.env.get('PICO_OPENAI_API_KEY') || Deno.env.get('OPENAI_API_KEY') || Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '', fetch, embedLogger(db)),
    );
  if (route === 'connect') {
    // Notices go to the owner in the Aprico OA, where the revoke button is handled.
    const token = Deno.env.get('LINE_OA_KIT_MESSAGING_ACCESS_TOKEN') || '';
    return oawConnect(req, db, (to, messages) =>
      fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, messages }),
      }),
    );
  }
  // 每日關心的早晨語音 runs on OpenAI speech; the platform's existing OpenAI key is the fallback.
  const ttsKey =
    Deno.env.get('LINE_OA_KIT_TTS_OPENAI_API_KEY') || Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '';
  return OAW_ROUTES.has(route) ? oawApi(req, db, key, fetch, ttsKey) : runtimeAI(req, db, key);
});

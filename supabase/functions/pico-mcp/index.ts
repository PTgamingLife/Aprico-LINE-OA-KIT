// pico-mcp：付費會員把皮可大腦接到外部 AI app（遠端 MCP + OAuth 2.1，LINE 登入）。第 2a 階段：唯讀。
//   /.well-known/oauth-protected-resource、/.well-known/oauth-authorization-server、
//   /.well-known/openid-configuration → 中繼資料；/register、/authorize、/token → OAuth；
//   /approve → LIFF 授權頁（connect.html）用；/ 或 /mcp → MCP。
import { CENTER_LIFF } from '../../../src/center-menu.ts';
import { apricoServiceClient, picoDbFor } from '../_shared/pico-db.ts';
import { authServerMetadata, resourceMetadata } from '../_shared/pico-mcp-model.ts';
import { approve, authorize, register, token } from '../_shared/pico-mcp-oauth.ts';
import { mcp } from '../_shared/pico-mcp-server.ts';
import { obQueue } from '../_shared/aprico-ob.ts';

const CHANNEL_ID = '2012197506'; // LIFF 2012197506-Vmb4O5iT 的 LINE Login channel
const PAGE_ORIGIN = 'https://ptgaminglife.github.io';
const cors = (origin: string) => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
  'Access-Control-Max-Age': '600',
});
const withHeaders = (res: Response, h: Record<string, string>) => {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
  return out;
};

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/pico-mcp/, '') || '/';
  // /approve 只給 Aprico 的 LIFF 頁面；其他 OAuth／MCP 端點給任何 app（公開 client、Bearer token）。
  const h = cors(path === '/approve' ? PAGE_ORIGIN : '*');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  const service = apricoServiceClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const base = Deno.env.get('PICO_MCP_BASE') || `${Deno.env.get('SUPABASE_URL')}/functions/v1/pico-mcp`;
  const owner = Deno.env.get('LINE_OA_KIT_OWNER_LINE_USER_ID') || '';
  const lineToken = Deno.env.get('LINE_OA_KIT_MESSAGING_ACCESS_TOKEN') || '';
  const oauth = {
    db: service,
    base,
    connectPage: CENTER_LIFF + '/connect.html',
    channelId: CHANNEL_ID,
    owner,
    push: (to: string, messages: any[]) =>
      fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: { Authorization: `Bearer ${lineToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, messages }),
        signal: AbortSignal.timeout(10000),
      }),
  };
  try {
    let res: Response;
    if (path.startsWith('/.well-known/oauth-protected-resource')) res = Response.json(resourceMetadata(base));
    else if (path.startsWith('/.well-known/oauth-authorization-server') || path.startsWith('/.well-known/openid-configuration'))
      res = Response.json(authServerMetadata(base));
    else if (path === '/register' && req.method === 'POST') res = await register(req, oauth);
    else if (path === '/authorize' && req.method === 'GET') res = await authorize(req, oauth);
    else if (path === '/approve' && req.method === 'POST') res = await approve(req, oauth);
    else if (path === '/token' && req.method === 'POST') res = await token(req, oauth);
    else if (path === '/' || path === '/mcp')
      res = await mcp(req, {
        db: service,
        base,
        owner,
        openaiKey: Deno.env.get('PICO_OPENAI_API_KEY') || Deno.env.get('OPENAI_API_KEY') || Deno.env.get('LINE_OA_KIT_BUILD_OPENAI_API_KEY') || '',
        userDb: (id) => picoDbFor(service, id),
        // 提議卡、開放寫入結束摘要：排進推播佇列，在使用者自己的早上或晚上時間送（每人每天最多兩次）。
        push: obQueue(service, 'pico_mcp'),
      });
    else res = new Response('Not Found', { status: 404 });
    return withHeaders(res, h);
  } catch {
    console.error('pico-mcp failed', path);
    return withHeaders(Response.json({ error: 'server_error' }, { status: 500 }), h);
  }
});

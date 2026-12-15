// pico-mcp 的 OAuth 2.1（授權碼 + PKCE、動態註冊、refresh token 輪替）。登入用現有 LIFF：
// /authorize 導到 LIFF 的 connect.html，使用者 LINE 登入、勾範圍、按允許 → /approve 發授權碼。
// 身分只從 LINE 驗證過的 ID token 取得；token 只存 SHA-256；只限付費會員（營運者可測試）。
import {
  ACCESS_TTL, CODE_TTL, cleanScopes, okRedirect, pkceOk, randomToken, REFRESH_TTL, SCOPE_LABELS, sha256hex, taipeiDay,
} from './pico-mcp-model.ts';
import { writeUntil } from './pico-mcp-write-model.ts';
import { sendSummary } from './pico-mcp-write.ts';

export type OAuthDeps = {
  db: any; // service_role（apricoDb）
  base: string; // https://<ref>.supabase.co/functions/v1/pico-mcp
  connectPage: string; // LIFF connect.html
  channelId: string; // LIFF 的 LINE Login channel
  owner: string; // 營運者 LINE ID（不用付費也能測）
  push: (to: string, messages: any[]) => Promise<unknown>;
  fetcher?: typeof fetch;
  now?: () => number;
};
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const oauthError = (error: string, description: string, status = 400) => json({ error, error_description: description }, status);

/** POST /register：動態註冊 client（RFC 7591，公開 client，不發 secret）。 */
export async function register(req: Request, d: OAuthDeps) {
  const b = await req.json().catch(() => null);
  const uris = Array.isArray(b?.redirect_uris) ? b.redirect_uris : [];
  if (!uris.length || uris.length > 5 || !uris.every(okRedirect)) return oauthError('invalid_redirect_uri', 'redirect_uris 必須是 https（或本機 http）');
  // 防灌爆：一小時最多 100 個新 client。
  const since = new Date((d.now?.() ?? Date.now()) - 3600000).toISOString();
  const { count } = await d.db.from('pico_oauth_clients').select('client_id', { count: 'exact', head: true }).gte('created_at', since);
  if ((count ?? 0) >= 100) return oauthError('temporarily_unavailable', '註冊太頻繁，請稍後再試', 429);
  const client_id = 'pc_' + randomToken('').slice(0, 32);
  const client_name = String(b?.client_name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60);
  const { error } = await d.db.from('pico_oauth_clients').insert([{ client_id, client_name, redirect_uris: uris }]);
  if (error) return oauthError('server_error', '註冊失敗', 500);
  return json(
    { client_id, client_name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_id_issued_at: Math.floor((d.now?.() ?? Date.now()) / 1000) },
    201,
  );
}

async function clientOf(db: any, id: unknown) {
  if (typeof id !== 'string' || !/^pc_[0-9a-f]{32}$/.test(id)) return null;
  const { data } = await db.from('pico_oauth_clients').select('client_id,client_name,redirect_uris').eq('client_id', id).limit(1).maybeSingle();
  return data ?? null;
}

/** 檢查授權請求；不合法的 client 或回傳網址不能導回去（只顯示錯誤）。 */
async function checkRequest(db: any, p: { client_id?: unknown; redirect_uri?: unknown; code_challenge?: unknown; code_challenge_method?: unknown }) {
  const client = await clientOf(db, p.client_id);
  if (!client) return { error: '找不到這個 app（client_id 不正確）' };
  if (typeof p.redirect_uri !== 'string' || !client.redirect_uris.includes(p.redirect_uri)) return { error: '回傳網址不符' };
  if (p.code_challenge_method !== 'S256' || typeof p.code_challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge)) return { error: '缺少 PKCE（S256）' };
  return { client };
}

/** GET /authorize：驗過參數就導到 LIFF 授權頁（參數原樣帶過去）。 */
export async function authorize(req: Request, d: OAuthDeps) {
  const q = new URL(req.url).searchParams;
  if (q.get('response_type') !== 'code') return new Response('只支援 response_type=code', { status: 400 });
  const c = await checkRequest(d.db, Object.fromEntries(q));
  if (c.error) return new Response(c.error, { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const keep = new URLSearchParams();
  for (const k of ['client_id', 'redirect_uri', 'state', 'code_challenge', 'scope']) if (q.get(k)) keep.set(k, q.get(k)!.slice(0, 500));
  return new Response(null, { status: 302, headers: { Location: `${d.connectPage}?${keep}` } });
}

/** LINE ID token → LINE user id（驗簽章、audience、到期）；失敗回 null。 */
export async function lineUser(idToken: unknown, d: OAuthDeps) {
  if (typeof idToken !== 'string' || !idToken || idToken.length > 10000) return null;
  const r = await (d.fetcher ?? fetch)('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: idToken, client_id: d.channelId }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!r?.ok) return null;
  const t = await r.json().catch(() => null);
  const ok = t?.aud === d.channelId && t?.iss === 'https://access.line.me' && /^U[0-9a-f]{32}$/.test(t?.sub ?? '') && Number(t?.exp) * 1000 > (d.now?.() ?? Date.now());
  return ok ? (t.sub as string) : null;
}

/** 付費會員（或營運者）才能連外部 app。 */
export async function paid(db: any, userId: string, d: Pick<OAuthDeps, 'owner' | 'now'>) {
  if (d.owner && userId === d.owner) return true;
  const { data } = await db.from('line_oa_kit_subscriptions').select('line_subject').eq('line_subject', userId).eq('status', 'active').gte('paid_until', taipeiDay(d.now?.() ?? Date.now())).limit(1);
  return !!data?.length;
}

/**
 * POST /approve（connect.html 呼叫）：action = info（顯示 app 名稱）／approve（發授權碼）／
 * list（我的連線）／revoke（斷開一個）。都要 LINE ID token。
 */
export async function approve(req: Request, d: OAuthDeps) {
  const b = await req.json().catch(() => null);
  const userId = await lineUser(b?.idToken, d);
  if (!userId) return json({ error: '請重新用 LINE 登入' }, 401);
  const isPaid = await paid(d.db, userId, d);
  if (b?.action === 'list') {
    const { data } = await d.db.from('pico_connections').select('id,app_name,scopes,created_at,last_used_at,write_until,write_count').eq('line_user_id', userId).is('revoked_at', null).order('created_at', { ascending: false }).limit(20);
    return json({ paid: isPaid, connections: data ?? [] });
  }
  if (b?.action === 'revoke') {
    if (!Number.isInteger(b?.id)) return json({ error: '找不到這個連線' }, 400);
    const at = new Date(d.now?.() ?? Date.now()).toISOString();
    await d.db.from('pico_connections').update({ revoked_at: at, token_hash: null, refresh_hash: null }).eq('id', b.id).eq('line_user_id', userId);
    return json({ ok: true });
  }
  if (b?.action === 'write_open' || b?.action === 'write_end') {
    const now = d.now?.() ?? Date.now();
    const { data: conn } = Number.isInteger(b?.id)
      ? await d.db.from('pico_connections').select('id,line_user_id,app_name,scopes,write_until,write_started_at,write_count').eq('id', b.id).eq('line_user_id', userId).is('revoked_at', null).limit(1).maybeSingle()
      : { data: null };
    if (!conn) return json({ error: '找不到這個連線' }, 400);
    const open = !!conn.write_started_at && !!conn.write_until && Date.parse(conn.write_until) > now;
    if (b.action === 'write_end') {
      if (open) {
        await d.db.from('pico_connections').update({ write_until: new Date(now).toISOString() }).eq('id', conn.id);
        await sendSummary(d.db, d.push, conn, now);
      }
      return json({ ok: true });
    }
    if (!isPaid) return json({ error: '開放寫入是付費會員功能' }, 403);
    const until = writeUntil(b?.until, now);
    if (!until) return json({ error: '請選 15 分鐘、1 小時或今天結束前' }, 400);
    // 開放中再按：只延長時間；否則開始新的一段（重新計 20 筆）。
    const patch = open ? { write_until: until } : { write_until: until, write_started_at: new Date(now).toISOString(), write_count: 0, write_summary_sent_at: null };
    await d.db.from('pico_connections').update(patch).eq('id', conn.id);
    return json({ ok: true, write_until: until });
  }
  const c = await checkRequest(d.db, { ...b, code_challenge_method: 'S256' });
  if (c.error) return json({ error: c.error }, 400);
  if (b?.action === 'info') return json({ paid: isPaid, app: c.client.client_name || '外部 AI app', host: new URL(b.redirect_uri).host, scopes: SCOPE_LABELS });
  if (b?.action !== 'approve') return json({ error: '不支援的操作' }, 400);
  if (!isPaid) return json({ error: '連接其他 AI 是付費會員功能' }, 403);
  const code = randomToken('pac_');
  const scopes = cleanScopes(b?.scopes);
  const now = d.now?.() ?? Date.now();
  const { error } = await d.db.from('pico_oauth_codes').insert([{ code_hash: await sha256hex(code), client_id: c.client.client_id, line_user_id: userId, redirect_uri: b.redirect_uri, code_challenge: b.code_challenge, scopes, expires_at: new Date(now + CODE_TTL * 1000).toISOString() }]);
  if (error) return json({ error: '暫時無法授權，請稍後再試' }, 500);
  const back = new URL(b.redirect_uri);
  back.searchParams.set('code', code);
  if (typeof b.state === 'string' && b.state) back.searchParams.set('state', b.state.slice(0, 500));
  back.searchParams.set('iss', d.base);
  return json({ redirect: back.toString() });
}

/** 發一組新的 access／refresh token 給這個連線。 */
async function issue(db: any, connection: Record<string, unknown>, now: number) {
  const access = randomToken('pat_'), refresh = randomToken('prt_');
  const patch = {
    token_hash: await sha256hex(access), token_expires_at: new Date(now + ACCESS_TTL * 1000).toISOString(),
    refresh_hash: await sha256hex(refresh), refresh_expires_at: new Date(now + REFRESH_TTL * 1000).toISOString(),
  };
  const { data, error } = connection.id
    ? await db.from('pico_connections').update(patch).eq('id', connection.id).select('id,scopes').maybeSingle()
    : await db.from('pico_connections').insert([{ ...connection, ...patch }]).select('id,scopes').maybeSingle();
  if (error || !data) return null;
  return { id: data.id as number, body: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope: (data.scopes ?? []).join(' ') } };
}

/** POST /token：authorization_code（含 PKCE）或 refresh_token（輪替）。 */
export async function token(req: Request, d: OAuthDeps) {
  const raw = await req.text();
  let p: Record<string, string>;
  try {
    p = (req.headers.get('content-type') ?? '').includes('json') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw));
  } catch {
    return oauthError('invalid_request', '格式不正確');
  }
  const now = d.now?.() ?? Date.now();
  if (p.grant_type === 'authorization_code') {
    if (typeof p.code !== 'string' || !p.code.startsWith('pac_')) return oauthError('invalid_grant', '授權碼不正確');
    // 只能用一次：先刪掉再檢查。
    const { data: rows } = await d.db.from('pico_oauth_codes').delete().eq('code_hash', await sha256hex(p.code)).select('*');
    const c = rows?.[0];
    if (!c || Date.parse(c.expires_at) < now) return oauthError('invalid_grant', '授權碼已過期或用過了');
    if (c.client_id !== p.client_id || c.redirect_uri !== p.redirect_uri) return oauthError('invalid_grant', 'client 或回傳網址不符');
    if (!(await pkceOk(p.code_verifier, c.code_challenge))) return oauthError('invalid_grant', 'PKCE 驗證失敗');
    if (!(await paid(d.db, c.line_user_id, d))) return oauthError('access_denied', '連接其他 AI 是付費會員功能', 403);
    const client = await clientOf(d.db, c.client_id);
    const app = client?.client_name || '外部 AI app';
    const t = await issue(d.db, { line_user_id: c.line_user_id, client_id: c.client_id, app_name: app, scopes: c.scopes }, now);
    if (!t) return oauthError('server_error', '暫時無法連線', 500);
    // 同一位會員重新授權同名的 app（例如在 Claude 重新連接）：舊的連線自動斷開，清單不會越積越多。
    await d.db
      .from('pico_connections')
      .update({ revoked_at: new Date(now).toISOString(), token_hash: null, refresh_hash: null })
      .eq('line_user_id', c.line_user_id)
      .eq('app_name', app)
      .is('revoked_at', null)
      .neq('id', t.id)
      .then(() => {}, () => {});
    await d.push(c.line_user_id, [{ type: 'text', text: `🔌 ${app} 已連上你的皮可。\n\n它可以讀：${(c.scopes as string[]).map((s) => SCOPE_LABELS[s as keyof typeof SCOPE_LABELS] ?? s).join('、')}（不能改、不能刪；保險箱永遠不開放）。\n要斷開或查看已連接的 AI：${d.connectPage}` }]).catch(() => {});
    return json(t.body);
  }
  if (p.grant_type === 'refresh_token') {
    if (typeof p.refresh_token !== 'string' || !p.refresh_token.startsWith('prt_')) return oauthError('invalid_grant', 'refresh token 不正確');
    const { data: conn } = await d.db.from('pico_connections').select('id,client_id,line_user_id,refresh_expires_at,revoked_at').eq('refresh_hash', await sha256hex(p.refresh_token)).limit(1).maybeSingle();
    if (!conn || conn.revoked_at || Date.parse(conn.refresh_expires_at) < now || (p.client_id && p.client_id !== conn.client_id)) return oauthError('invalid_grant', '連線已失效，請重新授權');
    if (!(await paid(d.db, conn.line_user_id, d))) return oauthError('access_denied', '付費會員已到期', 403);
    const t = await issue(d.db, { id: conn.id }, now);
    return t ? json(t.body) : oauthError('server_error', '暫時無法連線', 500);
  }
  return oauthError('unsupported_grant_type', '只支援 authorization_code 與 refresh_token');
}

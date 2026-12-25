import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agendaRange, authServerMetadata, cleanScopes, okRedirect, pkceOk, recallFilter, resourceMetadata } from '../supabase/functions/_shared/pico-mcp-model.ts';
import { approve, authorize, register, token } from '../supabase/functions/_shared/pico-mcp-oauth.ts';
import { mcp } from '../supabase/functions/_shared/pico-mcp-server.ts';

const U = 'U' + 'a'.repeat(32);
const B = 'U' + 'b'.repeat(32);
const BASE = 'https://ref.supabase.co/functions/v1/pico-mcp';
const NOW = Date.parse('2026-12-14T04:00:00Z');

test('中繼資料、回傳網址、範圍、日期區間', () => {
  assert.equal(resourceMetadata(BASE).authorization_servers[0], BASE);
  assert.equal(authServerMetadata(BASE).token_endpoint, BASE + '/token');
  assert.deepEqual(authServerMetadata(BASE).code_challenge_methods_supported, ['S256']);
  assert.ok(okRedirect('https://claude.ai/api/mcp/auth_callback'));
  assert.ok(okRedirect('http://localhost:6274/cb'));
  assert.ok(!okRedirect('http://evil.example/cb'));
  assert.ok(!okRedirect('javascript:alert(1)'));
  assert.deepEqual(cleanScopes('memory  health  vault'), ['memory', 'health']);
  assert.deepEqual(cleanScopes([]), ['agenda', 'memory']);
  assert.deepEqual(recallFilter(['memory']), { p_event_kinds: [], p_layers: ['L0', 'L1'], p_health: false, p_messages: false, p_reports: true });
  assert.deepEqual(agendaRange({}, NOW), { from: '2026-12-14', to: '2026-12-28' });
  assert.deepEqual(agendaRange({ from: '2026-01-01', to: '2027-12-31' }, NOW), { from: '2026-01-01', to: '2026-04-03' });
});

// A fake database: tables are arrays, filters are applied for real.
function fakeDb(tables: Record<string, any[]>) {
  let nextId = 1;
  const rpcCalls: any[] = [];
  const from = (table: string) => {
    tables[table] ??= [];
    const where: ((r: any) => boolean)[] = [];
    let mode = 'select', patch: any = null, head = false, lim = Infinity, inserted: any[] = [];
    const rows = () => tables[table].filter((r) => where.every((w) => w(r)));
    const run = () => {
      if (mode === 'insert') return inserted;
      const hit = rows().slice(0, lim);
      if (mode === 'update') hit.forEach((r) => Object.assign(r, patch));
      if (mode === 'delete') tables[table] = tables[table].filter((r) => !hit.includes(r));
      return hit;
    };
    const q: any = {
      select: (_c?: string, o?: any) => ((head = !!o?.head), q),
      insert: (v: any[]) => ((mode = 'insert'), (inserted = v.map((r) => ({ id: nextId++, created_at: new Date(NOW).toISOString(), ...r }))), tables[table].push(...inserted), q),
      update: (v: any) => ((mode = 'update'), (patch = v), q),
      delete: () => ((mode = 'delete'), q),
      eq: (k: string, v: any) => (where.push((r) => r[k] === v), q),
      in: (k: string, v: any[]) => (where.push((r) => v.includes(r[k])), q),
      is: (k: string, v: any) => (where.push((r) => (r[k] ?? null) === v), q),
      neq: (k: string, v: any) => (where.push((r) => r[k] !== v), q),
      gte: (k: string, v: any) => (where.push((r) => r[k] >= v), q),
      lte: (k: string, v: any) => (where.push((r) => r[k] <= v), q),
      order: () => q,
      limit: (n: number) => ((lim = n), q),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (ok: any, bad?: any) => Promise.resolve().then(() => { const hit = run(); return { data: head ? null : hit, count: hit.length, error: null }; }).then(ok, bad),
    };
    return q;
  };
  const rpc = async (name: string, args: any) => (rpcCalls.push([name, args]), { data: name === 'pico_recall' ? [{ ref: 'e1', body: '行程 2026-12-20 看牙醫' }] : name === 'pico_scope_entities' ? [{ kind: 'topic', name: '耳穴班' }] : null, error: null });
  return { db: { from, rpc }, tables, rpcCalls };
}

const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('pico-mcp：註冊 → 授權（LINE 登入）→ 換 token（PKCE）→ 工具（限授權範圍）→ refresh → 斷開', async () => {
  const { db, tables, rpcCalls } = fakeDb({ line_oa_kit_subscriptions: [{ line_subject: U, status: 'active', paid_until: '2027-01-31' }], pico_rules: [{ version: 1, body: '皮可大腦規則 v1\n規則全文' }] });
  const pushed: any[] = [];
  const lineFetch = (async (url: any, init: any) => {
    if (String(url).includes('oauth2/v2.1/verify')) {
      const tok = new URLSearchParams(init.body).get('id_token');
      return Response.json({ aud: '2012', iss: 'https://access.line.me', sub: tok === 'id-a' ? U : B, exp: NOW / 1000 + 600 });
    }
    return Response.json({ data: [{ index: 0, embedding: [0.5] }], usage: { total_tokens: 3 } });
  }) as any;
  const d = { db, base: BASE, connectPage: 'https://liff.line.me/x/connect.html', channelId: '2012', owner: '', push: async (to: string, m: any[]) => void pushed.push([to, m]), fetcher: lineFetch, now: () => NOW };

  const reg = await (await register(post('/register', { client_name: 'Claude<script>', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }), d)).json();
  assert.match(reg.client_id, /^pc_[0-9a-f]{32}$/);
  assert.equal(reg.client_name, 'Claudescript');
  assert.equal((await register(post('/register', { redirect_uris: ['http://evil.example/cb'] }), d)).status, 400);

  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  assert.ok(await pkceOk(verifier, challenge));
  const redirect_uri = 'https://claude.ai/api/mcp/auth_callback';
  const qs = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri, state: 's1', code_challenge: challenge, code_challenge_method: 'S256' });
  const go = await authorize(new Request(`${BASE}/authorize?${qs}`), d);
  assert.equal(go.status, 302);
  assert.match(go.headers.get('location')!, /^https:\/\/liff\.line\.me\/x\/connect\.html\?client_id=pc_/);
  const bad = new URLSearchParams(qs);
  bad.set('redirect_uri', 'https://evil.example/cb');
  assert.equal((await authorize(new Request(`${BASE}/authorize?${bad}`), d)).status, 400);

  // B is not a paying member: may look, may not approve.
  const req = { client_id: reg.client_id, redirect_uri, state: 's1', code_challenge: challenge };
  assert.equal((await (await approve(post('/approve', { action: 'info', idToken: 'id-b', ...req }), d)).json()).paid, false);
  assert.equal((await approve(post('/approve', { action: 'approve', idToken: 'id-b', ...req }), d)).status, 403);
  assert.equal((await approve(post('/approve', { action: 'approve', idToken: '', ...req }), d)).status, 401);
  const ok = await (await approve(post('/approve', { action: 'approve', idToken: 'id-a', scopes: ['memory', 'vault'], ...req }), d)).json();
  const back = new URL(ok.redirect);
  assert.equal(back.searchParams.get('state'), 's1');
  const code = back.searchParams.get('code')!;

  const form = (p: Record<string, string>) => new Request(BASE + '/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(p) });
  assert.equal((await token(form({ grant_type: 'authorization_code', code, client_id: reg.client_id, redirect_uri, code_verifier: 'x'.repeat(43) }), d)).status, 400);
  // The failed try used the code up (one use only): a new one is needed.
  const ok2 = await (await approve(post('/approve', { action: 'approve', idToken: 'id-a', scopes: ['memory'], ...req }), d)).json();
  const code2 = new URL(ok2.redirect).searchParams.get('code')!;
  const t = await (await token(form({ grant_type: 'authorization_code', code: code2, client_id: reg.client_id, redirect_uri, code_verifier: verifier }), d)).json();
  assert.match(t.access_token, /^pat_[0-9a-f]{64}$/);
  assert.equal(t.scope, 'memory');
  assert.equal(pushed[0][0], U);
  assert.ok(!JSON.stringify(tables.pico_connections).includes(t.access_token), 'tokens are stored only as hashes');

  const userDb = async () => db;
  const sd = { db, base: BASE, owner: '', openaiKey: 'k', userDb, fetcher: lineFetch, now: () => NOW };
  const call = async (body: unknown, auth = t.access_token) => mcp(post('/', body, { Authorization: `Bearer ${auth}` }), sd);
  assert.equal((await mcp(post('/', { jsonrpc: '2.0', id: 1, method: 'ping' }), sd)).status, 401);
  assert.match((await mcp(post('/', {}), sd)).headers.get('www-authenticate')!, /resource_metadata="https:\/\/ref\.supabase\.co\/functions\/v1\/pico-mcp\/\.well-known\/oauth-protected-resource"/);
  const init = await (await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })).json();
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.match(init.result.instructions, /規則全文/);
  assert.equal(init.result.instructions.match(/皮可大腦規則 v1/g).length, 1, 'title only once');
  assert.equal((await call({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const tools = await (await call({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
  assert.deepEqual(tools.result.tools.map((x: any) => x.name), ['pico_rules', 'pico_search', 'pico_agenda', 'pico_propose', 'pico_write']);
  const found = await (await call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pico_search', arguments: { query: '看牙醫' } } })).json();
  assert.match(found.result.content[0].text, /看牙醫/);
  const recall = rpcCalls.find((c) => c[0] === 'pico_recall')[1];
  assert.equal(recall.p_user, U);
  assert.deepEqual([recall.p_event_kinds, recall.p_layers, recall.p_health, recall.p_messages], [[], ['L0', 'L1'], false, false]);
  // 畫像只留開放範圍裡出現過的名稱。
  tables.pico_profile = [{ line_user_id: U, people: [{ name: '小明' }], topics: [{ name: '耳穴班' }, { name: '看牙醫' }], recent: [{ name: '心情不好' }], hours: {} }];
  const again = await (await call({ jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'pico_search', arguments: { query: '最近' } } })).json();
  assert.deepEqual(JSON.parse(again.result.content[0].text).profile, { people: [], topics: ['耳穴班'], hours: {}, recent: [] });
  assert.deepEqual(rpcCalls.filter((c) => c[0] === 'pico_scope_entities').at(-1)[1], { p_user: U, p_scopes: ['memory'] });
  // Only memory was granted: no agenda.
  const ag = await (await call({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'pico_agenda', arguments: {} } })).json();
  assert.equal(ag.result.isError, true);
  assert.deepEqual(tables.pico_access_log.map((l) => [l.action, l.line_user_id]), [['pico_search', U], ['pico_search', U], ['pico_agenda', U]]);

  // Refresh rotates both tokens; the old access token stops working.
  const t2 = await (await token(form({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: reg.client_id }), d)).json();
  assert.notEqual(t2.access_token, t.access_token);
  assert.equal((await call({ jsonrpc: '2.0', id: 5, method: 'ping' })).status, 401);
  assert.equal((await token(form({ grant_type: 'refresh_token', refresh_token: t.refresh_token }), d)).status, 400);
  // Revoked from the connect page: the token is dead.
  const list = await (await approve(post('/approve', { action: 'list', idToken: 'id-a' }), d)).json();
  assert.equal(list.connections.length, 1);
  await approve(post('/approve', { action: 'revoke', idToken: 'id-b', id: list.connections[0].id }), d); // B cannot revoke A's
  assert.equal((await call({ jsonrpc: '2.0', id: 6, method: 'ping' }, t2.access_token)).status, 200);
  await approve(post('/approve', { action: 'revoke', idToken: 'id-a', id: list.connections[0].id }), d);
  assert.equal((await call({ jsonrpc: '2.0', id: 7, method: 'ping' }, t2.access_token)).status, 401);

  // Connecting the same app twice (Claude registers a new client each time): the older one is disconnected.
  const connectOnce = async () => {
    const r = await (await register(post('/register', { client_name: 'Claude', redirect_uris: [redirect_uri] }), d)).json();
    const a = await (await approve(post('/approve', { action: 'approve', idToken: 'id-a', client_id: r.client_id, redirect_uri, code_challenge: challenge }), d)).json();
    const c = new URL(a.redirect).searchParams.get('code')!;
    return (await token(form({ grant_type: 'authorization_code', code: c, client_id: r.client_id, redirect_uri, code_verifier: verifier }), d)).json();
  };
  const first = await connectOnce();
  const second = await connectOnce();
  const now = await (await approve(post('/approve', { action: 'list', idToken: 'id-a' }), d)).json();
  assert.deepEqual(now.connections.map((c: any) => c.app_name), ['Claude']);
  assert.equal((await call({ jsonrpc: '2.0', id: 8, method: 'ping' }, first.access_token)).status, 401);
  assert.equal((await call({ jsonrpc: '2.0', id: 9, method: 'ping' }, second.access_token)).status, 200);
});

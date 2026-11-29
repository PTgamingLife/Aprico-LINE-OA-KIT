// Build a customer's OA from the oaw-template repo they created, through the Aprico GitHub App.
// The browser encrypts every secret with the repo's public key (libsodium sealed box), so
// the platform only relays ciphertext it cannot read. After a successful setup the App
// installation is removed, so Aprico keeps no access to the customer's GitHub.
import { appJwt, ghRequest, githubSettings } from './github-app.ts';
import { explainSetupError } from './oaw-build-explain.ts';
import { validOawConfig } from './oaw-api.ts';

export const OAW_ACTIONS = [
  'oaw_build_key',
  'oaw_build_save',
  'oaw_build_start',
  'oaw_build_status',
  'oaw_build_explain',
  'oaw_build_finish',
];
// Secret names the setup workflow reads; nothing else can be written.
export const OAW_SECRETS = [
  'SUPABASE_ACCESS_TOKEN',
  'OAW_LINE_MSG_ID',
  'OAW_LINE_MSG_SECRET',
  'OAW_LINE_LOGIN_ID',
  'OAW_LINE_LOGIN_SECRET',
];
export const PERMISSIONS: Record<string, string> = {
  contents: 'write',
  pages: 'write',
  secrets: 'write',
  actions: 'write',
  actions_variables: 'write',
};

type Respond = (data: unknown, status?: number) => Response;
type Project = { id: string };

/** Short app prefix from the project id: stable, lowercase, starts with a letter. */
export const projectPx = (projectId: string) => 'oa' + projectId.replace(/-/g, '').slice(0, 6);

const settingsUrl = (installation: any) =>
  installation?.target_type === 'Organization' && /^[-\w]+$/.test(installation.account?.login || '')
    ? `https://github.com/organizations/${installation.account.login}/settings/installations/${installation.id}`
    : `https://github.com/settings/installations/${installation?.id}`;

/** GitHub App JWT; tests pass their own. */
export async function defaultJwt() {
  const settings = githubSettings((k) => Deno.env.get(k));
  if (!settings) throw Error('github_app_not_configured');
  return appJwt(settings);
}

export async function repoToken(
  conn: any,
  fetcher: typeof fetch,
  makeJwt: () => Promise<string>,
  permissions: Record<string, string> = PERMISSIONS,
) {
  const jwt = await makeJwt();
  const installation = await ghRequest(
    `/repos/${conn.full_name}/installation`,
    jwt,
    'GET',
    undefined,
    fetcher,
  );
  if (installation?.id !== conn.installation_id || installation.suspended_at)
    throw Error('github_installation_unavailable');
  const missing = Object.entries(permissions).filter(
    ([k, v]) => installation.permissions?.[k] !== v,
  );
  if (missing.length)
    throw Object.assign(Error('github_permissions_required'), { url: settingsUrl(installation) });
  const issued = await ghRequest(
    `/app/installations/${conn.installation_id}/access_tokens`,
    jwt,
    'POST',
    { repository_ids: [conn.repository_id], permissions },
    fetcher,
  );
  if (typeof issued.token !== 'string') throw Error('github_installation_unavailable');
  return { token: issued.token as string, jwt };
}

export async function setVariable(
  repo: string,
  token: string,
  name: string,
  value: string,
  f: typeof fetch,
) {
  try {
    await ghRequest(`/repos/${repo}/actions/variables/${name}`, token, 'PATCH', { name, value }, f);
  } catch {
    await ghRequest(`/repos/${repo}/actions/variables`, token, 'POST', { name, value }, f);
  }
}

/**
 * The status file of a finished build, read without a token from the member's public repo.
 * Null unless it says the setup succeeded; `finished` tells the page access was already removed.
 */
export async function finishedStatus(repo: string, f: typeof fetch) {
  const res = await f(`https://raw.githubusercontent.com/${repo}/main/oaw/status.json`, {
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const status = res?.ok ? await res.json().catch(() => null) : null;
  if (status?.ok !== true || typeof status.steps !== 'object' || !status.steps) return null;
  return {
    ok: true,
    steps: status.steps,
    finishedAt: status.finished_at ?? null,
    setupError: '',
    basicId: typeof status.basic_id === 'string' ? status.basic_id : '',
    shared: typeof status.project_shared === 'string' ? status.project_shared.slice(0, 80) : '',
    run: null,
    finished: true,
  };
}

export async function readStatus(repo: string, token: string, f: typeof fetch) {
  const file = await ghRequest(
    `/repos/${repo}/contents/oaw/status.json`,
    token,
    'GET',
    undefined,
    f,
  ).catch(() => null);
  let status: any = null;
  try {
    status = file?.content
      ? JSON.parse(
          new TextDecoder().decode(
            Uint8Array.from(atob(file.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)),
          ),
        )
      : null;
  } catch {
    status = null;
  }
  const runs = await ghRequest(
    `/repos/${repo}/actions/workflows/oaw-setup.yml/runs?per_page=1`,
    token,
    'GET',
    undefined,
    f,
  ).catch(() => null);
  const run = runs?.workflow_runs?.[0];
  return {
    ok: status?.ok === true,
    steps: status?.steps ?? {},
    finishedAt: status?.finished_at ?? null,
    // Why the last setup stopped, in the setup script's own words (never a secret).
    setupError: typeof status?.error === 'string' ? status.error.slice(0, 300) : '',
    basicId: typeof status?.basic_id === 'string' ? status.basic_id : '',
    // The free plan was full, so the app shares this existing project of the member's.
    shared: typeof status?.project_shared === 'string' ? status.project_shared.slice(0, 80) : '',
    run: run
      ? {
          status: run.status,
          conclusion: run.conclusion,
          url: run.html_url,
          startedAt: run.run_started_at,
        }
      : null,
  };
}

const sealed = (v: unknown) =>
  typeof v === 'string' && v.length <= 4000 && /^[A-Za-z0-9+/]+={0,2}$/.test(v);

export async function oawBuildAction(
  b: any,
  db: any,
  subject: string,
  project: Project,
  respond: Respond,
  fetcher: typeof fetch = fetch,
  makeJwt: () => Promise<string> = defaultJwt,
) {
  const { data: quota } = await db.rpc('line_oa_kit_quota_status', { p_subject: subject });
  if (quota?.paid !== true)
    return respond({ error: '請先訂閱月費', code: 'subscription_required' }, 402);
  const { data: conn } = await db
    .from('line_oa_kit_github_connections')
    .select('installation_id,repository_id,full_name,revoked_at')
    .eq('project_id', project.id)
    .eq('line_subject', subject)
    .maybeSingle();
  const named = /^[-\w.]+\/[-\w.]+$/.test(conn?.full_name ?? '');
  // After a finished build Aprico's access to the repo is removed. The page must still know
  // the build is done, so the status is read from the public repo itself (no token).
  if (b.action === 'oaw_build_status' && conn?.revoked_at && named) {
    const done = await finishedStatus(conn.full_name, fetcher);
    if (done) return respond(done);
  }
  if (!conn || conn.revoked_at || !named)
    return respond({ error: '請先連接 GitHub', code: 'github_binding_required' }, 409);
  const repo = conn.full_name;
  let token: string, jwt: string;
  try {
    ({ token, jwt } = await repoToken(conn, fetcher, makeJwt));
  } catch (e: any) {
    if (e?.message === 'github_permissions_required')
      return respond(
        { error: '請在 GitHub 同意 Aprico 新增的權限', code: e.message, url: e.url },
        409,
      );
    return respond({ error: 'GitHub 暫時無法存取', code: 'github_unavailable' }, 503);
  }
  /** Names (never values) of the build codes already stored in the member's repo. */
  const savedSecrets = async () => {
    const listed = await ghRequest(`/repos/${repo}/actions/secrets?per_page=100`, token, 'GET', undefined, fetcher).catch(() => null);
    const names = new Set((listed?.secrets ?? []).map((x: any) => x?.name));
    return OAW_SECRETS.filter((n) => names.has(n));
  };
  try {
    if (b.action === 'oaw_build_key') {
      // The customer's repo must come from the template: its setup workflow has to exist.
      await ghRequest(
        `/repos/${repo}/contents/.github/workflows/oaw-setup.yml`,
        token,
        'GET',
        undefined,
        fetcher,
      ).catch(() => {
        throw Error('not_template');
      });
      const key = await ghRequest(
        `/repos/${repo}/actions/secrets/public-key`,
        token,
        'GET',
        undefined,
        fetcher,
      );
      return respond({ repo, keyId: key.key_id, key: key.key, secrets: OAW_SECRETS, saved: await savedSecrets() });
    }
    // Each code is stored (sealed in the browser) in the member's own repo as soon as it is
    // typed, so a reload or a failed try never asks for it again. Aprico cannot read it back.
    if (b.action === 'oaw_build_save') {
      const values = b.secrets ?? {};
      const given = OAW_SECRETS.filter((n) => values[n] !== undefined);
      if (typeof b.keyId !== 'string' || !given.length || !given.every((n) => sealed(values[n])))
        return respond({ error: '金鑰資料不完整', code: 'secrets_invalid' }, 400);
      for (const name of given)
        await ghRequest(
          `/repos/${repo}/actions/secrets/${name}`,
          token,
          'PUT',
          { encrypted_value: values[name], key_id: b.keyId },
          fetcher,
        );
      return respond({ saved: await savedSecrets() });
    }
    if (b.action === 'oaw_build_start') {
      const values = b.secrets ?? {};
      // A retry only needs the values being changed: the others are already in the repo.
      const listed = await ghRequest(
        `/repos/${repo}/actions/secrets?per_page=100`,
        token,
        'GET',
        undefined,
        fetcher,
      ).catch(() => null);
      const saved = new Set((listed?.secrets ?? []).map((s: any) => s?.name));
      const given = OAW_SECRETS.filter((n) => values[n] !== undefined);
      if (
        typeof b.keyId !== 'string' ||
        !given.every((n) => sealed(values[n])) ||
        !OAW_SECRETS.every((n) => given.includes(n) || saved.has(n))
      )
        return respond({ error: '金鑰資料不完整', code: 'secrets_invalid' }, 400);
      if (b.config !== undefined && !validOawConfig(b.config))
        return respond({ error: '設定格式不正確', code: 'config_invalid' }, 400);
      // GitHub Pages hosts the secretary's pages. Turn it on first: without it the whole
      // setup would run and then fail at the very end. (Needs the App's Administration
      // permission; if this installation lacks it, the member is told how to do it by hand.)
      const on = await ghRequest(
        `/repos/${repo}/pages`,
        token,
        'POST',
        { build_type: 'workflow' },
        fetcher,
      ).catch(() => null);
      if (!on && !(await ghRequest(`/repos/${repo}/pages`, token, 'GET', undefined, fetcher).catch(() => null)))
        return respond(
          {
            error:
              '還沒辦法開啟你 GitHub 空間的網頁功能。請打開你的 GitHub 空間 → Settings → Pages → Source 選「GitHub Actions」，再回來按一次「開始打造」。',
            code: 'pages_not_enabled',
          },
          409,
        );
      for (const name of given)
        await ghRequest(
          `/repos/${repo}/actions/secrets/${name}`,
          token,
          'PUT',
          { encrypted_value: values[name], key_id: b.keyId },
          fetcher,
        );
      if (b.sbRef !== undefined && b.sbRef !== '' && !/^[a-z]{20}$/.test(b.sbRef))
        return respond({ error: 'Supabase 專案 ID 格式不正確', code: 'sb_ref_invalid' }, 400);
      await setVariable(repo, token, 'OAW_PX', projectPx(project.id), fetcher);
      // Optional: reuse an existing Supabase project (the free plan allows only two).
      if (b.sbRef) await setVariable(repo, token, 'OAW_SB_REF', b.sbRef, fetcher);
      await setVariable(
        repo,
        token,
        'OAW_TEMPLATE',
        b.template === 'health' ? 'health' : 'general',
        fetcher,
      );
      if (b.config) {
        const path = `/repos/${repo}/contents/oaw/config.json`;
        const current = await ghRequest(path, token, 'GET', undefined, fetcher).catch(() => null);
        const content = btoa(
          String.fromCharCode(
            ...new TextEncoder().encode(JSON.stringify(b.config, null, 2) + '\n'),
          ),
        );
        await ghRequest(
          path,
          token,
          'PUT',
          {
            message: 'Aprico: initial OA settings',
            content,
            ...(current?.sha ? { sha: current.sha } : {}),
          },
          fetcher,
        );
      }
      await ghRequest(
        `/repos/${repo}/actions/workflows/oaw-setup.yml/dispatches`,
        token,
        'POST',
        { ref: 'main' },
        fetcher,
      );
      return respond({ started: true, repo });
    }
    if (b.action === 'oaw_build_status') return respond(await readStatus(repo, token, fetcher));
    if (b.action === 'oaw_build_explain') {
      // The text explained is read from the member's repo here, never taken from the request.
      const { setupError } = await readStatus(repo, token, fetcher);
      const key = (globalThis as any).Deno?.env.get('ANTHROPIC_API_KEY') ?? '';
      return respond({ text: await explainSetupError(setupError, key, fetcher) });
    }
    if (b.action === 'oaw_build_finish') {
      const status = await readStatus(repo, token, fetcher);
      // Keep access until the pages are published too, so a retry can still be started.
      if (!status.ok || status.run?.conclusion === 'failure')
        return respond({ error: '建置尚未完成', code: 'not_finished' }, 409);
      await ghRequest(
        `/app/installations/${conn.installation_id}`,
        jwt,
        'DELETE',
        undefined,
        fetcher,
      );
      await db
        .from('line_oa_kit_github_connections')
        .update({ revoked_at: new Date().toISOString() })
        .eq('project_id', project.id)
        .eq('line_subject', subject);
      return respond({ removed: true });
    }
  } catch (e: any) {
    if (e?.message === 'not_template')
      return respond({ error: '這個 repo 不是從 Aprico 範本建立的', code: 'not_template' }, 409);
    return respond({ error: 'GitHub 操作失敗，請稍後再試', code: 'github_failed' }, 502);
  } finally {
    await ghRequest('/installation/token', token, 'DELETE', undefined, fetcher).catch(() => {});
  }
  return respond({ error: '不支援的操作' }, 400);
}

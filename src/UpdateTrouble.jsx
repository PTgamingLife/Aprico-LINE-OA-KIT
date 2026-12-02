import React, { useState } from 'react';
import { setupTrouble } from './oaw-build-model.ts';
import { seal } from './seal.js';

const TOKENS_URL = 'https://supabase.com/dashboard/account/tokens';

/**
 * The update's deploy did not finish. Says why in plain words. When the reason is the
 * Supabase token (expired, deleted, mistyped), the member fixes it right here: a button to
 * the page where a new one is made, a field to paste it, and one press that stores it in
 * their own repository (sealed in this browser; Aprico cannot read it back) and deploys again.
 */
export default function UpdateTrouble({ api, projectId, status, onRetried }) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trouble = setupTrouble(status?.setupError || '', false);
  // A limited token: Supabase names what it may not do.
  const missing = (status?.setupError || '').match(/Missing required permission\(s\): ([a-z_, ]+)/i)?.[1]?.trim();
  const needsToken = /Supabase Token|SUPABASE_ACCESS_TOKEN|Access Token/i.test(`${status?.setupError || ''}${trouble.title}`);

  async function retry(withToken) {
    setBusy(true);
    setError('');
    try {
      if (withToken) {
        const value = token.trim();
        if (!/^\S{20,}$/.test(value)) throw Error('這不像完整的 Access Token。請確認整串都複製到了，中間沒有空白。');
        const key = await api({ action: 'oaw_build_key', projectId });
        const secrets = await seal(key.key, { SUPABASE_ACCESS_TOKEN: value });
        await api({ action: 'oaw_build_save', projectId, keyId: key.keyId, secrets });
        setToken('');
      }
      const r = await api({ action: 'oaw_update_retry', projectId });
      onRetried(r.startedAt);
    } catch (e) {
      setError(e.message || '沒有成功，請再試一次。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="oaw-error">
      <b>部署沒有成功：{trouble.title}</b>
      <p>你原本的秘書和設定都沒有變動，照常運作。</p>
      {needsToken ? (
        <>
          {missing && (
            <p>
              你貼的這組有限制權限，缺少：<b>{missing}</b>。範圍請選 <b>organization</b>（不要選 project），權限全部打開。
            </p>
          )}
          <p>請重新產生一組 Supabase 的 Access Token，貼在下面，我們會幫你存好並重新部署。</p>
          <ol>
            <li>
              按這裡打開 Supabase 的 Access Tokens 頁面：{' '}
              <a className="btn" href={TOKENS_URL} target="_blank" rel="noreferrer">
                打開 Supabase ↗
              </a>
            </li>
            <li>按「Generate new token」，名稱隨意，到期日選「Never」（不會到期）。範圍選 organization（不要選 project），權限全部打開。</li>
            <li>把產生的那一串（開頭是 sbp_）複製起來，貼到下面。</li>
          </ol>
          <label htmlFor="update-sb-token">新的 Access Token</label>
          <input
            id="update-sb-token"
            type="password"
            autoComplete="off"
            placeholder="sbp_…"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <p className="oaw-note">這組 Token 在你的瀏覽器裡加密後，直接存進你自己的 GitHub 空間；Aprico 看不到內容。</p>
          <button className="btn brand" type="button" disabled={busy || !token.trim()} onClick={() => retry(true)}>
            {busy ? '處理中…' : '存好並重新部署'}
          </button>
        </>
      ) : (
        <>
          <p>{trouble.fix.replace(/「開始打造」/g, '下面的「重新部署」').replace(/[，,]?(所有)?欄位都留空就可以。?/g, '。')}</p>
          <button className="btn brand" type="button" disabled={busy} onClick={() => retry(false)}>
            {busy ? '處理中…' : '重新部署'}
          </button>
        </>
      )}
      {error && <p>{error}</p>}
      {status?.run?.url && (
        <a href={status.run.url} target="_blank" rel="noreferrer">
          查看 GitHub 紀錄 ↗
        </a>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';

const TOKEN = /^sbp_[A-Za-z0-9]{20,}$/;
const REF = /^[a-z]{20}$/;

/**
 * Which Supabase project the secretary goes into. With a valid Access Token the browser asks
 * Supabase directly for the owner's projects and shows them as a menu (the token is not sent
 * to Aprico). Before the token is there, the 事業官方帳號 can already pick the project its
 * secretary uses (shared). Typing the Project ID is only the last resort.
 */
export default function SupabaseProject({ token, value, onChange, shared = '' }) {
  const clean = String(token || '').replace(/\s+/g, '');
  const [list, setList] = useState(null); // null = not loaded, [] = none
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setList(null);
    setFailed(false);
    if (!TOKEN.test(clean)) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      fetch('https://api.supabase.com/v1/projects', {
        headers: { Authorization: `Bearer ${clean}` },
        signal: stop.signal,
      })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((rows) =>
          setList(
            (Array.isArray(rows) ? rows : [])
              .map((p) => ({ ref: String(p.ref ?? p.id ?? ''), name: String(p.name ?? '').slice(0, 40) }))
              .filter((p) => REF.test(p.ref)),
          ),
        )
        .catch(() => !stop.signal.aborted && setFailed(true));
    }, 500);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [clean]);

  const loaded = Boolean(list && !failed);
  const rows = loaded ? list : [];
  const options = [
    ...(REF.test(shared) && !rows.some((p) => p.ref === shared) ? [{ ref: shared, name: '' }] : []),
    ...rows,
  ];
  const label = (p) =>
    p.ref === shared ? `和我的 AI 秘書用同一個（建議）${p.name ? '：' + p.name : ''}` : `使用既有的：${p.name || p.ref}`;
  const typed = Boolean(value) && !options.some((p) => p.ref === value);
  return (
    <>
      {(loaded || options.length > 0) && (
        <label>
          資料庫專案
          <select value={typed ? '' : value} onChange={(e) => onChange(e.target.value)}>
            <option value="">自動建立新的{shared ? '' : '（建議）'}</option>
            {options.map((p) => (
              <option key={p.ref} value={p.ref}>
                {label(p)}
              </option>
            ))}
          </select>
          <small>
            {rows.length >= 2 && !shared
              ? '免費帳號最多 2 個專案，你已經有 2 個了，請選一個既有的來用。'
              : loaded
                ? '直接用選的就好。資料表都有自己的前綴，不會動到專案裡原本的資料。'
                : '在第 5 步貼上 Access Token 後，這裡會列出你全部的專案可以選。'}
          </small>
        </label>
      )}
      {!loaded && options.length === 0 && (
        <p className="oaw-note">
          {failed
            ? '沒辦法自動列出你的專案。'
            : '在第 5 步貼上 Access Token 後，這裡會變成選單，直接選你的專案就好，不用複製貼上。'}
        </p>
      )}
      {!loaded && (
        <details open={failed || typed}>
          <summary>選單沒有出現？手動輸入 Project ID</summary>
          <label>
            Project ID
            <input
              value={value}
              autoComplete="off"
              placeholder="例如：abcdefghijklmnopqrst"
              className={value && !REF.test(value.trim()) ? 'bad' : ''}
              onChange={(e) => onChange(e.target.value)}
            />
            <small>Supabase 專案網址 supabase.com/dashboard/project/ 後面那 20 個英文字母。</small>
          </label>
        </details>
      )}
    </>
  );
}

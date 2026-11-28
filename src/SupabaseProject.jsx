import { useEffect, useState } from 'react';

const TOKEN = /^sbp_[A-Za-z0-9]{20,}$/;
const REF = /^[a-z]{20}$/;

/**
 * Which Supabase project the secretary goes into. With a valid Access Token the browser asks
 * Supabase directly for the owner's projects and shows them as a menu (the token is not sent
 * to Aprico). When that is not possible, the Project ID can still be typed in.
 */
export default function SupabaseProject({ token, value, onChange }) {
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

  if (list && !failed)
    return (
      <label>
        資料庫專案
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">自動建立新的（建議）</option>
          {list.map((p) => (
            <option key={p.ref} value={p.ref}>
              使用既有的：{p.name || p.ref}
            </option>
          ))}
        </select>
        <small>
          {list.length >= 2
            ? '免費帳號最多 2 個專案，你已經有 2 個了，請選一個既有的來用。'
            : '一般選「自動建立新的」就好。秘書的資料表都有自己的前綴，不會動到專案裡原本的資料。'}
        </small>
      </label>
    );
  return (
    <details open={Boolean(value)}>
      <summary>已經有 Supabase 專案想直接用？</summary>
      <label>
        使用既有專案的 Project ID（選填）
        <input
          value={value}
          autoComplete="off"
          placeholder="例如：abcdefghijklmnopqrst"
          className={value && !REF.test(value.trim()) ? 'bad' : ''}
          onChange={(e) => onChange(e.target.value)}
        />
        <small>
          {failed ? '沒辦法自動列出你的專案，請手動填。' : '在第 5 步貼上 Access Token 後，這裡會變成選單。'}
          Supabase 專案網址 supabase.com/dashboard/project/ 後面那 20 個英文字母。
        </small>
      </label>
    </details>
  );
}

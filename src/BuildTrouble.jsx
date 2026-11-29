import React, { useEffect, useState } from 'react';

/**
 * Why the last build stopped and what to do. Known reasons have fixed advice. For anything
 * else the server explains the setup's own error text in plain words (the AI only explains:
 * it changes nothing and decides nothing), and the fixed advice stays underneath.
 */
export default function BuildTrouble({ api, projectId, trouble, status }) {
  const [plain, setPlain] = useState('');
  const error = status?.setupError || '';
  useEffect(() => {
    setPlain('');
    if (!trouble?.unknown || !error) return;
    let live = true;
    api({ action: 'oaw_build_explain', projectId })
      .then((r) => live && typeof r?.text === 'string' && setPlain(r.text))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [error, trouble?.unknown]);
  if (!trouble) return null;
  return (
    <div className="oaw-error">
      <b>上一次沒有完成：{trouble.title}</b>
      {plain && <p>{plain}</p>}
      <p>{trouble.fix}</p>
      {!status?.ok && <p>其他代碼都還留著，不用重填；只要在第 {trouble.step || '4、5'} 步改掉有問題的那一格，再按一次「開始打造」。</p>}
      {status?.run?.url && (
        <a href={status.run.url} target="_blank" rel="noreferrer">
          查看紀錄 ↗
        </a>
      )}
    </div>
  );
}

import React from 'react';

/** True when this update changes how something of the member's behaves: they must tick first. */
export const needsAgree = (impacts) => Boolean(impacts?.items?.some((i) => i.effect === 'change'));

/**
 * 更新前的提醒: what this release touches in the member's own orbs and settings, worked out by
 * their secretary with fixed rules. Automatic conversions that behave the same are only
 * listed; anything that will behave differently has to be acknowledged before updating.
 */
export default function UpdateImpacts({ impacts, agreed, onAgree }) {
  const items = impacts?.items ?? [];
  if (!items.length) return null;
  const where = (i) => i.where.map((w) => `${w.name}的「${w.pieces.join('、')}」`).join('、');
  const changes = items.filter((i) => i.effect === 'change');
  return (
    <div className={changes.length ? 'oaw-error' : 'oaw-note'} role={changes.length ? 'alert' : undefined}>
      <b>{changes.length ? '更新前請先看：有些功能更新後會不一樣' : '這次更新會自動幫你調整'}</b>
      <ul>
        {items.map((i) => (
          <li key={i.id}>
            {i.effect === 'change' ? '⚠️ ' : '🔁 '}
            {i.text}
            {i.where.length > 0 && <small>（你的{where(i)}）</small>}
          </li>
        ))}
      </ul>
      {!impacts.checked && (
        <p>你的秘書還沒有回報這一版對你的設定有沒有影響，所以先列出這一版所有可能的變動。它每天晚上整理時會檢查一次，明天再來會更準確。</p>
      )}
      <p>更新不會刪掉你的光球和拼圖設定；光球在更新前的樣子會留一份備份。</p>
      {changes.length > 0 && (
        <label className="oaw-agree">
          <input type="checkbox" checked={agreed} onChange={(e) => onAgree(e.target.checked)} /> 我了解這些變動，繼續更新
        </label>
      )}
    </div>
  );
}

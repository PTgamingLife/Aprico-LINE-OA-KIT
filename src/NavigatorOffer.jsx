import { useState } from 'react';

const nt = (n) => `NT$${Number(n).toLocaleString('en-US')}`;

/** 秘書版 month / year. Hidden for a 領航者版 owner, who renews the 領航者版 instead. */
export function SecretaryPlans({ billing, busy, pay }) {
  const paid = billing?.quota?.paid;
  if (paid && billing.quota.plan === 'navigator') return null;
  const off = busy || !billing?.available;
  return (
    <div className="plans">
      <button className="btn brand" type="button" disabled={off} onClick={() => pay('month')}>
        {paid ? '續訂 1 個月' : '月繳'} NT$180
      </button>
      <button className="btn brand" type="button" disabled={off} onClick={() => pay('year')}>
        {paid ? '續訂 1 年' : '年繳'} NT$1,800（多送 2 個月）
      </button>
    </div>
  );
}

/** What is left of the 秘書版 and what it becomes, in the owner's words. */
export function quoteText(q) {
  if (!q || q.plan !== 'secretary') return '領航者版已經包含秘書版，不用另外訂閱秘書版。';
  if (!q.creditTwd) return '你的秘書版本月額度已經用完，這次沒有可以折算的額度。';
  const month = `你目前秘書版本月額度剩 ${q.percentLeft}%，會折成 ${nt(q.monthTwd)} 的額外額度`;
  const later = q.monthsLeft
    ? `；已經付款、還沒用到的 ${q.monthsLeft} 個月，每個月折 NT$180，共 ${nt(q.monthsTwd)}。合計 ${nt(q.creditTwd)}`
    : '';
  return `${month}${later}，付款後立即加入，用不完會留到下個月。`;
}

/** 領航者版: shown only when Aprico has turned the offer on (billing.navigator). */
export default function NavigatorOffer({ billing, busy, pay }) {
  const [agreed, setAgreed] = useState(false);
  const offer = billing?.navigator;
  if (!offer) return null;
  const { navigator_month: month, navigator_year: year } = offer.products;
  const active = billing.quota?.paid && billing.quota.plan === 'navigator';
  const buy = (product) => pay(product, { acceptNavigator: true });
  const off = busy || !billing.available || (!active && !agreed);
  return (
    <section className="navigator" aria-label="領航者版">
      <h3>{active ? '領航者版已開通' : '開啟領航者帳號功能'}</h3>
      {active ? (
        <p>到 {billing.quota.paidUntil} 為止。你的秘書帳號和對外官方帳號共用同一份 AI 額度。</p>
      ) : (
        <>
          <p className="price">
            {nt(month.amount)} <small>／月</small>
          </p>
          <ul>
            <li>包含秘書版的全部功能</li>
            <li>可以另外打造一個對外的官方帳號，服務你的顧客</li>
            <li>兩個帳號共用同一份 AI 額度，每月額度約是秘書版的 5.5 倍</li>
          </ul>
          <p className="quote">{quoteText(offer.quote)}</p>
          <p className="oaw-note">付款當天開始算新的一個月。</p>
          <label className="agree">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            我了解：LINE 的推播則數由兩個官方帳號各自計算，不會合併。
          </label>
        </>
      )}
      <div className="plans">
        <button
          className="btn brand"
          type="button"
          disabled={off}
          onClick={() => buy('navigator_month')}
        >
          {active ? '續訂 1 個月' : '月繳'} {nt(month.amount)}
        </button>
        <button
          className="btn brand"
          type="button"
          disabled={off}
          onClick={() => buy('navigator_year')}
        >
          {active ? '續訂 1 年' : '年繳'} {nt(year.amount)}（多送 2 個月）
        </button>
      </div>
      {active && (
        <button className="btn" type="button" disabled>
          打造對外官方帳號（準備中）
        </button>
      )}
    </section>
  );
}

import { useState } from 'react';

const nt = (n) => `NT$${Number(n).toLocaleString('en-US')}`;

/** 秘書版 month / year. Hidden for a 領航者版 owner, whose card below has its own buttons. */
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

/** A 領航者版 member: renew, or change to the 秘書版 fee from next month. */
function Member({ billing, busy, pay, api, onDone, onOutward, products }) {
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const q = billing.quota;
  const off = busy || working || !billing.available;
  const switching = q.nextPlan === 'secretary';
  const paidAhead = Boolean(q.navigatorUntil); // 秘書版 months are already paid for
  async function next(plan) {
    setWorking(true);
    setNote('');
    try {
      await api({ action: 'sub_plan_next', plan });
      await onDone?.();
    } catch (e) {
      setNote(e?.message || '暫時無法更改，請稍後再試。');
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <p>
        到 {q.navigatorUntil ?? q.paidUntil} 為止。你的秘書帳號和事業官方帳號共用同一份 AI 額度。
      </p>
      {paidAhead ? (
        <p className="quote">
          之後會改為秘書版，秘書版月費已付到 {q.paidUntil}
          。想繼續使用領航者版，直接續訂即可，秘書版的月數會往後順延。
        </p>
      ) : (
        switching && (
          <p className="quote">
            已設定下個月改為秘書版月費 NT$180。到期前 3
            天會收到收費提醒，也可以現在先付。改為秘書版後，事業官方帳號用到 AI
            的功能會暫時停用；沒用完的額外額度會保留。
          </p>
        )
      )}
      {switching && !paidAhead ? (
        <div className="plans">
          <button className="btn brand" type="button" disabled={off} onClick={() => pay('month')}>
            先付秘書版月費 NT$180
          </button>
          <button className="btn" type="button" disabled={off} onClick={() => next('navigator')}>
            繼續使用領航者版
          </button>
        </div>
      ) : (
        <div className="plans">
          <button
            className="btn brand"
            type="button"
            disabled={off}
            onClick={() => pay('navigator_month', { acceptNavigator: true })}
          >
            續訂 1 個月 {nt(products.navigator_month.amount)}
          </button>
          <button
            className="btn brand"
            type="button"
            disabled={off}
            onClick={() => pay('navigator_year', { acceptNavigator: true })}
          >
            續訂 1 年 {nt(products.navigator_year.amount)}（多送 2 個月）
          </button>
        </div>
      )}
      {onOutward && (
        <button className="btn" type="button" disabled={busy || working} onClick={onOutward}>
          前往打造事業官方帳號
        </button>
      )}
      {!switching && (
        <button className="link" type="button" disabled={off} onClick={() => next('secretary')}>
          下個月改為秘書版月費
        </button>
      )}
      {note && <p className="oaw-error">{note}</p>}
    </>
  );
}

/** 領航者版: shown only when Aprico has turned the offer on (billing.navigator). */
export default function NavigatorOffer({ billing, busy, pay, api, onDone, onOutward }) {
  const [agreed, setAgreed] = useState(false);
  const offer = billing?.navigator;
  if (!offer) return null;
  const { navigator_month: month, navigator_year: year } = offer.products;
  const active = billing.quota?.paid && billing.quota.plan === 'navigator';
  const off = busy || !billing.available || !agreed;
  // After paying, LINE Pay comes back to the 領航者 page, where the account is built.
  const buy = (product) => pay(product, { acceptNavigator: true, returnTo: 'navigator' });
  return (
    <section className="navigator" aria-label="領航者版">
      <h3>{active ? '領航者版已開通' : '開啟領航者帳號功能'}</h3>
      {active ? (
        <Member
          billing={billing}
          busy={busy}
          pay={pay}
          api={api}
          onDone={onDone}
          onOutward={onOutward}
          products={offer.products}
        />
      ) : (
        <>
          <p className="price">
            {nt(month.amount)} <small>／月</small>
          </p>
          <ul>
            <li>包含秘書版的全部功能</li>
            <li>可以另外打造一個事業官方帳號，服務你的顧客</li>
            <li>兩個帳號共用同一份 AI 額度，每月額度約是秘書版的 5.5 倍</li>
          </ul>
          <p className="quote">{quoteText(offer.quote)}</p>
          <p className="oaw-note">付款當天開始算新的一個月。</p>
          <label className="agree">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            我了解：LINE 的推播則數由兩個官方帳號各自計算，不會合併。
          </label>
          <div className="plans">
            <button
              className="btn brand"
              type="button"
              disabled={off}
              onClick={() => buy('navigator_month')}
            >
              月繳 {nt(month.amount)}
            </button>
            <button
              className="btn brand"
              type="button"
              disabled={off}
              onClick={() => buy('navigator_year')}
            >
              年繳 {nt(year.amount)}（多送 2 個月）
            </button>
          </div>
        </>
      )}
    </section>
  );
}

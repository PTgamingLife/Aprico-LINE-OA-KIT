import { useEffect, useState } from 'react';
import NavigatorOffer from './NavigatorOffer.jsx';
import PromoCode from './PromoCode.jsx';
import './oaw-build.css';
import './build-sky.css';
import './navigator.css';

/**
 * The 領航者 page before the member has a 事業官方帳號: what the 領航者版 is and its fees; for a
 * member, the button that makes the account and opens its build steps.
 */
export default function NavigatorStart({ api, onOutward }) {
  const [billing, setBilling] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const refresh = () =>
    api({ action: 'sub_status' })
      .then(setBilling, () => setBilling(null))
      .finally(() => setLoaded(true));
  async function pay(product, extra) {
    setBusy(true);
    setNotice('');
    try {
      const r = await api({ action: 'sub_create', product, returnTo: 'navigator', ...extra });
      if (r.order?.paymentUrl) location.href = r.order.paymentUrl;
    } catch (e) {
      setNotice(e?.message || '暫時無法付款，請稍後再試。');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    // Back from LINE Pay: confirm once, then clean the address bar.
    const params = new URLSearchParams(location.search);
    const kind = params.get('pay');
    if (!kind?.startsWith('sub')) return void refresh();
    const order = params.get('order');
    const url = new URL(location.href);
    ['pay', 'order', 'transactionId', 'orderId'].forEach((k) => url.searchParams.delete(k));
    history.replaceState(history.state, '', url);
    if (kind === 'sub-cancel') {
      setNotice('付款已取消，沒有扣款。');
      return void refresh();
    }
    setNotice('正在核對付款…');
    api({ action: 'sub_confirm', orderId: order })
      .then((r) =>
        setNotice(
          r.order?.status === 'paid'
            ? '✓ 付款完成，領航者版已開通。'
            : r.order?.status === 'test_paid'
              ? '測試付款完成（沙盒模式不會開通）。'
              : '付款尚未完成。',
        ),
      )
      .catch((e) => setNotice(e.message))
      .finally(refresh);
  }, []);
  const member = Boolean(billing?.quota?.paid && billing.quota.plan === 'navigator');
  return (
    <div className="oaw-build">
      {notice && <p className="oaw-notice">{notice}</p>}
      <section className="oaw-step open navigator-start">
        <h2>{member ? '開始打造你的事業官方帳號' : '領航者版'}</h2>
        <p>
          領航者版讓你在 AI 秘書之外，再打造一個給顧客加入的事業官方帳號：自動回覆顧客、預約、
          公告與小活動；顧客的互動會整理好，送到你的 AI 秘書。
        </p>
        {!loaded ? (
          <p className="oaw-note">正在讀取你的方案…</p>
        ) : billing?.navigator ? (
          <NavigatorOffer
            billing={billing}
            busy={busy}
            pay={pay}
            api={api}
            onDone={refresh}
            onOutward={onOutward}
          />
        ) : (
          <p className="oaw-note">暫時無法讀取領航者版的資訊，請重新整理後再試。</p>
        )}
        {loaded && !member && <PromoCode api={api} onDone={refresh} />}
        {billing && !billing.available && (
          <p className="oaw-note">LINE Pay 暫時無法使用，請聯絡 Aprico。</p>
        )}
        <a className="link" href="./build.html">
          ← 回秘書版建置中心
        </a>
      </section>
    </div>
  );
}

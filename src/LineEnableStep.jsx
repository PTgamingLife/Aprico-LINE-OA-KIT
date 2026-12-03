/**
 * Build step: turn on the Messaging API. The LINE Official Account app has no such setting,
 * so this one has to be done on the website.
 */
export default function LineEnableStep() {
  return (
    <li>
      <div className="sub">
        <a className="btn" href="https://manager.line.biz/" target="_blank" rel="noreferrer">
          用網頁版開通 Messaging API ↗
        </a>
      </div>
      <small>
        只能用網頁版開通，手機的 LINE 官方帳號 App 沒有這個選項。用瀏覽器登入後選你剛建立的帳號 → 右上角「設定」→
        Messaging API →「啟用 Messaging API」，依畫面選擇（或新增）服務提供者。開通後，下一步的 LINE Developers
        才會出現這個帳號。如果畫面一直跳轉或卡住，請改用電腦，或把手機瀏覽器切換成「電腦版網站」。
      </small>
    </li>
  );
}

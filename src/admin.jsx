import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BROADCAST_LIFF,
  blankBroadcast,
  gamesBroadcast,
  broadcastThemes,
  validateBroadcast,
} from './broadcast-model.ts';
// 皮可管理後台（admin.html，程式代號 adm_）：色票、按鈕、面板直接用會員中心的 member.css，這裡只加後台自己的樣式。
import './member.css';
import './admin.css';
import { APRICO_STUDIO_API, APRICO_SECRET_PAGE } from './aprico-api.js';
const API = APRICO_STUDIO_API;
const SECRET = 'LINE_OA_KIT_OWNER_LINE_USER_ID';
const SECRET_PAGE = APRICO_SECRET_PAGE;
const statusNames = {
  draft: '草稿',
  prepared: '已檢查，待確認',
  sending: '處理中／結果待核對，勿重送',
  accepted: 'LINE 已接受',
  failed: 'LINE 拒絕，未自動重試',
  unknown: '結果不明，禁止重送',
};
const adm_statusPill = { accepted: 'ok', failed: 'no', unknown: 'no' };
const adm_tabs = [
  ['card', '做卡片'],
  ['sent', '發送紀錄'],
  ['chat', '對話紀錄'],
];
async function api(body) {
  const r = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, idToken: window.liff?.getIDToken() }),
    signal: AbortSignal.timeout(90000),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || '暫時無法連線');
  return data;
}
// 皮可對話紀錄總開關（pico-chatlog.ts）：開著才記 1 對 1 私訊，3 天後自動刪；群組不記。
function ChatLogPanel() {
  const [state, setState] = useState(null),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState('');
  async function load() {
    try {
      setState(await api({ action: 'chatlog_status' }));
    } catch (e) {
      setNote(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function flip() {
    const next = !state?.enabled;
    if (next && !confirm('開啟後，皮可會記錄用戶的私訊對話，3 天後自動刪除。確定開啟？')) return;
    setBusy(true);
    setNote('');
    try {
      await api({ action: 'chatlog_set', enabled: next });
      await load();
      setNote(next ? '已開啟：從現在起記錄私訊。' : '已關閉：不再記錄，已記的 3 天內自動刪除。');
    } catch (e) {
      setNote(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>皮可對話紀錄（找錯用）</h2>
      <p className="muted">
        開著時記錄用戶與皮可的 1 對 1 私訊，供每日檢查找出答錯、答不知道、封鎖；3
        天後自動刪除，群組不記，用戶看不到紀錄。
      </p>
      {state ? (
        <>
          <div className="row">
            <b>目前狀態</b>
            <span className={'pill ' + (state.enabled ? 'ok' : 'wait')}>
              {state.enabled ? '開啟中' : '關閉'}
            </span>
          </div>
          <div className="row">
            <b>近 3 天紀錄</b>
            <span>{state.kept} 筆</span>
          </div>
          {state.updatedAt && (
            <p className="muted">
              {new Date(state.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })} 更新
            </p>
          )}
          <button
            className={'btn3d' + (state.enabled ? ' ghost' : '')}
            disabled={busy}
            onClick={flip}
          >
            {state.enabled ? '關閉紀錄' : '開啟紀錄'}
          </button>
        </>
      ) : (
        !note && <p className="muted">讀取中…</p>
      )}
      {note && (
        <p className="muted" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
function Admin() {
  const [identity, setIdentity] = useState(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [notice, setNotice] = useState('');
  const [config, setConfig] = useState(blankBroadcast),
    [current, setCurrent] = useState(null),
    [baseline, setBaseline] = useState(''),
    [history, setHistory] = useState([]),
    [prepared, setPrepared] = useState(null),
    [confirmText, setConfirmText] = useState(''),
    [agreed, setAgreed] = useState(false),
    [testConfirmed, setTestConfirmed] = useState(false),
    [adm_tab, adm_setTab] = useState('card');
  const dirty = !current || JSON.stringify(config) !== baseline,
    locked = current && !['draft', 'prepared'].includes(current.status),
    theme = broadcastThemes[config.theme];
  let previewImage = '';
  try {
    previewImage = validateBroadcast({ ...gamesBroadcast(), imageUrl: config.imageUrl }).imageUrl;
  } catch {}
  function message(text, isError = false) {
    setNotice(text);
    setError(isError);
  }
  async function historyLoad() {
    const r = await api({ action: 'broadcast_list' });
    setHistory(r.drafts);
    return r.drafts;
  }
  function accept(d) {
    setCurrent(d);
    setConfig(d.config);
    setBaseline(JSON.stringify(d.config));
    setPrepared(null);
    setConfirmText('');
    setAgreed(false);
    setTestConfirmed(false);
  }
  async function initialize() {
    setLoading(true);
    message('');
    try {
      if (!window.liff)
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
          s.onload = resolve;
          s.onerror = () => reject(Error('LINE 登入元件載入失敗'));
          document.head.appendChild(s);
        });
      await window.liff.init({ liffId: '2012197506-Vmb4O5iT' });
      if (!window.liff.isLoggedIn()) {
        window.liff.login({ redirectUri: location.origin + location.pathname });
        return;
      }
      const status = await api({ action: 'owner_status' });
      setIdentity(status);
      if (status.authorized) await historyLoad();
    } catch (e) {
      message(e.message, true);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    initialize();
  }, []);
  useEffect(() => {
    const fn = (e) => {
      if (current && dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', fn);
    return () => window.removeEventListener('beforeunload', fn);
  }, [dirty, current]);
  function edit(p) {
    setConfig((c) => ({ ...c, ...p }));
    setPrepared(null);
    setConfirmText('');
    setAgreed(false);
    setTestConfirmed(false);
  }
  function adm_open(tab) {
    adm_setTab(tab);
    window.scrollTo(0, 0);
  }
  async function adm_copy(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      message(done);
    } catch {
      message('無法自動複製，請長按文字手動複製：\n' + text, true);
    }
  }
  function fresh() {
    if (current && dirty && !confirm('尚未保存的內容會捨棄，確定建立新卡片？')) return;
    setCurrent(null);
    setBaseline('');
    setConfig(blankBroadcast());
    setPrepared(null);
    setConfirmText('');
    setAgreed(false);
    setTestConfirmed(false);
    message('新卡片尚未保存，也未發送。');
  }
  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      validateBroadcast(config);
      const r = await api({
        action: 'broadcast_save',
        id: current?.id || crypto.randomUUID(),
        revision: current?.revision || 0,
        config,
      });
      accept(r.draft);
      await historyLoad();
      message('卡片已保存，尚未發送。');
    } catch (e) {
      message(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  async function prepare() {
    if (busy || dirty) return;
    setBusy(true);
    setPrepared(null);
    setAgreed(false);
    setConfirmText('');
    try {
      const r = await api({
        action: 'broadcast_prepare',
        id: current.id,
        revision: current.revision,
      });
      accept(r.draft);
      setPrepared(r);
      await historyLoad();
      message('卡片與訊息額度檢查完成，尚未發送。請核對下方確認區。');
    } catch (e) {
      message(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  async function send(test = false) {
    if (busy || dirty) return;
    if (test ? !testConfirmed : !prepared || !agreed || confirmText !== '確認發送給全部好友')
      return;
    setBusy(true);
    const token = prepared?.confirmToken;
    setPrepared(null);
    setTestConfirmed(false);
    setAgreed(false);
    setConfirmText('');
    try {
      const r = await api({
        action: test ? 'broadcast_test' : 'broadcast_send',
        id: current.id,
        revision: current.revision,
        ...(test
          ? { confirmTest: true }
          : { confirmToken: token, confirmText: '確認發送給全部好友' }),
      });
      if (r.draft) accept(r.draft);
      const rows = await historyLoad();
      const latest = rows.find((v) => v.id === current.id);
      if (latest) accept(latest);
      message(
        (test ? '本人測試：' : '全體群發：') +
          r.message +
          (!r.auditSaved ? ' 發送紀錄保存異常，請保留此頁並到 LINE 後台核對，勿重送。' : ''),
        r.result.status !== 'accepted',
      );
    } catch (e) {
      message(e.message + ' 請先更新發送紀錄核對，不要直接重送。', true);
      try {
        const rows = await historyLoad();
        const latest = rows.find((v) => v.id === current.id);
        if (latest) accept(latest);
      } catch {
        setCurrent((c) => ({ ...c, status: 'unknown' }));
      }
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    if (busy) return;
    setBusy(true);
    try {
      const rows = await historyLoad();
      if (current && !dirty) {
        const d = rows.find((v) => v.id === current.id);
        if (d) accept(d);
      }
      message('已更新紀錄；沒有重新發送。');
    } catch (e) {
      message(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  const adm_field = { disabled: busy || locked };
  return (
    <main className="adm-shell">
      <header className="adm-head">
        <div>
          <h1>皮可管理後台</h1>
          <p className="muted">@228srwlt・只限主要擁有者</p>
        </div>
        <a className="adm-back" href="https://line.me/R/ti/p/@228srwlt">
          返回 LINE
        </a>
      </header>
      <p role={error ? 'alert' : 'status'} className={'adm-notice' + (notice ? ' on' : '') + (error ? ' bad' : '')}>
        {loading
          ? '正在驗證 LINE 身分…'
          : notice || '只有已綁定的主要擁有者可操作，保存或預覽都不會群發。'}
      </p>
      {loading ? null : !identity ? (
        <section className="panel">
          <h2>暫時無法驗證</h2>
          <button className="btn3d" onClick={initialize}>
            重新連線
          </button>
        </section>
      ) : !identity.authorized ? (
        <section className="panel">
          <h2>{identity.ownerConfigured ? '此帳號沒有管理權限' : '首次綁定主要擁有者'}</h2>
          <p className="adm-text">目前 LINE 身分：{identity.displayName || 'LINE 會員'}</p>
          {identity.ownerConfigured ? (
            <p className="adm-text">
              請用已綁定的個人 LINE 帳號開啟。知道這個網址，不代表具有發送權限。
            </p>
          ) : (
            <>
              <p className="adm-text">
                請確認這是你的個人 LINE 帳號。此步只需設定一次，完成後可直接在 LINE 使用，不必再開
                Codex。
              </p>
              <ol className="adm-steps">
                <li>複製下方由伺服器驗證的「你的 LINE User ID」。這不是 OA 的 @ID。</li>
                <li>
                  進入 heart-cards 的 Edge Secrets，新增下方名稱，Value 貼上你的 LINE User ID。
                </li>
                <li>保存後回來按「重新驗證」。請勿貼 Token、Channel Secret 或 Google 帳密。</li>
              </ol>
              <label className="sec-field">
                你的 LINE User ID（僅本人）
                <input className="adm-mono" readOnly value={identity.ownSubject} />
              </label>
              <button
                className="btn3d ghost"
                onClick={() => adm_copy(identity.ownSubject, '已複製你自己的 LINE User ID。')}
              >
                複製我的 LINE User ID
              </button>
              <label className="sec-field">
                Edge Secret 名稱
                <input className="adm-mono" readOnly value={SECRET} />
              </label>
              <a className="adm-link" href={SECRET_PAGE} target="_blank" rel="noopener noreferrer">
                開啟 Supabase Edge Secrets ↗
              </a>
              <p className="muted">
                只有能管理 heart-cards 專案 Secrets
                的人可以完成綁定；網站沒有自行申請管理員權限的按鈕。
              </p>
              <button className="btn3d" onClick={initialize}>
                已保存，重新驗證
              </button>
            </>
          )}
        </section>
      ) : (
        <>
          {adm_tab === 'card' && (
            <>
              <section className="panel">
                <div className="adm-title">
                  <h2>1. 填寫卡片內容</h2>
                  <button className="adm-chip" disabled={busy} onClick={fresh}>
                    ＋ 新卡片
                  </button>
                </div>
                <label className="sec-field">
                  標題（最多 60 字）
                  <input
                    {...adm_field}
                    value={config.title}
                    maxLength={100}
                    placeholder="例如：皮可多了新功能"
                    onChange={(e) => edit({ title: e.target.value })}
                  />
                </label>
                <label className="sec-field">
                  內文（最多 1,000 字）
                  <textarea
                    {...adm_field}
                    rows={7}
                    value={config.body}
                    maxLength={1600}
                    placeholder="告訴好友這次有什麼新內容。"
                    onChange={(e) => edit({ body: e.target.value })}
                  />
                </label>
                <div className="ev-two">
                  <label className="sec-field">
                    按鈕文字
                    <input
                      {...adm_field}
                      value={config.buttonLabel}
                      maxLength={30}
                      onChange={(e) => edit({ buttonLabel: e.target.value })}
                    />
                  </label>
                  <label className="sec-field">
                    卡片配色
                    <select
                      {...adm_field}
                      value={config.theme}
                      onChange={(e) => edit({ theme: e.target.value })}
                    >
                      {Object.entries(broadcastThemes).map(([k, t]) => (
                        <option key={k} value={k}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="sec-field">
                  按鈕 HTTPS 網址
                  <input
                    {...adm_field}
                    type="url"
                    value={config.url}
                    placeholder="https://liff.line.me/…"
                    onChange={(e) => edit({ url: e.target.value })}
                  />
                </label>
                <label className="sec-field">
                  選填：公開 PNG／JPG 圖片網址
                  <input
                    {...adm_field}
                    type="url"
                    value={config.imageUrl}
                    placeholder="本專案 GitHub Pages 或 heart-cards 公開圖片"
                    onChange={(e) => edit({ imageUrl: e.target.value })}
                  />
                </label>
                <p className="muted">
                  圖片目前採公開網址，不支援上傳；請只使用有權使用的圖片。不填則使用純色卡片。
                </p>
                <button className="btn3d" disabled={busy || locked} onClick={save}>
                  {busy ? '處理中…' : '保存卡片（不發送）'}
                </button>
                {current && (
                  <p className="muted">
                    {statusNames[current.status]} · 版本 {current.revision}
                    {dirty ? ' · 有未保存修改' : ''}
                  </p>
                )}
                {locked && (
                  <p className="adm-warn">
                    這張卡片已嘗試群發，不可再編輯或重送。需新活動請建立新卡片，並先核對原發送結果。
                  </p>
                )}
              </section>
              <section className="panel">
                <h2>2. 卡片預覽</h2>
                <p className="muted">近似外觀；實際字體與尺寸由 LINE 決定。</p>
                <article className="adm-flex">
                  {previewImage && (
                    <img src={previewImage} alt="卡片圖片預覽" referrerPolicy="no-referrer" />
                  )}
                  <div className="adm-flex-head" style={{ background: theme.background }}>
                    <small>APRICO · NEWS</small>
                    <h3>{config.title || '你的卡片標題'}</h3>
                  </div>
                  <p>{config.body || '你的訊息內容會顯示在這裡。'}</p>
                  <div className="adm-flex-foot">
                    <span style={{ background: theme.button }}>
                      {config.buttonLabel || '按鈕文字'}
                    </span>
                  </div>
                </article>
              </section>
              <section className="panel">
                <h2>3. 先發給自己（選用）</h2>
                <p className="adm-text">
                  只發給目前已驗證的主要擁有者，使用 1 則訊息額度；每個保存版本最多測試一次。
                </p>
                <label className="adm-check">
                  <input
                    type="checkbox"
                    checked={testConfirmed}
                    disabled={busy || dirty || locked}
                    onChange={(e) => setTestConfirmed(e.target.checked)}
                  />
                  我同意發給自己並使用訊息額度
                </label>
                <button
                  className="btn3d ghost"
                  disabled={busy || dirty || locked || !testConfirmed}
                  onClick={() => send(true)}
                >
                  發送本人測試卡片
                </button>
                {dirty && !locked && <p className="muted">請先保存目前內容。</p>}
                {current?.test_status && (
                  <p className="muted">最近測試：{statusNames[current.test_status]}</p>
                )}
              </section>
              <section className="panel">
                <h2>4. 檢查並確認群發</h2>
                <p className="adm-text">
                  對象是 Aprico 的全部好友，不是網站會員名單。發送後無法撤回；最多每日 5
                  次、兩次至少間隔 1 分鐘。不會自動提高 LINE 月額度或升級方案。
                </p>
                <button
                  className="btn3d ghost"
                  disabled={busy || dirty || locked}
                  onClick={prepare}
                >
                  檢查卡片、好友人數與剩餘額度
                </button>
                {dirty && !locked && <p className="muted">請先保存目前內容。</p>}
                {prepared && (
                  <div className="adm-confirm">
                    <dl>
                      <div>
                        <dt>官方帳號</dt>
                        <dd>
                          {prepared.checks.botName}（{prepared.checks.basicId}）
                        </dd>
                      </div>
                      <div>
                        <dt>全部好友統計</dt>
                        <dd>
                          {prepared.checks.followers} 人（{prepared.checks.statsDate}
                          ；非即時精確收件人數）
                        </dd>
                      </div>
                      <div>
                        <dt>預估訊息用量</dt>
                        <dd>
                          最多依目前好友統計 {prepared.checks.estimatedMessages} 則；實際由 LINE
                          計算
                        </dd>
                      </div>
                      <div>
                        <dt>目前剩餘額度</dt>
                        <dd>
                          {prepared.checks.unlimited
                            ? 'LINE 未回報有限上限'
                            : prepared.checks.remaining + ' 則'}
                        </dd>
                      </div>
                      <div>
                        <dt>確認有效期限</dt>
                        <dd>
                          {new Date(prepared.expiresAt).toLocaleString('zh-TW', {
                            timeZone: 'Asia/Taipei',
                          })}
                        </dd>
                      </div>
                    </dl>
                    <label className="adm-check">
                      <input
                        type="checkbox"
                        checked={agreed}
                        disabled={busy}
                        onChange={(e) => setAgreed(e.target.checked)}
                      />
                      我已核對預覽、按鈕網址、全體好友對象及訊息額度
                    </label>
                    <label className="sec-field">
                      請輸入「確認發送給全部好友」
                      <input
                        disabled={busy}
                        autoComplete="off"
                        value={confirmText}
                        onChange={(e) => setConfirmText(e.target.value)}
                      />
                    </label>
                    <button
                      className="btn3d adm-danger"
                      disabled={busy || !agreed || confirmText !== '確認發送給全部好友'}
                      onClick={() => send(false)}
                    >
                      確認群發一次（無法撤回）
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
          {adm_tab === 'sent' && (
            <section className="panel">
              <h2>發送與草稿紀錄</h2>
              <p className="muted">
                LINE 已接受不等於每人已送達或已讀。結果不明或處理中時，請到 LINE
                後台核對，不要建立副本重送。
              </p>
              <button className="btn3d ghost" disabled={busy} onClick={refresh}>
                更新紀錄（不重送）
              </button>
              {history.length ? (
                history.map((d) => (
                  <article className="adm-item" key={d.id}>
                    <strong>{d.config.title}</strong>
                    <span className={'pill ' + (adm_statusPill[d.status] || 'wait')}>
                      {statusNames[d.status]}
                    </span>
                    <small>
                      {new Date(d.updated_at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })}
                    </small>
                    {d.request_id && <code>LINE request ID：{d.request_id}</code>}
                    <button
                      className="adm-chip"
                      disabled={busy}
                      onClick={() => {
                        if (dirty && current && !confirm('捨棄尚未保存的內容並查看紀錄？')) return;
                        accept(d);
                        message('已載入卡片；沒有發送。');
                        adm_open('card');
                      }}
                    >
                      {['draft', 'prepared'].includes(d.status) ? '繼續編輯' : '查看已鎖定內容'}
                    </button>
                  </article>
                ))
              ) : (
                <p className="mem-empty">
                  目前沒有本中心建立的卡片。之前由專員發送的活動不會自動匯入。
                </p>
              )}
            </section>
          )}
          {adm_tab === 'chat' && <ChatLogPanel />}
          <button
            className="adm-chip adm-copy"
            onClick={() => adm_copy(BROADCAST_LIFF, '已複製本頁連結，貼到 LINE 就能再開。')}
          >
            複製本頁連結
          </button>
          <nav className="tabs adm-tabs" aria-label="後台分頁">
            {adm_tabs.map(([k, name]) => (
              <button
                key={k}
                className={adm_tab === k ? 'on' : ''}
                aria-current={adm_tab === k ? 'page' : undefined}
                onClick={() => {
                  message('');
                  adm_open(k);
                }}
              >
                {name}
              </button>
            ))}
          </nav>
        </>
      )}
      <footer className="adm-foot">金鑰留在伺服器 · 無 AI 文案費用 · 訊息額度依 LINE 規則</footer>
    </main>
  );
}
createRoot(document.getElementById('root')).render(<Admin />);

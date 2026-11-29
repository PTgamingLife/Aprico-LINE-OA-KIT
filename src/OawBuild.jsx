import React, { useEffect, useRef, useState } from 'react';
import {
  KEY_FIELDS,
  SETUP_STEPS,
  TEMPLATE_REPO,
  buildPhase,
  cleanKey,
  initialConfig,
  setupTrouble,
} from './oaw-build-model.ts';
import { GUIDES } from './build-guides.js';
import { Guide, Intro, INTRO_KEY, KeyField, PromoCode, RepoHidden, Step, SupabaseProject } from './BuildGuide.jsx';
import NavigatorOffer, { SecretaryPlans } from './NavigatorOffer.jsx';
import LineEnableStep from './LineEnableStep.jsx';
import { WORDS } from './build-words.js';
import { seal } from './seal.js';
import { useSavedKeys } from './useSavedKeys.js';
import './oaw-build.css';
import './build-sky.css';
import './navigator.css';

export { seal };
const APRICO_OA = '@228srwlt';
const ANSWERS_KEY = 'aprico-oaw-answers';
const loadAnswers = (key) => {
  try {
    return JSON.parse(sessionStorage.getItem(key)) || {};
  } catch {
    return {};
  }
};

export default function OawBuild({ api, projectId, projectName = '', outward = false, sharedRef = '', onOutward }) {
  const w = WORDS[outward ? 'outward' : 'secretary'];
  const answersKey = ANSWERS_KEY + (outward ? '-outward' : '');
  const [gate, setGate] = useState('loading'); // loading | unpaid | ready
  const [gh, setGh] = useState(null);
  const [answers, setAnswers] = useState({
    template: 'general',
    oaName: '',
    goal: '',
    ...loadAnswers(answersKey),
  });
  // Until the member types a name, the account takes the project's name (and the step shows ✓).
  useEffect(() => {
    if (projectName) setAnswers((a) => (a.oaName.trim() ? a : { ...a, oaName: projectName.slice(0, 40) }));
  }, [projectName]);
  const [keys, setKeys] = useState({});
  const [sbRef, setSbRef] = useState(outward ? sharedRef || '' : '');
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [removed, setRemoved] = useState(false);
  const timer = useRef(null);
  const [billing, setBilling] = useState(null);
  const params = new URLSearchParams(location.search);
  const [billingOpen, setBillingOpen] = useState(params.has('renew') || params.has('topup'));
  const [notice, setNotice] = useState('');
  const [fee, setFee] = useState('secretary'); // which fee the subscription step shows
  const [intro, setIntro] = useState(() => {
    try {
      return !localStorage.getItem(INTRO_KEY);
    } catch {
      return false;
    }
  });

  async function refresh() {
    const [b, g, s] = await Promise.all([
      api({ action: 'sub_status' }).catch(() => null),
      api({ action: 'github_status', projectId }).catch(() => null),
      api({ action: 'oaw_build_status', projectId }).catch((e) => ({ error: e })),
    ]);
    setGh(g);
    setBilling(b);
    if (!b?.quota?.paid || s?.error?.code === 'subscription_required') return setGate('unpaid');
    setGate('ready');
    if (!s?.error) setStatus(s);
  }
  async function pay(product, extra) {
    setBusy(true);
    setError(null);
    try {
      const r = await api({ action: 'sub_create', product, ...(outward ? { returnTo: 'navigator' } : {}), ...extra });
      if (r.order?.paymentUrl) location.href = r.order.paymentUrl;
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  // Back from LINE Pay: confirm once, then clean the address bar.
  useEffect(() => {
    const order = params.get('order');
    const kind = params.get('pay');
    if (!kind?.startsWith('sub')) return;
    const url = new URL(location.href);
    ['pay', 'order', 'transactionId', 'orderId'].forEach((k) => url.searchParams.delete(k));
    history.replaceState(history.state, '', url);
    if (kind === 'sub-cancel') return setNotice('付款已取消，沒有扣款。');
    setNotice('正在核對付款…');
    api({ action: 'sub_confirm', orderId: order })
      .then((r) => {
        setNotice(
          r.order?.status === 'paid'
            ? '✓ 付款完成，已開通。'
            : r.order?.status === 'test_paid'
              ? '測試付款完成（沙盒模式不會開通）。'
              : '付款尚未完成。',
        );
        refresh();
      })
      .catch((e) => setNotice(e.message));
  }, []);
  useEffect(() => {
    if (projectId) refresh();
    return () => clearInterval(timer.current);
  }, [projectId]);
  useEffect(() => sessionStorage.setItem(answersKey, JSON.stringify(answers)), [answers]);

  const member = Boolean(billing?.quota?.paid && billing.quota.plan === 'navigator');
  // 領航者版 fees show on its own page, for a member, or after 切換領航者版費用.
  const showNavigator = outward || member || fee === 'navigator';
  const phase = buildPhase(status);
  useEffect(() => {
    clearInterval(timer.current);
    if (phase === 'running') timer.current = setInterval(refresh, 10000);
    // status.finished: access was already removed after an earlier visit.
    if (phase === 'done' && !removed && !status?.finished)
      api({ action: 'oaw_build_finish', projectId })
        .then(() => setRemoved(true))
        .catch(() => {});
  }, [phase]);

  const answered = Boolean(answers.oaName.trim());
  const connected = Boolean(gh?.connection);
  // After a failed try the codes are already saved (encrypted) in the member's own GitHub,
  // so a blank field means "keep what I gave last time".
  const retry = phase === 'failed';
  const trouble = retry ? setupTrouble(status?.setupError, status?.ok) : null;
  // Codes typed earlier are already in the member's GitHub (sealed): a blank field keeps them.
  const { saved, sent, hints } = useSavedKeys(api, projectId, connected && (phase === 'idle' || retry), keys);
  const kept = (n) => (retry || saved.includes(n)) && !String(keys[n] || '').trim();
  const keyOk = (...names) => names.every((n) => kept(n) || cleanKey(n, keys[n]));
  const lineOk = keyOk('OAW_LINE_MSG_ID', 'OAW_LINE_MSG_SECRET', 'OAW_LINE_LOGIN_ID', 'OAW_LINE_LOGIN_SECRET');
  const sbOk = keyOk('SUPABASE_ACCESS_TOKEN');
  const idle = phase === 'idle' || phase === 'failed';
  const field = (name, label) => (
    <KeyField
      key={name}
      label={label || KEY_FIELDS.find((k) => k.name === name).label}
      value={keys[name] || ''}
      saved={saved.includes(name)}
      synced={Boolean(keys[name]) && sent[name] === cleanKey(name, keys[name])}
      hint={hints[name]}
      bad={Boolean(keys[name]) && !cleanKey(name, keys[name])}
      onChange={(v) => setKeys((k) => ({ ...k, [name]: v }))}
    />
  );
  const keysOk =
    keyOk(...KEY_FIELDS.map((f) => f.name)) &&
    (!sbRef.trim() || /^[a-z]{20}$/.test(sbRef.trim()));

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const k = await api({ action: 'oaw_build_key', projectId });
      const plain = Object.fromEntries(
        KEY_FIELDS.map((f) => [f.name, cleanKey(f.name, keys[f.name])]).filter(([, v]) => v),
      );
      const secrets = await seal(k.key, plain);
      await api({
        action: 'oaw_build_start',
        projectId,
        keyId: k.keyId,
        secrets,
        template: answers.template,
        config: initialConfig(answers, outward),
        sbRef: sbRef.trim(),
      });
      setKeys({}); // nothing secret stays in the page
      setStatus({ run: { status: 'queued' }, steps: {} });
      setTimeout(refresh, 8000);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  if (!projectId) return <p className="oaw-note">請先建立或選擇一個專案。</p>;
  if (gate === 'loading') return <p className="oaw-note">讀取中…</p>;
  // First visit: explain in plain words why the secretary lives in the member's own accounts.
  if (intro && !connected && phase === 'idle' && !billingOpen)
    return (
      <Intro
        onStart={() => {
          try {
            localStorage.setItem(INTRO_KEY, '1');
          } catch {}
          setIntro(false);
          scrollTo(0, 0);
        }}
      />
    );

  return (
    <div className="oaw-build">
      {notice && <p className="oaw-notice">{notice}</p>}
      <Step n="1" title="訂閱月費" done={gate === 'ready'} open={gate === 'unpaid' || billingOpen}>
        {billing?.quota?.paid ? (
          <p>
            訂閱到 {billing.quota.paidUntil}，本月額度剩 {billing.quota.percentLeft}%
            {billing.quota.extraTwdLeft ? `，加值餘額 NT$${billing.quota.extraTwdLeft}` : ''}。
          </p>
        ) : (
          <p>包含 AI 秘書、每日整理與介面修改的使用額度，用 LINE Pay 付款。</p>
        )}
        {!(showNavigator && !member) && <SecretaryPlans billing={billing} busy={busy} pay={pay} />}
        {billing?.quota?.paid && (
          <div className="plans">
            <button className="btn" type="button" disabled={busy} onClick={() => pay('topup30')}>
              加值 NT$30
            </button>
            <button className="btn" type="button" disabled={busy} onClick={() => pay('topup50')}>
              加值 NT$50
            </button>
          </div>
        )}
        <PromoCode api={api} onDone={refresh} />
        {billing?.navigator && !member && !outward && (
          <button
            className="btn fee-switch"
            type="button"
            aria-pressed={fee === 'navigator'}
            onClick={() => setFee(fee === 'navigator' ? 'secretary' : 'navigator')}
          >
            {fee === 'navigator' ? '切換回秘書版費用' : '切換領航者版費用'}
          </button>
        )}
        {showNavigator && (
          <NavigatorOffer billing={billing} busy={busy} pay={pay} api={api} onDone={refresh} onOutward={outward ? null : onOutward} />
        )}
        {billing && !billing.available && (
          <p className="oaw-note">LINE Pay 暫時無法使用，請聯絡 Aprico。</p>
        )}
        {billing?.mode === 'sandbox' && <p className="oaw-note">目前是 LINE Pay 測試模式，付款不會開通。</p>}
      </Step>
      {gate === 'ready' && !billingOpen && (
        <button type="button" className="link" onClick={() => setBillingOpen(true)}>
          續訂或加值
        </button>
      )}

      <Step
        n="2"
        title={w.nameTitle}
        done={gate === 'ready' && answered}
        open={gate === 'ready' && !connected && phase !== 'done'}
      >
        <label>
          {w.nameLabel}
          <input
            value={answers.oaName}
            maxLength={40}
            placeholder={w.namePlaceholder}
            onChange={(e) => setAnswers({ ...answers, oaName: e.target.value })}
          />
        </label>
        {answers.oaName.trim() && <p className="oaw-note">✓ 已填好，可以繼續下一步。之後還可以再改。</p>}
      </Step>

      <Step
        n="3"
        title={w.homeTitle}
        // Once the build is done Aprico's access is removed again: the step stays ticked.
        done={connected || phase === 'done'}
        open={gate === 'ready' && answered && !connected && phase !== 'done'}
      >
        {w.homeNote && <p className="oaw-note">{w.homeNote}</p>}
        <ol>
          <li>
            <div className="sub">
              <a className="btn" href={TEMPLATE_REPO} target="_blank" rel="noreferrer">
                從 Aprico 範本建立 ↗
              </a>
              <Guide id="repo" />
            </div>
            <small>名稱自取（英文），選 Public。</small>
          </li>
          <li>
            <div className="sub">
              {gh?.installationUrl ? (
                <a className="btn" href={gh.installationUrl} target="_blank" rel="noreferrer">
                  安裝程序小助手 ↗
                </a>
              ) : (
                <button className="btn" type="button" onClick={refresh}>
                  安裝程序小助手（重新讀取）
                </button>
              )}
              <Guide id="app" />
            </div>
            <small>
              {gh?.installationUrl
                ? '選「Only select repositories」，只勾剛建立的那一個。'
                : '還沒讀到連線資料，按一下重新讀取；還是不行請重新整理這一頁。'}
            </small>
          </li>
          <li>
            <RepoHidden flow={gh?.flow} />
            <div className="sub">
              {gh?.flow?.choices?.length ? (
                gh.flow.choices.map((r) => (
                  <button
                    key={r.repositoryId}
                    className="btn brand"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      api({
                        action: 'github_select',
                        projectId,
                        flowId: gh.flow.id,
                        repositoryId: r.repositoryId,
                      }).then(refresh)
                    }
                  >
                    使用 {r.fullName}
                  </button>
                ))
              ) : (
                <button
                  className="btn brand"
                  type="button"
                  onClick={() => api({ action: 'github_begin', projectId })}
                >
                  連接 GitHub
                </button>
              )}
              <Guide id="connect" />
            </div>
          </li>
        </ol>
      </Step>

      <Step
        n="4"
        title={w.lineTitle}
        done={(lineOk && trouble?.step !== 4) || !idle}
        open={connected && idle && (!lineOk || trouble?.step === 4)}
      >
        <p className="oaw-note">{w.lineNote}代碼會在你的手機上加密後才送出，Aprico 看不到內容，也不會保存。</p>
        <ol>
          <li>
            <div className="sub">
              <a className="btn" href={GUIDES.oa.link[1]} target="_blank" rel="noreferrer">
                建立 LINE 官方帳號 ↗
              </a>
              <Guide id="oa" />
            </div>
            <small>免費，用手機 App 或網頁建立都可以。</small>
          </li>
          <LineEnableStep />
          <li>
            <div className="sub">
              <a className="btn" href={GUIDES.msg.link[1]} target="_blank" rel="noreferrer">
                打開 LINE Developers ↗
              </a>
              <Guide id="msg" />
            </div>
            <small>複製官方帳號（Messaging API）的兩組代碼。</small>
            {field('OAW_LINE_MSG_ID')}
            {field('OAW_LINE_MSG_SECRET')}
          </li>
          <li>
            <div className="sub">
              <b>建立 LINE Login</b>
              <Guide id="login" />
            </div>
            <small>同一個服務提供者底下新增 LINE Login，並改成 Published。</small>
            {field('OAW_LINE_LOGIN_ID')}
            {field('OAW_LINE_LOGIN_SECRET')}
          </li>
        </ol>
      </Step>

      <Step
        n="5"
        title={w.memoryTitle}
        done={(sbOk && trouble?.step !== 5) || !idle}
        open={connected && idle && lineOk && (!sbOk || trouble?.step === 5)}
      >
        <div className="sub">
          <a className="btn" href={GUIDES.supabase.link[1]} target="_blank" rel="noreferrer">
            打開 Supabase ↗
          </a>
          <Guide id="supabase" />
        </div>
        <small>免費註冊後，產生一組 sbp_ 開頭的 Access Token 貼在下面。</small>
        {field('SUPABASE_ACCESS_TOKEN')}
      </Step>

      <Step n="6" title="開始打造" done={phase !== 'idle'} open={connected && idle}>
        <p className="oaw-note">
          {w.installTo}{gh?.connection?.full_name}{' '}
          <button
            type="button"
            className="link"
            onClick={() => api({ action: 'github_disconnect', projectId }).then(refresh)}
          >
            換一個
          </button>
        </p>
        <SupabaseProject token={keys.SUPABASE_ACCESS_TOKEN} value={sbRef} onChange={setSbRef} shared={outward ? sharedRef : ''} />
        {!keysOk && <p className="oaw-note">把第 4、5 步的代碼都填好，這顆按鈕就會亮起來。</p>}
        {retry && (
          <div className="oaw-error">
            <b>上一次沒有完成：{trouble.title}</b>
            <p>{trouble.fix}</p>
            {!status?.ok && <p>其他代碼都還留著，不用重填；只要在第 {trouble.step || '4、5'} 步改掉有問題的那一格，再按一次「開始打造」。</p>}
            {status?.run?.url && (
              <a href={status.run.url} target="_blank" rel="noreferrer">
                查看紀錄 ↗
              </a>
            )}
          </div>
        )}
        <button className="btn brand" type="button" disabled={!keysOk || busy} onClick={start}>
          {busy ? '加密並送出中…' : '開始打造'}
        </button>
      </Step>

      <Step n="7" title="打造中" done={phase === 'done'} open={phase === 'running'}>
        <ul className="progress">
          {SETUP_STEPS.map(([k, l]) => (
            <li key={k} className={status?.steps?.[k] ? 'ok' : ''}>
              {l}
            </li>
          ))}
        </ul>
        <p className="oaw-note">大約 2–3 分鐘，可以先離開，回來會接著顯示進度。</p>
      </Step>

      <Step n="8" title={w.doneTitle} done={false} open={phase === 'done'}>
        <ol>
          <li>
            到{' '}
            <a href="https://manager.line.biz" target="_blank" rel="noreferrer">
              LINE 官方帳號後台 ↗
            </a>
            ：回應設定 → 開啟「Webhook」、關閉「自動回應訊息」。
          </li>
          <li>
            按下面的按鈕回到 Aprico 官方 LINE，送出「{w.connectWord}」（文字會先幫你打好，按送出就可以），再按卡片選你的官方帳號。
            <button
              className="btn brand"
              type="button"
              onClick={async () => {
                // Outside the Aprico chat we cannot send for the member: open the chat, text typed.
                try {
                  if (!window.liff?.isInClient?.()) throw Error('outside');
                  await window.liff.sendMessages([{ type: 'text', text: w.connectWord }]);
                  window.liff.closeWindow();
                } catch {
                  location.href = `https://line.me/R/oaMessage/${APRICO_OA}/?${encodeURIComponent(w.connectWord)}`;
                }
              }}
            >
              傳「{w.connectWord}」
            </button>
          </li>
          <li>
            卡片會帶你到自己的官方帳號，文字已經打好，<b>按送出</b>。看到「連接完成」才算成功；沒有任何回應的話，回到第
            1 點確認 Webhook 有開啟，再重傳一次「{w.connectWord}」（連接碼 10 分鐘內有效）。
          </li>
          <li>
            {w.afterConnect}
          </li>
        </ol>
        {status?.basicId && <p className="oaw-note">你的官方帳號：{status.basicId}</p>}
        {(removed || status?.finished) && <p className="oaw-note">✓ Aprico 已移除對你 GitHub 的存取。</p>}
      </Step>

      {error && (
        <p className="oaw-error">
          {error.message}
          {error.url && (
            <a href={error.url} target="_blank" rel="noreferrer">
              {' '}
              前往同意 ↗
            </a>
          )}
        </p>
      )}
    </div>
  );
}

import { emptyDraft, validateDraft } from './model.ts';

const go = (id) => {
  const url = new URL(location.href);
  url.searchParams.set('project', id);
  location.href = url.href;
};

/**
 * 領航者版「打造事業官方帳號」: open the member's outward project, making it the first time.
 * The server decides whether they may have one (outward_open needs an active 領航者版).
 */
export const OUTWARD_NAME = '我的事業官方帳號';

export async function openOutward(api, outwardId, projects = [], connectedId = null) {
  if (outwardId) return go(outwardId);
  // An earlier try may have saved the project without finishing: use that one again.
  const waiting = projects.find((p) => p.id !== connectedId && p.config?.name === OUTWARD_NAME);
  const id = waiting?.id ?? crypto.randomUUID();
  const config = validateDraft({ ...emptyDraft(), name: OUTWARD_NAME });
  try {
    if (!waiting) await api({ action: 'save', id, revision: 0, config });
    const r = await api({ action: 'outward_open', projectId: id });
    go(r.projectId);
  } catch (e) {
    alert(e?.message || '暫時無法建立，請稍後再試。');
  }
}

/** Switch between the two accounts; shown only once an outward account exists. */
export default function OaTabs({ projects, outwardId, currentId }) {
  if (!outwardId) return null;
  const secretary = projects.find((p) => p.id !== outwardId);
  const tab = (id, label) => (
    <button
      type="button"
      role="tab"
      aria-selected={currentId === id}
      className={currentId === id ? 'on' : ''}
      onClick={() => currentId !== id && go(id)}
    >
      {label}
    </button>
  );
  return (
    <div className="oa-tabs" role="tablist" aria-label="選擇帳號">
      {secretary && tab(secretary.id, '我的 AI 秘書')}
      {tab(outwardId, '事業官方帳號')}
    </div>
  );
}

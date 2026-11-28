import { emptyDraft, validateDraft } from './model.ts';

const go = (id) => {
  const url = new URL(location.href);
  url.searchParams.set('project', id);
  location.href = url.href;
};

/**
 * 領航者版「打造對外官方帳號」: open the member's outward project, making it the first time.
 * The server decides whether they may have one (outward_open needs an active 領航者版).
 */
export async function openOutward(api, outwardId) {
  if (outwardId) return go(outwardId);
  const id = crypto.randomUUID();
  const config = validateDraft({ ...emptyDraft(), name: '我的對外官方帳號' });
  try {
    await api({ action: 'save', id, revision: 0, config });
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
      {tab(outwardId, '對外官方帳號')}
    </div>
  );
}

import { emptyDraft, validateDraft } from './model.ts';

/** The 領航者版 has a page of its own, so it never mixes with the 秘書版 build steps. */
export const NAVIGATOR_PAGE = './navigator.html';
export const onNavigatorPage = () => document.body.dataset.edition === 'navigator';

const go = (id) => {
  const url = new URL(NAVIGATOR_PAGE, location.href);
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

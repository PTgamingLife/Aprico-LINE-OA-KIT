import { useEffect, useRef, useState } from 'react';
import { KEY_FIELDS, cleanKey } from './oaw-build-model.ts';
import { seal } from './seal.js';

/**
 * Keeps the build codes in the member's own GitHub repo. A code is sealed in the browser and
 * stored as soon as it is typed correctly; the returned list names the codes already there,
 * so after a reload or a failed try the member is not asked for them again. `sent` holds what
 * was stored during this visit; `hints` remembers the last four characters on this phone, so a
 * stored code can be told apart without being readable.
 */
const hintKey = (projectId) => 'aprico-key-hint:' + projectId;
const readHints = (projectId) => {
  try {
    return JSON.parse(localStorage.getItem(hintKey(projectId)) || '{}') || {};
  } catch {
    return {};
  }
};
export function useSavedKeys(api, projectId, enabled, keys) {
  const [saved, setSaved] = useState([]);
  const [sent, setSent] = useState({});
  const [hints, setHints] = useState({});
  const sentRef = useRef({});
  const key = useRef(null);

  useEffect(() => {
    if (!enabled || !projectId) return;
    setHints(readHints(projectId));
    api({ action: 'oaw_build_key', projectId })
      .then((k) => {
        key.current = k;
        setSaved(Array.isArray(k.saved) ? k.saved : []);
      })
      .catch(() => {});
  }, [enabled, projectId]);

  useEffect(() => {
    if (!enabled || !projectId) return;
    const todo = Object.fromEntries(
      KEY_FIELDS.map((f) => [f.name, cleanKey(f.name, keys[f.name])]).filter(([n, v]) => v && sentRef.current[n] !== v),
    );
    if (!Object.keys(todo).length) return;
    const timer = setTimeout(async () => {
      try {
        const k = key.current || (key.current = await api({ action: 'oaw_build_key', projectId }));
        const r = await api({ action: 'oaw_build_save', projectId, keyId: k.keyId, secrets: await seal(k.key, todo) });
        sentRef.current = { ...sentRef.current, ...todo };
        setSent(sentRef.current);
        const next = { ...readHints(projectId), ...Object.fromEntries(Object.entries(todo).map(([n, v]) => [n, v.slice(-4)])) };
        setHints(next);
        try {
          localStorage.setItem(hintKey(projectId), JSON.stringify(next));
        } catch {
          // Private mode: the tick still shows, only without the last four characters.
        }
        if (Array.isArray(r.saved)) setSaved(r.saved);
      } catch {
        // Not saved yet: the code stays in the field and is sent when the build starts.
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [enabled, projectId, keys]);

  return { saved, sent, hints };
}

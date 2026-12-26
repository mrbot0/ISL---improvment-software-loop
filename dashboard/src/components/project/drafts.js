import { useEffect, useRef, useState } from 'react';

/**
 * Text typed in the Explorer and not saved yet: by project, then by file.
 *
 * It is kept here and not in the page, because leaving the page used to throw it away. It lives as long as
 * the browser tab, so closing or reloading that is the one way left to lose it, and the browser asks first.
 */
const kept = new Map();
const NONE = {};

export const isUnsaved = (draft) => !!draft && draft.text !== draft.base;
const unsavedIn = (drafts) => Object.keys(drafts).filter((path) => isUnsaved(drafts[path]));

const askFirst = (e) => { e.preventDefault(); e.returnValue = ''; };
function keep(project, drafts) {
  kept.set(project, drafts);
  const any = [...kept.values()].some((d) => unsavedIn(d).length > 0);
  window[any ? 'addEventListener' : 'removeEventListener']('beforeunload', askFirst);
}

export const forgetDrafts = () => { for (const project of [...kept.keys()]) keep(project, NONE); };

/** @param {(count: number) => void} onLeave  told how many files are not saved when the page goes away */
export function useFileDrafts(project, onLeave) {
  const [, redraw] = useState(0);
  const drafts = kept.get(project) ?? NONE;
  const left = useRef(onLeave);
  left.current = onLeave;
  useEffect(() => () => {
    const count = unsavedIn(kept.get(project) ?? NONE).length;
    if (count) left.current(count);
  }, [project]);

  /** `change` receives the draft of that file and gives back the new one, or nothing to drop it. */
  const setDraft = (path) => (change) => {
    const { [path]: now, ...rest } = kept.get(project) ?? NONE;
    const next = change(now);
    keep(project, next ? { ...rest, [path]: next } : rest);
    redraw((n) => n + 1);
  };
  return { drafts, unsaved: unsavedIn(drafts), setDraft };
}

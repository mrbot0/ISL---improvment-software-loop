import { useCallback, useEffect, useRef } from 'react';

/**
 * Printing the page as it should be on paper: on white whatever theme one works with, and with a title that becomes the
 * name of the file when one saves it as PDF. What is left out of the paper is in `index.css`, under `@media print`.
 */
export function usePrint(title) {
  const name = useRef(title);
  name.current = title;
  useEffect(() => {
    const root = document.documentElement;
    let was = null;
    const before = () => { was ??= { theme: root.dataset.theme, title: document.title }; root.dataset.theme = 'light'; document.title = name.current; };
    const after = () => { if (!was) return; if (was.theme === undefined) delete root.dataset.theme; else root.dataset.theme = was.theme; document.title = was.title; was = null; };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { after(); window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);
  return useCallback(() => window.print(), []);
}

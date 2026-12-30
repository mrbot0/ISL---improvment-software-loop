import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Filters live in the address, after the page: `#/backlog?status=done&area=docs`. So what somebody is looking at
 * can be sent to somebody else, kept as a favourite, and is still there after a reload.
 *
 * Only what differs from the beginning is written, and it replaces the address without a new step in the history:
 * "back" goes to the page before, not to the previous letter of a search.
 */
const parts = () => { const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?'); return { path, query: new URLSearchParams(query) }; };
/** `iterations/206` and `iterations` are the same page. */
const page = (path) => path.replace(/\/\d+$/, '');

/** Where one is now, filters included, as it is kept in a saved view. */
export const whereNow = () => { const { path, query } = parts(); return [path, query.toString()].filter(Boolean).join('?'); };

/** What a filter is now, for who needs it before the first drawing. */
export const filterNow = (name) => parts().query.get(name) || '';

// The browser says nothing when the address is only replaced, and the path at the top has to know.
const readers = new Set();
const tell = () => readers.forEach((f) => f());
/** Called at every change of the address, filters included. */
export function onAddress(f) {
  if (!readers.size) window.addEventListener('hashchange', tell);
  readers.add(f);
  return () => { readers.delete(f); if (!readers.size) window.removeEventListener('hashchange', tell); };
}

/** Puts something in the address, or takes it out with null. */
export const putInAddress = (name, text) => {
  const { path, query } = parts();
  if (text === null) query.delete(name); else query.set(name, text);
  const q = query.toString();
  history.replaceState(history.state, '', `#/${path}${q ? `?${q}` : ''}`);
  tell();
};

/** Like `useState`, with the value in the address under `name`. The type of `initial` (text, number, yes or no) is kept. */
export function useFilter(name, initial = '', longest = 200) {
  const read = () => {
    const text = parts().query.get(name);
    if (text === null) return initial;
    if (typeof initial === 'boolean') return text === '1';
    if (typeof initial === 'number') return Number.isFinite(Number(text)) ? Number(text) : initial;
    return text.slice(0, longest);
  };
  const [value, setValue] = useState(read);
  const now = useRef(value);
  now.current = value;
  const home = useRef(page(parts().path));

  const show = useCallback((v) => putInAddress(name, v === initial ? null : typeof v === 'boolean' ? (v ? '1' : '0') : String(v)), [name, initial]);
  const set = useCallback((next) => {
    const v = typeof next === 'function' ? next(now.current) : next;
    now.current = v;
    setValue(v);
    show(v);
  }, [show]);

  useEffect(() => {
    const moved = () => {
      const { path, query } = parts();
      if (page(path) !== home.current) return;
      // The same page without filters is somebody opening one of its items: what was chosen stays, and is written again.
      if ([...query.keys()].length) setValue(read()); else show(now.current);
    };
    window.addEventListener('hashchange', moved);
    return () => window.removeEventListener('hashchange', moved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, show]);
  return [value, set];
}

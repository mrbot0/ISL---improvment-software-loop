import { useCallback, useEffect, useState } from 'react';
import { filterNow, putInAddress } from './filters.js';
import { addressOf, shownTeam } from './team.js';

/**
 * THE ADDRESS OF ONE THING, to be sent to somebody.
 *
 * Run 206 is another run in another project, and which project is open can change between who sends a link and who opens
 * it. So a link says which one it is about (`in=`), and the page asks before showing something else under that number.
 */
let about = null;
/** The project on the page, said by the frame of the application. */
export const linksAreAbout = (project) => { about = project ?? null; };

export function linkTo(to) {
  const [path, query = ''] = String(to).split('?');
  const q = new URLSearchParams(query);
  if (about && !shownTeam()) q.set('in', about); // one with a team of its own is in the address already
  return `${location.origin}${addressOf(shownTeam(), `#/${path}${q.size ? `?${q}` : ''}`)}`;
}

/** Without https the browser keeps the clipboard closed: the old way still works there. False when neither does. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* closed */ }
  const box = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
  box.style.cssText = 'position:fixed;opacity:0';
  const before = document.activeElement;
  (document.querySelector('[role="dialog"]') ?? document.body).append(box); // inside the panel that holds the focus, or it is taken back
  box.select();
  try { return !!document.execCommand?.('copy'); } catch { return false; } finally { box.remove(); before?.focus?.(); }
}

/** @returns {[string|null, () => void]} the project the link that was opened is about, and what forgets it */
export function useLinkProject() {
  const [asked, setAsked] = useState(() => filterNow('in') || null);
  useEffect(() => {
    // Read once and taken out: the address goes on with the page, and the question is asked one time.
    const take = () => { const id = filterNow('in'); if (id) { putInAddress('in', null); setAsked(id); } };
    take();
    window.addEventListener('hashchange', take);
    return () => window.removeEventListener('hashchange', take);
  }, []);
  return [asked, useCallback(() => setAsked(null), [])];
}

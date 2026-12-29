import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCompanyLook } from '../../companyLook.js';
import { getLocale, t as tr } from '../../i18n.js';
import { useFocusTrap } from '../../useFocusTrap.js';
import Icon from '../Icon.jsx';
import { Logo } from '../Logo.jsx';
import Board from './Board.jsx';

export const PACES = [0, 30, 60, 300]; // seconds on each dashboard; 0 stays on the first
const LARGER = '20px'; // everything is in rem: it is read from across the room
const REST_MS = 4000;

const clock = (now) => new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit' }).format(now);
const today = (now) => new Intl.DateTimeFormat(getLocale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(now);

/** The screen stays on while this is open. Not every browser can do it, and it is given back whenever the page is hidden. */
function useAwake() {
  useEffect(() => {
    let lock = null, gone = false;
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { if (gone) l.release(); else lock = l; }, () => {}); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { gone = true; document.removeEventListener('visibilitychange', ask); lock?.release().catch(() => {}); };
  }, []);
}

/**
 * ONE DASHBOARD ON A WHOLE SCREEN, for a monitor on a wall: nothing around it, larger, the time in a corner, and if one
 * asks the next dashboard every so often. The buttons go away when nobody touches anything.
 */
export default function Wall({ boards, start, every, onEvery, onBoard, context, online, onClose }) {
  const [now, setNow] = useState(() => Date.now());
  const [awake, setAwake] = useState(true);
  const look = useCompanyLook();
  const rest = useRef(null);
  const box = useFocusTrap(true, onClose);
  const at = Math.max(0, boards.findIndex((b) => b.id === start));
  const board = boards[at];
  useAwake();

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const root = document.documentElement, was = root.style.fontSize;
    root.style.fontSize = LARGER;
    root.requestFullscreen?.().catch(() => { /* only after a press: opened from an address it stays in the window */ });
    const left = () => { if (!document.fullscreenElement) onClose(); };
    // The first change is the one that enters.
    const armed = setTimeout(() => document.addEventListener('fullscreenchange', left), 1000);
    return () => { clearTimeout(armed); document.removeEventListener('fullscreenchange', left); root.style.fontSize = was; if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!every || boards.length < 2) return undefined;
    const t = setTimeout(() => onBoard(boards[(at + 1) % boards.length].id), every * 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [every, at, boards.length]);

  const stir = () => { setAwake(true); clearTimeout(rest.current); rest.current = setTimeout(() => setAwake(false), REST_MS); };
  useEffect(() => { stir(); return () => clearTimeout(rest.current); }, []);

  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={board.name} className={`wall fixed inset-0 z-[60] flex flex-col bg-ink-950 ${awake ? '' : 'cursor-none'}`} onPointerMove={stir} onKeyDown={stir}>
      <header className="flex flex-wrap items-center gap-3 border-b border-ink-800 px-6 py-3">
        <Logo size={26} />
        <h1 className="min-w-0 flex-1 truncate text-title font-semibold text-white">{board.name}<span className="ml-3 text-body font-normal text-slate-500">{context.project?.name ?? look.name}</span></h1>
        <div className={awake ? 'flex items-center gap-2' : 'sr-only'}>
          {boards.length > 1 && (
            <label className="flex items-center gap-2 text-note text-slate-400">{tr('Next dashboard')}
              <select className="input w-auto py-1" value={every} onChange={(e) => onEvery(Number(e.target.value))}>
                {PACES.map((s) => <option key={s} value={s}>{s === 0 ? tr('never') : s < 60 ? tr('every {n} seconds', { n: s }) : s === 60 ? tr('every minute') : tr('every {n} minutes', { n: s / 60 })}</option>)}
              </select>
            </label>
          )}
          <button type="button" className="btn-ghost" onClick={onClose}><Icon name="x" /> {tr('Leave the full screen')}</button>
        </div>
        {/* On a wall nobody can tell an old figure from a new one: when the server is not answering, it is written. */}
        {!online && <span role="status" className="rounded bg-warn-soft px-2 py-1 text-body text-warn">{tr('No connection: these figures are old')}</span>}
        <time className="shrink-0 text-right leading-tight text-slate-300" dateTime={new Date(now).toISOString()}><span className="block text-title font-semibold tabular-nums text-white">{clock(now)}</span><span className="text-note text-slate-500">{today(now)}</span></time>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-6" key={board.id}><Board panels={board.panels} context={context} /></div>
    </div>,
    document.body,
  );
}

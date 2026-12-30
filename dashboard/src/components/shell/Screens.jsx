import { useState } from 'react';
import AskAccess from '../AskAccess.jsx';
import Icon from '../Icon.jsx';
import { Logo } from '../Logo.jsx';
import { Spinner } from '../ui.jsx';
import { useFocusTrap } from '../../useFocusTrap.js';
import { t as tr } from '../../i18n.js';
import { keysHere } from '../../pageKeys.js';
import { usePref } from '../../prefs.js';
import Switch from '../fleet/Switch.jsx';

/** Before there is anything to show. */
export const Splash = ({ children }) => (
  <div className="grid h-screen place-items-center bg-ink-950">
    <div className="flex flex-col items-center gap-4 text-body text-slate-500" role="status">
      <Logo size={34} animated />
      <span className="flex items-center gap-2"><Spinner /> {children}</span>
    </div>
  </div>
);

/**
 * The project that is open is closed to this person. Everything else of the application is about that project, so there
 * is nothing to draw around it: what is left is who to ask, a project with a team they may see, and the way out.
 */
export const ClosedToYou = ({ projects, onShow, onLogout, children }) => (
  <main className="min-h-dvh bg-ink-950 p-4 sm:p-6">
    <div className="card mx-auto mt-[8vh] max-w-md p-6 text-center">
      <div className="text-display text-slate-500"><Icon name="lock" /></div>
      <h1 className="mt-3 text-title font-semibold text-slate-200">{tr('The open project is not for everybody')}</h1>
      <p className="mt-2 text-lead leading-relaxed text-slate-400">{tr('Only who was given a role in it can see it. Ask who sets its rules, or an administrator, to give you one.')}</p>
      {projects.length > 0 && (
        <>
          <p className="mt-4 text-body text-slate-500">{tr('Meanwhile you can look at:')}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">{projects.map((p) => <button key={p.id} type="button" className="btn-ghost" onClick={() => onShow(p.id)}>{p.name}</button>)}</div>
        </>
      )}
      <AskAccess page="overview" need="project.read" />
      <button type="button" className="btn-primary mt-5" onClick={onLogout}>{tr('Sign out')}</button>
    </div>
    {children && <div className="mt-8">{children}</div>}
  </main>
);

/**
 * After ISL was shut down on purpose. A final state and not an error: without it the page would keep
 * saying "reconnecting" to a server that is off because someone asked for it.
 */
export const ShutdownScreen = ({ result }) => (
  <div className="grid h-screen place-items-center bg-ink-950 p-6">
    <div className="card max-w-md p-6 text-center" role="status">
      <div className="text-display text-slate-500"><Icon name="power" /></div>
      <h1 className="mt-3 text-title font-semibold text-slate-200">{tr('ISL is off')}</h1>
      <p className="mt-2 text-lead text-slate-400">{tr('The loop was stopped and stays stopped at the next start.')}</p>
      {result.cancelledIteration && <p className="mt-2 text-body text-warn">{tr('The run in progress was interrupted. Its work is in the checkpoint and starts from there next time.')}</p>}
      <p className="mt-4 text-body text-slate-500">{tr('To turn it on again, from a terminal in the ISL folder:')}</p>
      <code className="mt-1 block rounded bg-ink-950 px-3 py-2 text-body text-good">node supervisor.mjs</code>
    </div>
  </div>
);

const SHORTCUTS = [
  ['Ctrl K', 'Search or run…'],
  ['1 – 9', 'Go to one of the first nine pages'],
  ['Ctrl B', 'Collapse menu'],
  ['C', 'Alfred, your assistant'],
  ['T', 'Theme'],
  ['← →', 'Move between the tabs of a page'],
  ['H', 'Help with this page'],
  ['?', 'Keyboard shortcuts'],
  ['Esc', 'Close'],
];

const Keys = ({ list }) => (
  <dl className="mb-4 space-y-2 text-body">
    {list.map(([keys, what]) => <div key={keys} className="flex items-center justify-between gap-4"><dt className="min-w-0 truncate text-slate-400">{what}</dt><dd className="shrink-0"><kbd>{keys}</kbd></dd></div>)}
  </dl>
);

/** What the keys do: first on this page, as it is now, then everywhere. */
export function Shortcuts({ onClose }) {
  const ref = useFocusTrap(true, onClose);
  const [here] = useState(keysHere); // before this window is on the page: afterwards it would be the page
  const [on, setOn] = usePref('keys', true);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={tr('Keyboard shortcuts')} tabIndex={-1} ref={ref} onClick={onClose}>
      <div className="card w-full max-w-sm p-4" style={{ boxShadow: 'var(--elev-3)' }} onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-lead font-semibold text-white">{tr('Keyboard shortcuts')}</span>
          <button type="button" className="btn-ghost h-7 px-1.5" aria-label={tr('Close')} onClick={onClose}><Icon name="x" /></button>
        </div>
        {on && here.length > 0 && (
          <>
            <h3 className="mb-2 text-note font-medium text-slate-500">{tr('On this page')}</h3>
            <Keys list={here.map((k) => [k.key.toUpperCase(), k.goes ? tr('Go to: {what}', { what: k.label }) : k.label])} />
          </>
        )}
        <h3 className="mb-2 text-note font-medium text-slate-500">{tr('Everywhere')}</h3>
        <Keys list={SHORTCUTS.filter(([keys]) => on || !/^[A-Z1]\b(?! –$)/.test(keys)).map(([keys, what]) => [keys, tr(what)])} />
        <div className="flex items-start gap-3 border-t border-ink-800 pt-3 text-body text-slate-400">
          <Switch checked={on} onChange={setOn} label={tr('Letters that act by themselves')} />
          <span>{tr('Letters that act by themselves')}<span className="block text-note text-slate-500">{tr('Turn them off if you dictate, or if you often press a key by accident.')}</span></span>
        </div>
      </div>
    </div>
  );
}

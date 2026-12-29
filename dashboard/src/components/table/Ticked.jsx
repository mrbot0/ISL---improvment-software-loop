import { useState } from 'react';
import Icon from '../Icon.jsx';
import { Spinner } from '../ui.jsx';
import { getLocale, t as tr } from '../../i18n.js';

/** Which things of a list one has ticked. Kept by name, so a list that is read again keeps them. */
export function useTicks(nameOf = (x) => x.id) {
  const [ticked, setTicked] = useState(() => new Set());
  return {
    has: (x) => ticked.has(String(nameOf(x))),
    tick: (some, on) => setTicked((now) => { const next = new Set(now); for (const x of some) { if (on) next.add(String(nameOf(x))); else next.delete(String(nameOf(x))); } return next; }),
    clear: () => setTicked(new Set()),
  };
}

/**
 * What one can do with the ones ticked, all together. An action is `{ label, icon, run(those), when(one), danger }`:
 * `when` says for which it makes sense, and `run` gets only those. It answers false when they have to stay ticked.
 */
export function Ticked({ chosen, actions, onClear, note }) {
  const [doing, setDoing] = useState(null);
  const act = async (a) => {
    setDoing(a.label);
    try { if ((await a.run(chosen.filter((r) => a.when?.(r) ?? true))) !== false) onClear(); } finally { setDoing(null); }
  };
  return (
    <div role="region" aria-label={tr('What to do with the selected ones')} className="flex flex-wrap items-center gap-2 text-note text-slate-500">
      <span className="font-medium text-slate-200">{chosen.length === 1 ? tr('1 selected') : tr('{n} selected', { n: chosen.length.toLocaleString(getLocale()) })}</span>
      {actions.filter(Boolean).map((a) => {
        const n = chosen.filter((r) => a.when?.(r) ?? true).length;
        return (
          <button key={a.label} type="button" className={`${a.danger ? 'btn-danger' : 'btn-ghost'} h-7`} disabled={!n || !!doing} onClick={() => act(a)}>
            {doing === a.label ? <Spinner /> : a.icon && <Icon name={a.icon} />} {a.label}{n < chosen.length && n > 0 ? ` (${n})` : ''}
          </button>
        );
      })}
      <button type="button" className="hover:text-slate-200" onClick={onClear}>{tr('None')}</button>
      {note && <span className="basis-full">{note}</span>}
    </div>
  );
}

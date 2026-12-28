import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { Note } from './parts.jsx';

/** Tries the draft on the past changes, a moment after the last edit. */
export function useTrial(text, enabled) {
  const [state, setState] = useState({});
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let gone = false;
    const timer = setTimeout(() => {
      api.simulatePolicy(JSON.parse(text)).then(
        (answer) => { if (!gone) setState({ text, answer }); },
        (e) => { if (!gone) setState({ text, error: e.message }); },
      );
    }, 300);
    return () => { gone = true; clearTimeout(timer); };
  }, [text, enabled, again]);
  return { ...state, stale: state.text !== text, retry: () => { setState({}); setAgain((n) => n + 1); } };
}

export function Trial({ trial, rules }) {
  const { answer: a, error, stale } = trial;
  if (stale) return <p role="status" className="flex items-center gap-2 text-[12px] text-slate-500"><Spinner /> {tr('Trying the rules on the past changes…')}</p>;
  if (error) {
    return (
      <Note tone="bad" role="alert">
        <p>{tr('The rules could not be tried, so they cannot be saved.')} {error}</p>
        <button type="button" className="btn-ghost" onClick={trial.retry}>{tr('Retry')}</button>
      </Note>
    );
  }
  if (!a.ok) return <Note tone="bad" role="alert"><p>{tr('The server does not accept these rules:')}</p><ul className="list-disc pl-4">{(a.errors || []).map((e) => <li key={e}>{e}</li>)}</ul></Note>;

  // A change from before ISL kept the names of the files cannot match a rule about files, whatever the rule says.
  const onFiles = a.withoutFiles > 0 ? rules.filter((r) => r.when?.paths).map((r) => r.id) : [];
  const silent = (a.neverMatched || []).filter((id) => !onFiles.includes(id));
  const held = (a.rows || []).filter((r) => r.changed);
  return (
    <Note tone={a.wouldChange ? 'warn' : 'info'} role="status">
      <p className="font-medium">
        {!a.evaluated ? tr('There are no past changes to try the rules on yet.')
          : !a.wouldChange ? tr('No change that went through by itself would have been held by these rules.')
            : a.wouldChange === 1 ? tr('1 change that went through by itself would have waited for a person.')
              : tr('{n} changes that went through by themselves would have waited for a person.', { n: a.wouldChange })}
      </p>
      {a.evaluated > 0 && <p>{a.evaluated === 1 ? tr('Tried on 1 real change.') : tr('Tried on the last {n} real changes.', { n: a.evaluated })}</p>}
      {onFiles.length > 0 && <p>{tr('For {n} of them ISL did not keep the names of the changed files, so a rule about files could not be tried on those.', { n: a.withoutFiles })}</p>}
      {a.evaluated > 0 && silent.length > 0 && <p>{tr('These rules matched nothing, check their conditions: {names}.', { names: silent.join(', ') })}</p>}
      {held.length > 0 && (
        <details>
          <summary className="cursor-pointer">{tr('Which ones')}</summary>
          <ul className="mt-1 space-y-0.5">{held.slice(0, 20).map((r) => <li key={r.id} className="break-words">{r.title} <span className="text-slate-500">({r.matched.join(', ')})</span></li>)}</ul>
        </details>
      )}
    </Note>
  );
}

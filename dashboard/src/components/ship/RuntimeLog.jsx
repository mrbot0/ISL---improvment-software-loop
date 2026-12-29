import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Spinner } from '../ui.jsx';
import { getLocale, t as tr } from '../../i18n.js';

const LENGTHS = [200, 500, 1000];

/** Keeps the last line in view, as a log is read from the bottom. */
function Lines({ label, last, children }) {
  const box = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [last]);
  return <div ref={box} tabIndex={0} role="region" aria-label={label} className="min-h-0 flex-1 overflow-auto bg-ink-950/60 p-2 font-mono text-note leading-relaxed">{children}</div>;
}

/** What the whole app is writing. */
export function AppLog({ lines = [], repairs = 0 }) {
  const label = tr('Log of all services');
  return (
    <div className="card flex h-full min-h-[320px] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-3 py-2">
        <h3 className="flex-1 text-body font-medium text-slate-200">{label}</h3>
        {repairs > 0 && <span className="text-note text-warn">{tr('repair attempts: {n} of 3', { n: repairs })}</span>}
      </div>
      <Lines label={label} last={lines[lines.length - 1]?.ts}>
        {lines.length === 0 && <p className="grid h-full place-items-center text-slate-500">{tr('Nothing yet. Start the app to see what it writes.')}</p>}
        {lines.map((l, i) => (
          <div key={i} className={`whitespace-pre-wrap break-words px-1 ${l.level === 'error' ? 'text-bad' : 'text-slate-400'}`}>
            <span className="mr-2 text-slate-600">{new Date(l.ts).toLocaleTimeString(getLocale(), { hour12: false })}</span>{l.line}
          </div>
        ))}
      </Lines>
    </div>
  );
}

/** The log of one service, read on request. */
export function ServiceLog({ name, onClose }) {
  const [length, setLength] = useState(LENGTHS[0]);
  const res = useResource(`service-log:${name}:${length}`, () => api.runtimeServiceLogs(name, length));
  const [reading, setReading] = useState(false);
  useEffect(() => { setReading(false); }, [res.data, res.error]);
  const label = tr('Log of {name}', { name });
  return (
    <div className="card flex h-full min-h-[320px] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-3 py-2">
        <h3 className="min-w-0 flex-1 truncate text-body font-medium text-slate-200">{label}</h3>
        <select aria-label={tr('How many lines')} value={length} onChange={(e) => setLength(Number(e.target.value))} className="input w-auto py-1 text-note">
          {LENGTHS.map((n) => <option key={n} value={n}>{tr('last {n} lines', { n })}</option>)}
        </select>
        <button type="button" className="btn-ghost" onClick={() => { setReading(true); res.refetch(); }} disabled={reading}>{reading ? <Spinner /> : <Icon name="refresh" />} {tr('Read again')}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('All services')}</button>
      </div>
      <Resource {...res} isEmpty={(d) => d?.ok !== false && !d?.output?.trim()} emptyTitle={tr('This service has written nothing')} emptyHint={tr('It may have just started. Read again in a moment.')}>
        {(d) => (
          <Lines label={label} last={d.output}>
            {d.ok === false && <p className="mb-2 font-sans text-warn">{tr('The log could not be read:')}</p>}
            <pre className="whitespace-pre-wrap break-words text-slate-400">{d.output}</pre>
          </Lines>
        )}
      </Resource>
    </div>
  );
}

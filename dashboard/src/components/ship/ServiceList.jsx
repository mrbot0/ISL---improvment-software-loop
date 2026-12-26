import { useState } from 'react';
import { api } from '../../api.js';
import Icon from '../Icon.jsx';
import { Spinner } from '../ui.jsx';
import { CONTAINER_HEALTH, CONTAINER_STATE, word } from './words.js';
import { t as tr } from '../../i18n.js';

const portsOf = (service) => [...new Set(String(service.ports || '').split(',').map((p) => p.trim()).filter(Boolean))];

/**
 * The services of the app, each with its own controls: one that keeps crashing can be restarted without
 * taking down the database next to it.
 */
export default function ServiceList({ services, reading, onRead, onDone }) {
  return (
    <ul className="space-y-1.5">
      {services.map((s) => <Service key={s.name} service={s} reading={reading === s.name} onRead={() => onRead(s.name)} onDone={onDone} />)}
    </ul>
  );
}

function Service({ service: s, reading, onRead, onDone }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const up = /run|healthy|up/i.test(s.state);
  const down = /exit|dead|restarting/i.test(s.state);

  const act = async (action) => {
    setBusy(action);
    setError(null);
    try {
      const r = await api.runtimeService(s.name, action);
      if (r.ok === false) setError((r.output || '').trim().split('\n').slice(-2).join(' ') || tr('It did not work. Look at the log of this service.'));
      onDone?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const button = (action, icon, label, hint) => (
    <button type="button" disabled={!!busy} onClick={() => act(action)} title={hint} aria-label={`${label}: ${s.name}`} className="btn-ghost px-1.5 py-0.5 text-[11px]">
      {busy === action ? <Spinner /> : <Icon name={icon} />} {label}
    </button>
  );

  return (
    <li className={`rounded-lg px-2.5 py-2 ${reading ? 'bg-ink-800' : 'bg-ink-800/50'}`}>
      <div className="flex items-center gap-1.5">
        <span aria-hidden="true" className={`dot ${up ? 'bg-emerald-400' : down ? 'bg-rose-400' : 'bg-amber-400'}`} />
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-slate-200" title={s.name}>{s.name}</span>
        <span className="text-[11px] text-slate-500">{word(CONTAINER_STATE, s.state)}{s.health ? `, ${word(CONTAINER_HEALTH, s.health)}` : ''}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        <button type="button" aria-pressed={reading} aria-label={tr('Log of {name}', { name: s.name })} onClick={onRead} className="btn-ghost px-1.5 py-0.5 text-[11px]"><Icon name="terminal" /> {tr('Log')}</button>
        {up ? button('stop', 'stop', tr('Stop'), tr('Stops only this service. Its data stays.')) : button('start', 'play', tr('Start'), tr('Starts this service again.'))}
        {button('restart', 'restart', tr('Restart'), tr('Stops it and starts it again as it is.'))}
        {button('rebuild', 'bricks', tr('Rebuild'), tr('Builds the image again and starts it. Slow, but needed when a build step or a dependency changed.'))}
      </div>
      {up && portsOf(s).length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-3 text-[11px]">
          {portsOf(s).map((p) => (
            <a key={p} href={`http://${window.location.hostname || 'localhost'}:${p}`} target="_blank" rel="noreferrer" aria-label={tr('Open {name} on port {port}', { name: s.name, port: p })} className="text-sky-300 hover:underline">:{p} <Icon name="external" /></a>
          ))}
        </div>
      )}
      {error && <p role="alert" className="mt-1 break-words text-[11px] text-rose-400">{error}</p>}
    </li>
  );
}

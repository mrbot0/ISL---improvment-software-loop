import { useState } from 'react';
import { api } from '../../api.js';
import { useAction, useRights } from '../rules/hooks.js';
import { useToast } from '../Toast.jsx';
import { Ago, filled } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Edits from '../Edits.jsx';

/** The numbers behind the alarms. Before one is changed, it can be tried on what has already happened. */
export default function Thresholds({ thresholds, onSaved }) {
  return <ul className="space-y-3">{thresholds.map((t) => <li key={t.key}><Threshold t={t} onSaved={onSaved} /></li>)}</ul>;
}

function Threshold({ t, onSaved }) {
  const toast = useToast();
  const [busy, act] = useAction(toast);
  const { can } = useRights();
  const [draft, setDraft] = useState(null);
  const [tried, setTried] = useState(null);
  const text = draft ?? String(t.value);
  const value = Number(text);
  const valid = text.trim() !== '' && Number.isFinite(value) && value >= t.min && value <= t.max;
  const changed = valid && value !== t.value;

  const save = async (next) => {
    const r = await act(() => api.saveManagerSettings({ thresholds: { [t.key]: next } }), tr('Saved'));
    if (r) { setDraft(null); setTried(null); onSaved?.(r); }
  };
  const count = (n) => (tried.unit === 'days' ? (n === 1 ? tr('1 day') : tr('{n} days', { n })) : n === 1 ? tr('once') : tr('{n} times', { n }));

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (changed) save(value); }} className="rounded-lg border border-ink-800 p-3">
      <label className="block text-body text-slate-300">
        {say(t.text)}
        <span className="mt-1.5 flex items-center gap-2">
          <input type="number" step="any" min={t.min} max={t.max} disabled={!can('governance.write')} className="input w-24 py-1.5 tabular-nums" value={text} onChange={(e) => { setDraft(e.target.value); setTried(null); }} />
          <span className="text-slate-500">{tr(t.unit)}</span>
        </span>
      </label>
      {!valid && <p role="alert" className="mt-1 text-body text-warn">{tr('A number from {min} to {max}', { min: t.min, max: t.max })}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {changed && <button type="button" className="btn-ghost" disabled={busy} onClick={async () => setTried(await act(() => api.tryThreshold(t.key, value)) ?? null)}>{tr('Try it on the past')}</button>}
        {changed && <button type="submit" className="btn-primary" disabled={busy}>{tr('Save')}</button>}
        <Edits dirty={text !== String(t.value)} about="rules:managers" parts={[`thresholds.${t.key}`]} onUndo={() => { setDraft(null); setTried(null); }} />
        {!changed && t.value !== t.usual && can('governance.write') && <button type="button" className="btn-ghost" disabled={busy} onClick={() => save(null)}>{tr('Back to {value}', { value: t.usual })}</button>}
      </div>
      {tried && (
        <p role="status" className="mt-2 text-body text-slate-400">
          {tr('In the last {n} days it would have raised its voice {then}. With {value} it did {now}.', { n: tried.days, then: count(tried.then.times), value: tried.now.value, now: count(tried.now.times) })}
          {tried.then.last && <> {filled(tr('The last time: {time}.'), { time: <Ago ts={tried.then.last} /> })}</>}
        </p>
      )}
    </form>
  );
}

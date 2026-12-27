import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from './Icon.jsx';
import { Resource } from './Resource.jsx';
import ModelPicker, { decidedBy, pin, resultNow, whyModel } from './fleet/ModelPicker.jsx';
import { Check } from './rules/parts.jsx';
import { ago } from './ui.jsx';
import { SavedTable } from './Saved.jsx';
import { t as tr } from '../i18n.js';

/**
 * Which model each agent works with, who decided it and why.
 *
 * Every manager chooses for its own agents, among what is installed now. The operator can take an agent
 * out of that by pinning a model: a pin is never overruled.
 */
export default function ModelAssignments({ toast, agents = [] }) {
  const nameOf = (id) => agents.find((a) => a.id === id)?.name || id;
  const res = useResource('model-assignments', api.modelAssignments, { interval: SAFETY_NET_MS });
  const [busy, setBusy] = useState(null);
  const change = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const turn = (key, call) => change(key, async () => {
    await call();
    invalidateResource('model-assignments');
  });

  return (
    <Resource {...res} rows={6}>
      {(d) => (
        <section className="card">
          <div className="flex flex-wrap items-start gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-72">
              <h3 className="text-[13px] font-medium text-slate-200">{tr('Which model each agent uses')}</h3>
              <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{tr('Each manager picks the model for its agents among those installed now, from how their changes went. A model you pin stays pinned.')}</p>
            </div>
            <button type="button" className="btn-ghost" aria-pressed={d.auto} disabled={busy === 'auto'} onClick={() => turn('auto', () => api.setModelAuto(!d.auto))}>
              <Icon name={d.auto ? 'managers' : 'pause'} /> {d.auto ? tr('Managers choose') : tr('Automatic choice is off')}
            </button>
          </div>
          <div className="border-t border-ink-800 px-4 py-3">
            <Check label={tr('Two models on critical tasks')} checked={d.duels} disabled={busy === 'duels'} onChange={(on) => turn('duels', () => api.setModelDuels(on))}
              hint={d.models.filter((m) => m.usable).length > 1 ? tr('Where many files depend on what changes, or it is about access or money, a second model does the same task and the tests choose. It takes twice the time.') : tr('It needs a second model of a similar size, and only one is usable now.')} />
          </div>
          {!d.models.length && <p className="px-4 pb-3 text-[12px] text-amber-300">{tr('No model server is answering, so there is nothing to choose from.')}</p>}
          <SavedTable name={tr('Which model each agent uses')}>
            <table className="w-full min-w-[44rem] text-[12px]">
              <thead className="border-y border-ink-800 text-left text-slate-500">
                <tr>{['Agent', 'Model', 'Decided by', 'Results', 'Why'].map((h) => <th key={h} scope="col" className="px-4 py-2 font-normal">{tr(h)}</th>)}</tr>
              </thead>
              <tbody>
                {d.agents.map((a) => (
                  <tr key={a.agent} className="border-b border-ink-800/60 last:border-0">
                    <th scope="row" className="px-4 py-2 text-left font-medium text-slate-200">{nameOf(a.agent)}</th>
                    <td className="px-4 py-2">
                      <ModelPicker row={a} models={d.models} name={nameOf(a.agent)} disabled={busy === a.agent} onPick={(m) => change(a.agent, () => pin(a.agent, m))} className="w-52" />
                    </td>
                    <td className="px-4 py-2 text-slate-300">{decidedBy(a)}</td>
                    <td className="px-4 py-2 tabular-nums text-slate-400">{resultNow(a) || '—'}</td>
                    <td className="max-w-xs px-4 py-2 leading-relaxed text-slate-500">{whyModel(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SavedTable>
          <details className="border-t border-ink-800 px-4 py-2.5 text-[12px]">
            <summary className="cursor-pointer text-slate-400">{tr('Recent changes')} <span className="tabular-nums text-slate-500">{d.history.length}</span></summary>
            {d.history.length ? (
              <ul className="mt-2 space-y-1.5">
                {d.history.slice(0, 12).map((h) => (
                  <li key={h.id} className="text-slate-400"><span className="text-slate-500">{ago(h.ts)}</span> <strong className="font-medium text-slate-300">{nameOf(h.agent)}</strong> → <span className="font-mono text-[11px]">{h.model || d.configured}</span> · {h.reason}</li>
                ))}
              </ul>
            ) : <p className="mt-2 text-slate-500">{tr('No model has been changed yet.')}</p>}
          </details>
        </section>
      )}
    </Resource>
  );
}

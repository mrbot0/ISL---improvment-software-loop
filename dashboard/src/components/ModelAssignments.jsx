import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from './Icon.jsx';
import { Resource } from './Resource.jsx';
import FindAgents from './fleet/FindAgents.jsx';
import ModelChoice from './fleet/ModelChoice.jsx';
import Overlay from './fleet/Overlay.jsx';
import { decidedBy, resultNow, whyModel } from './fleet/modelWords.js';
import { TRADES, pickAgents, tradeOf } from './fleet/trades.js';
import { Check } from './rules/parts.jsx';
import { Empty, ago } from './ui.jsx';
import { SavedTable } from './Saved.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const WAY = { manager: 'Any model', among: 'Only some models', fixed: 'Always the same model' };

/**
 * Which models each agent may use, which one it uses now and why.
 *
 * Left alone, every manager chooses for its own agents among what is installed. A person can leave an agent only some
 * models, or always the same one: for one agent, or for many together.
 */
export default function ModelAssignments({ toast, agents = [] }) {
  const res = useResource('model-assignments', api.modelAssignments, { interval: SAFETY_NET_MS });
  const [busy, setBusy] = useState(null);
  const [wanted, setWanted] = useState({ text: '', trade: 'all', from: '', way: '' });
  const [marked, setMarked] = useState([]);
  const [asking, setAsking] = useState(null); // the ids whose models are being chosen
  const turn = async (key, call) => {
    setBusy(key);
    try {
      await call();
      invalidateResource('model-assignments');
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Resource {...res} rows={6}>
      {(d) => {
        const rowOf = new Map(d.agents.map((a) => [a.agent, a]));
        const all = d.agents.map((a) => agents.find((x) => x.id === a.agent) ?? { id: a.agent, name: a.agent, description: '' });
        const nameOf = (id) => all.find((a) => a.id === id)?.name || id;
        const shown = pickAgents(all, wanted).filter((a) => !wanted.way || rowOf.get(a.id).way === wanted.way);
        const picked = marked.filter((id) => rowOf.has(id));
        const allMarked = shown.length > 0 && shown.every((a) => picked.includes(a.id));
        const mark = (ids, on) => setMarked((m) => (on ? [...new Set([...m, ...ids])] : m.filter((id) => !ids.includes(id))));
        const asked = asking?.filter((id) => rowOf.has(id)) ?? [];
        return (
          <section className="card">
            <div className="flex flex-wrap items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-72">
                <h3 className="text-[13px] font-medium text-slate-200">{tr('Which model each agent uses')}</h3>
                <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{tr('Each manager picks the model for its agents among those installed now, from how their changes went. For any agent you can say which models it may use, or that it always uses the same one.')}</p>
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

            <div className="space-y-3 border-t border-ink-800 px-4 py-3">
              <FindAgents wanted={wanted} onChange={(p) => setWanted((w) => ({ ...w, ...p }))} agents={all} shown={shown.length}>
                <select className="input w-auto py-1 text-[12px]" aria-label={tr('May use')} value={wanted.way} onChange={(e) => setWanted((w) => ({ ...w, way: e.target.value }))}>
                  <option value="">{tr('With any choice')}</option>
                  {Object.entries(WAY).map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}
                </select>
              </FindAgents>
              <div className="flex min-h-8 flex-wrap items-center gap-3 text-[12px]">
                <label className="flex cursor-pointer items-center gap-2 text-slate-400">
                  <input type="checkbox" className="accent-brand" checked={allMarked} disabled={!shown.length} onChange={(e) => mark(shown.map((a) => a.id), e.target.checked)} />
                  {tr('All the ones shown')}
                </label>
                {picked.length > 0 && (
                  <>
                    <span role="status" className="tabular-nums text-slate-300">{picked.length === 1 ? tr('1 agent chosen') : tr('{n} agents chosen', { n: picked.length })}</span>
                    <button type="button" className="btn-primary" onClick={() => setAsking(picked)}>{tr('Choose their models')}</button>
                    <button type="button" className="btn-ghost" onClick={() => setMarked([])}>{tr('Clear')}</button>
                  </>
                )}
              </div>
            </div>

            {!shown.length ? <Empty icon="search" title={tr('No agent like this')} hint={tr('Try with fewer words, or with all the kinds.')} /> : (
              <SavedTable name={tr('Which model each agent uses')}>
                <table className="w-full min-w-[52rem] text-[12px]">
                  <thead className="border-y border-ink-800 text-left text-slate-500">
                    <tr>{['Agent', 'May use', 'Uses now', 'Results', 'Why'].map((h) => <th key={h} scope="col" className="px-4 py-2 font-normal">{tr(h)}</th>)}<th scope="col" className="px-4 py-2"><span className="sr-only">{tr('Change')}</span></th></tr>
                  </thead>
                  <tbody>
                    {shown.map((a) => {
                      const row = rowOf.get(a.id);
                      return (
                        <tr key={a.id} className={`border-b border-ink-800/60 align-top last:border-0 ${picked.includes(a.id) ? 'bg-ink-800/40' : ''}`}>
                          <th scope="row" className="px-4 py-2 text-left font-normal">
                            <label className="flex cursor-pointer items-start gap-2.5">
                              <input type="checkbox" className="mt-0.5 accent-brand" checked={picked.includes(a.id)} onChange={(e) => mark([a.id], e.target.checked)} />
                              <span className="min-w-0">
                                <span className="block font-medium text-slate-200">{a.name}</span>
                                <span className="block text-[11px] text-slate-500">{tr(TRADES[tradeOf(a)].one)}</span>
                              </span>
                            </label>
                          </th>
                          <td className="px-4 py-2 text-slate-300"><MayUse row={row} /></td>
                          <td className="px-4 py-2">
                            <span className={`break-all font-mono text-[11px] ${row.unavailable || row.pinUnavailable ? 'text-amber-300' : 'text-slate-200'}`}>{row.model}</span>
                            {row.unavailable && <span className="mt-1 block text-[11px] text-amber-300">{tr('None of the models it may use is installed now: the work it gets fails.')}</span>}
                            {row.pinUnavailable && <span className="mt-1 block text-[11px] text-amber-300">{tr('{pinned} is not installed any more: using {model}', { pinned: row.pinned, model: row.model })}</span>}
                          </td>
                          <td className="px-4 py-2 tabular-nums text-slate-400">{resultNow(row) || '—'}</td>
                          <td className="max-w-xs px-4 py-2 leading-relaxed text-slate-500"><span className="text-slate-400">{decidedBy(row)}</span> · {whyModel(row)}</td>
                          <td className="px-4 py-2 text-right"><button type="button" className="btn-ghost" onClick={() => setAsking([a.id])} aria-label={tr('Choose the models of {name}', { name: a.name })}>{tr('Change')}</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </SavedTable>
            )}
            <details className="border-t border-ink-800 px-4 py-2.5 text-[12px]">
              <summary className="cursor-pointer text-slate-400">{tr('Recent changes')} <span className="tabular-nums text-slate-500">{d.history.length}</span></summary>
              {d.history.length ? (
                <ul className="mt-2 space-y-1.5">
                  {d.history.slice(0, 12).map((h) => (
                    <li key={h.id} className="text-slate-400"><span className="text-slate-500">{ago(h.ts)}</span> <strong className="font-medium text-slate-300">{nameOf(h.agent)}</strong> → <span className="font-mono text-[11px]">{h.model || d.configured}</span> · {say(h.reason)}</li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-slate-500">{tr('No model has been changed yet.')}</p>}
            </details>

            {asked.length > 0 && (
              <Overlay label={titleFor(asked, nameOf)} onClose={() => setAsking(null)}>
                <div className="mb-3 flex items-start gap-3">
                  <h2 className="min-w-0 flex-1 break-words text-[13px] font-semibold text-white">{titleFor(asked, nameOf)}</h2>
                  <button type="button" className="text-slate-500 hover:text-slate-200" onClick={() => setAsking(null)} aria-label={tr('Close')}><Icon name="x" /></button>
                </div>
                {asked.length > 1 && <p className="mb-3 max-h-24 overflow-y-auto text-[12px] leading-relaxed text-slate-400">{asked.map(nameOf).join(', ')}</p>}
                <ModelChoice key={asked.join()} rows={asked.map((id) => rowOf.get(id))} trades={asked.map((id) => tradeOf(all.find((a) => a.id === id)))} models={d.models} toast={toast}
                  onSaved={() => { setAsking(null); setMarked([]); toast?.(tr('Saved'), { type: 'success' }); }} />
              </Overlay>
            )}
          </section>
        );
      }}
    </Resource>
  );
}

const titleFor = (ids, nameOf) => (ids.length === 1 ? tr('Models of {name}', { name: nameOf(ids[0]) }) : tr('Models of {n} agents', { n: ids.length }));

function MayUse({ row }) {
  if (row.way !== 'among') return <span className={row.way === 'fixed' ? '' : 'text-slate-500'}>{tr(WAY[row.way] ?? WAY.manager)}</span>;
  return <ul aria-label={tr('Only some models')} className="space-y-0.5 font-mono text-[11px]">{row.allowed.map((m) => <li key={m} className="break-all">{m}</li>)}</ul>;
}

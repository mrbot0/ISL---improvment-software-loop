import { useRef, useState } from 'react';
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
import { Ago, Empty } from './ui.jsx';
import Table from './table/Table.jsx';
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
  const [wanted, setWanted] = useState({ text: '', trade: 'all', from: '' });
  const [asking, setAsking] = useState(null); // the ids whose models are being chosen
  const together = useRef(null); // tells the table how the choice for many ended: it keeps the ticks of one that was left
  const finish = (saved) => { setAsking(null); together.current?.(saved); together.current = null; };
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
        const shown = pickAgents(all, wanted);
        const asked = asking?.filter((id) => rowOf.has(id)) ?? [];
        return (
          <section className="card">
            <div className="flex flex-wrap items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-72">
                <h3 className="text-lead font-medium text-slate-200">{tr('Which model each agent uses')}</h3>
                <p className="mt-0.5 text-body leading-relaxed text-slate-500">{tr('Each manager picks the model for its agents among those installed now, from how their changes went. For any agent you can say which models it may use, or that it always uses the same one.')}</p>
              </div>
              <button type="button" className="btn-ghost" aria-pressed={d.auto} disabled={busy === 'auto'} onClick={() => turn('auto', () => api.setModelAuto(!d.auto))}>
                <Icon name={d.auto ? 'managers' : 'pause'} /> {d.auto ? tr('Managers choose') : tr('Automatic choice is off')}
              </button>
            </div>
            <div className="border-t border-ink-800 px-4 py-3">
              <Check label={tr('Two models on critical tasks')} checked={d.duels} disabled={busy === 'duels'} onChange={(on) => turn('duels', () => api.setModelDuels(on))}
                hint={d.models.filter((m) => m.usable).length > 1 ? tr('Where many files depend on what changes, or it is about access or money, a second model does the same task and the tests choose. It takes twice the time.') : tr('It needs a second model of a similar size, and only one is usable now.')} />
            </div>
            {!d.models.length && <p className="px-4 pb-3 text-body text-warn">{tr('No model server is answering, so there is nothing to choose from.')}</p>}

            <div className="space-y-3 border-t border-ink-800 px-4 py-3">
              <FindAgents wanted={wanted} onChange={(p) => setWanted((w) => ({ ...w, ...p }))} agents={all} shown={shown.length} />
            </div>

            {!shown.length ? <Empty icon="search" title={tr('No agent like this')} hint={tr('Try with fewer words, or with all the kinds.')} /> : (
              <Table id="agents" name={tr('Which model each agent uses')} rows={shown} step={30}
                actions={[{ label: tr('Choose their models'), icon: 'model', run: (some) => new Promise((ended) => { together.current = ended; setAsking(some.map((a) => a.id)); }) }]}
                columns={[
                  { key: 'name', label: tr('Agent'), main: true, filter: 'text', render: (a) => <><span className="block font-medium">{a.name}</span><span className="block text-note text-slate-500">{tr(TRADES[tradeOf(a)].one)}</span></> },
                  { key: 'way', label: tr('May use'), filter: 'choice', raw: (a) => rowOf.get(a.id).way, value: (a) => tr(WAY[rowOf.get(a.id).way] ?? WAY.manager), render: (a) => <MayUse row={rowOf.get(a.id)} /> },
                  { key: 'model', label: tr('Uses now'), value: (a) => rowOf.get(a.id).model, render: (a) => <UsesNow row={rowOf.get(a.id)} /> },
                  { key: 'results', label: tr('Results'), value: (a) => resultNow(rowOf.get(a.id)) || null, className: 'tabular-nums' },
                  { key: 'why', label: tr('Why'), value: (a) => `${decidedBy(rowOf.get(a.id))} · ${whyModel(rowOf.get(a.id))}`, className: 'max-w-xs leading-relaxed' },
                  { key: 'change', label: tr('Change'), hideLabel: true, sortable: false, filter: false, file: false, fixed: true, className: 'text-right', render: (a) => <button type="button" className="btn-ghost" onClick={() => setAsking([a.id])} aria-label={tr('Choose the models of {name}', { name: a.name })}>{tr('Change')}</button> },
                ]} />
            )}
            <details className="border-t border-ink-800 px-4 py-2.5 text-body">
              <summary className="cursor-pointer text-slate-400">{tr('Recent changes')} <span className="tabular-nums text-slate-500">{d.history.length}</span></summary>
              {d.history.length ? (
                <ul className="mt-2 space-y-2">
                  {d.history.slice(0, 12).map((h) => (
                    <li key={h.id} className="text-slate-400"><span className="text-slate-500"><Ago ts={h.ts} /></span> <strong className="font-medium text-slate-300">{nameOf(h.agent)}</strong> → <span className="font-mono text-note">{h.model || d.configured}</span> · {say(h.reason)}</li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-slate-500">{tr('No model has been changed yet.')}</p>}
            </details>

            {asked.length > 0 && (
              <Overlay label={titleFor(asked, nameOf)} onClose={() => finish(false)}>
                <div className="mb-3 flex items-start gap-3">
                  <h2 className="min-w-0 flex-1 break-words text-lead font-semibold text-white">{titleFor(asked, nameOf)}</h2>
                  <button type="button" className="text-slate-500 hover:text-slate-200" onClick={() => finish(false)} aria-label={tr('Close')}><Icon name="x" /></button>
                </div>
                {asked.length > 1 && <p className="mb-3 max-h-24 overflow-y-auto text-body leading-relaxed text-slate-400">{asked.map(nameOf).join(', ')}</p>}
                <ModelChoice key={asked.join()} rows={asked.map((id) => rowOf.get(id))} trades={asked.map((id) => tradeOf(all.find((a) => a.id === id)))} models={d.models} toast={toast}
                  onSaved={() => { finish(true); toast?.(tr('Saved'), { type: 'success' }); }} />
              </Overlay>
            )}
          </section>
        );
      }}
    </Resource>
  );
}

const UsesNow = ({ row }) => (
  <>
    <span className={`break-all font-mono text-note ${row.unavailable || row.pinUnavailable ? 'text-warn' : 'text-slate-200'}`}>{row.model}</span>
    {row.unavailable && <span className="mt-1 block text-note text-warn">{tr('None of the models it may use is installed now: the work it gets fails.')}</span>}
    {row.pinUnavailable && <span className="mt-1 block text-note text-warn">{tr('{pinned} is not installed any more: using {model}', { pinned: row.pinned, model: row.model })}</span>}
  </>
);

const titleFor = (ids, nameOf) => (ids.length === 1 ? tr('Models of {name}', { name: nameOf(ids[0]) }) : tr('Models of {n} agents', { n: ids.length }));

function MayUse({ row }) {
  if (row.way !== 'among') return <span className={row.way === 'fixed' ? '' : 'text-slate-500'}>{tr(WAY[row.way] ?? WAY.manager)}</span>;
  return <ul aria-label={tr('Only some models')} className="space-y-1 font-mono text-note">{row.allowed.map((m) => <li key={m} className="break-all">{m}</li>)}</ul>;
}

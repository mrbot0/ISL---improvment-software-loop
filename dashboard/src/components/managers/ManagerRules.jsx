import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useAction, useRights } from '../rules/hooks.js';
import { useToast } from '../Toast.jsx';
import Overlay from '../fleet/Overlay.jsx';
import { useAgents } from '../fleet/useAgents.js';
import { Resource } from '../Resource.jsx';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import Thresholds from './Thresholds.jsx';
import { FREEDOM } from './words.js';

/** Who comes first, who may act alone, who looks after which agent, and how many days they judge. */
export default function ManagerRules({ onClose }) {
  const res = useResource('manager-settings', api.managerSettings, { interval: SAFETY_NET_MS });
  const { nameOf } = useAgents();
  const [busy, act] = useAction(useToast());
  const { can } = useRights();
  const locked = busy || !can('governance.write');
  const save = async (patch) => {
    await act(() => api.saveManagerSettings(patch), tr('Saved'));
    for (const key of ['manager-settings', 'model-assignments', 'manager:*']) invalidateResource(key);
  };
  const move = (order, i, by) => { const next = [...order]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next; };

  return (
    <Overlay side wide label={tr('The rules of the managers')} onClose={onClose}>
      <header className="flex items-center gap-3 border-b border-ink-800 px-4 py-3">
        <h2 className="flex-1 text-[14px] font-semibold text-white">{tr('The rules of the managers')}</h2>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        <Resource {...res} rows={8}>
          {(d) => (
            <>
              <Part title={tr('What they judge')} hint={tr('A problem of two months ago is not a problem of today.')}><Thresholds thresholds={d.thresholds.filter((t) => !t.manager)} onSaved={res.refetch} /></Part>
              <Part title={tr('Who comes first, and what each one may do')} hint={tr('When two of them want different things for the same setting, only the one higher up speaks. What you set by hand comes before all of them for six hours.')}>
                <ol className="space-y-1.5">
                  {d.order.map((name, i) => (
                    <li key={name} className="flex flex-wrap items-center gap-2 rounded-lg border border-ink-800 px-3 py-2 text-[12px]">
                      <span className="w-5 tabular-nums text-slate-500">{i + 1}</span>
                      <span className="min-w-0 flex-1 text-slate-200">{name}</span>
                      <select aria-label={tr('What {name} may do', { name })} className="input w-auto py-1" disabled={locked} value={d.freedom[name]} onChange={(e) => save({ freedom: { [name]: e.target.value } })}>
                        {d.freedoms.map((f) => <option key={f} value={f}>{tr(FREEDOM[f].label)}</option>)}
                      </select>
                      <button type="button" className="btn-ghost" disabled={locked || i === 0} aria-label={tr('Move {name} up', { name })} onClick={() => save({ order: move(d.order, i, -1) })}><Icon name="up" /></button>
                      <button type="button" className="btn-ghost" disabled={locked || i === d.order.length - 1} aria-label={tr('Move {name} down', { name })} onClick={() => save({ order: move(d.order, i, 1) })}><Icon name="down" /></button>
                    </li>
                  ))}
                </ol>
                <ul className="mt-2 space-y-0.5 text-[12px] text-slate-500">{d.freedoms.map((f) => <li key={f}>{tr(FREEDOM[f].text)}</li>)}</ul>
              </Part>
              <Part title={tr('Who looks after which agent')} hint={tr('The manager of an agent chooses its model, and answers for how it works.')}>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {Object.entries(d.agents).flatMap(([manager, agents]) => agents.map((agent) => [agent, manager])).sort().map(([agent, manager]) => (
                    <li key={agent}>
                      <label className="flex items-center gap-2 text-[12px] text-slate-300">
                        <span className="min-w-0 flex-1">{nameOf(agent)}</span>
                        <select className="input w-auto py-1" disabled={locked} value={manager} onChange={(e) => save({ agents: { [agent]: e.target.value } })}>{d.order.map((n) => <option key={n} value={n}>{n}</option>)}</select>
                      </label>
                    </li>
                  ))}
                </ul>
              </Part>
            </>
          )}
        </Resource>
      </div>
    </Overlay>
  );
}

const Part = ({ title, hint, children }) => (
  <section>
    <h3 className="text-[13px] font-medium text-slate-200">{title}</h3>
    {hint && <p className="mb-2 mt-0.5 text-[12px] text-slate-500">{hint}</p>}
    {children}
  </section>
);

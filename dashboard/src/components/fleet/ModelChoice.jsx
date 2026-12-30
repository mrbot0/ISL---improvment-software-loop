import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { Choices, Note, SaveButton } from '../rules/parts.jsx';
import { sameModel } from './modelWords.js';

const has = (list, id) => list.some((x) => sameModel(x, id));
const sameList = (a, b) => a.length === b.length && a.every((id) => has(b, id));

/** What was chosen so far for these agents. Nothing, when it is not the same for all of them. */
function chosenFor(rows) {
  const of = (r) => ({ way: r.way ?? (r.pinned ? 'fixed' : 'manager'), models: r.pinned ? [r.pinned] : r.allowed ?? [] });
  const first = of(rows[0]);
  return rows.every((r) => of(r).way === first.way && sameList(of(r).models, first.models)) ? first : { way: null, models: [] };
}

/** Which models one agent, or many together, may use: any, only some, or always the same. */
export default function ModelChoice({ rows, models, trades = [], toast, onSaved }) {
  const now = chosenFor(rows);
  const [way, setWay] = useState(now.way);
  const [picked, setPicked] = useState(now.models);
  const [busy, setBusy] = useState(false);
  const one = way === 'fixed';
  const reads = trades.length > 0 && trades.every((t) => t !== 'writes');
  const writes = trades.every((t) => t === 'writes');

  const turnTo = (next) => { setWay(next); if (next === 'fixed') setPicked((p) => p.slice(0, 1)); };
  const press = (id) => setPicked((p) => (one ? [id] : has(p, id) ? p.filter((x) => !sameModel(x, id)) : [...p, id]));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.chooseModels({ agents: rows.map((r) => r.agent), way, models: way === 'manager' ? [] : picked });
      invalidateResource('model-assignments');
      onSaved?.();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const listed = [...models, ...picked.filter((id) => !models.some((m) => sameModel(m.id, id))).map((id) => ({ id, gone: true }))];
  const away = way !== 'manager' && listed.some((m) => m.remote && has(picked, m.id));
  const dirty = way !== now.way || (way !== 'manager' && !sameList(picked, now.models));
  return (
    <form onSubmit={save} className="space-y-3">
      <Choices legend={tr('Which models it may use')} value={way} disabled={busy} onChange={turnTo} options={[
        { value: 'manager', label: tr('Any model'), hint: reads ? tr('The one for the review, or another when that one wrote the change.') : writes ? tr('Its manager chooses, from how its changes went.') : tr('The choice stays automatic.') },
        { value: 'among', label: tr('Only some models'), hint: tr('The choice stays automatic, but only among the ones you tick.') },
        { value: 'fixed', label: tr('Always the same model'), hint: tr('Nobody changes it, also after a mistake.') },
      ]} />
      {(way === 'among' || one) && (listed.length ? (
        <fieldset disabled={busy} className="rounded-lg border border-ink-800">
          <legend className="sr-only">{one ? tr('The model') : tr('The models')}</legend>
          <ul className="max-h-72 divide-y divide-ink-800 overflow-y-auto">
            {listed.map((m) => (
              <li key={m.id}>
                <label className={`flex items-start gap-3 px-3 py-2 text-body ${m.pickable === false ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-ink-800/40'}`}>
                  <input type={one ? 'radio' : 'checkbox'} name="model" className="mt-0.5 accent-pick" checked={has(picked, m.id)} disabled={m.pickable === false} onChange={() => press(m.id)} />
                  <span className="min-w-0 flex-1">
                    <span className={`block break-all font-mono ${m.pickable === false ? 'text-slate-500' : 'text-slate-200'}`}>{m.id}</span>
                    <span className={`text-note ${m.gone ? 'text-warn' : 'text-slate-500'}`}>{about(m)}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : <Note tone="warn">{tr('No model server is answering, so there is nothing to choose from.')}</Note>)}
      {away && <Note tone="warn">{tr('One of these runs elsewhere: what the agent reads leaves this machine, if the rules on outside services allow it.')}</Note>}
      <div className="flex flex-wrap justify-end gap-2"><SaveButton busy={busy} dirty={dirty} about={rows.length === 1 ? `agent:${rows[0].agent}` : undefined} parts={['model']} disabled={way !== 'manager' && !picked.length} /></div>
    </form>
  );
}

function about(m) {
  if (m.gone) return tr('not installed any more');
  if (m.pickable === false) return tr('It cannot use tools, so an agent cannot work with it.');
  return [
    m.remote && tr('runs elsewhere'), m.paramsB && tr('{n} billion parameters', { n: m.paramsB }), m.sizeGB && `${m.sizeGB} GB`,
    !m.usable && !m.remote && tr('taken only if you choose it: too small, or too big for this machine'),
  ].filter(Boolean).join(' · ');
}

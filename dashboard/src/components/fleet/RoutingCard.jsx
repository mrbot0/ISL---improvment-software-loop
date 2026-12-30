import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource, useWhenChanged } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import Switch from './Switch.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Edits from '../Edits.jsx';

/** The conditions, with the limits the server enforces. `scale` is the unit people read. */
const LIMITS = [
  { key: 'maxFiles', label: 'Files to change, at most', min: 1, max: 20 },
  { key: 'maxSteps', label: 'Steps in its plan, at most', min: 1, max: 50 },
  { key: 'maxTargetBytes', label: 'Size of those files, at most (KB)', min: 1, max: 9765, scale: 1024 },
  { key: 'minParamsB', label: 'Smallest model allowed (billions of parameters)', min: 0.5, max: 1000, step: 0.5 },
  { key: 'minSavingRatio', label: 'Size of the smaller model, at most (% of the usual one)', min: 10, max: 100, scale: 0.01 },
];
const show = ({ key, scale = 1 }, config) => String(Math.round((config[key] / scale) * 10) / 10);
const formOf = (config) => ({ ...Object.fromEntries(LIMITS.map((l) => [l.key, show(l, config)])), agents: [...config.agents].sort() });

/** When a task is simple enough for a smaller model. */
export default function RoutingCard({ agents = [], models = [], toast }) {
  const res = useResource('model-routing', () => api.modelRouting());
  return (
    <Resource {...res} rows={3} isEmpty={(d) => !d?.config} empty={tr('These settings could not be read, so every task uses the usual model.')}>
      {(d) => <Routing config={d.config} agents={agents} models={models} toast={toast} />}
    </Resource>
  );
}

function Routing({ config, agents, models, toast }) {
  const saved = JSON.stringify(formOf(config));
  const [form, setForm] = useState(() => JSON.parse(saved));
  const [busy, setBusy] = useState(false);
  useWhenChanged(saved, () => setForm(JSON.parse(saved)));
  const dirty = JSON.stringify(form) !== saved;
  const nameOf = (id) => agents.find((a) => a.id === id)?.name || id;
  // An agent in the list that is no longer in the project must stay visible, or it could not be removed.
  const choices = [...new Set([...agents.map((a) => a.id), ...config.agents])];
  const usable = models.filter((m) => m.usable && !m.remote && m.paramsB);

  const send = async (body, done) => {
    setBusy(true);
    try {
      await api.setModelRouting(body);
      invalidateResource('model-routing');
      toast?.(done, { type: 'success' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const save = (e) => {
    e.preventDefault();
    // On and off is not sent with the limits: saving a number must not turn the whole thing back on.
    const numbers = LIMITS.filter((l) => form[l.key] !== '').map((l) => [l.key, Number(form[l.key]) * (l.scale || 1)]);
    send({ ...Object.fromEntries(numbers), agents: form.agents }, tr('Saved'));
  };
  const toggleAgent = (id) => setForm((f) => ({ ...f, agents: (f.agents.includes(id) ? f.agents.filter((x) => x !== id) : [...f.agents, id]).sort() }));

  return (
    <section className="card p-4">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h3 className="text-lead font-medium text-slate-200">{tr('Small tasks on smaller models')}</h3>
          <p className="mt-0.5 text-body leading-relaxed text-slate-500">{tr('A simple change does not need the largest model: a smaller one is faster. Planning, review and security always keep the usual model.')}</p>
        </div>
        <Switch checked={config.enabled} disabled={busy || !config.readable} label={tr('Small tasks on smaller models')} onChange={(enabled) => send({ enabled }, enabled ? tr('Simple tasks can now use a smaller model') : tr('Every task now uses the usual model'))} />
      </div>

      {!config.readable && <p role="alert" className="mt-3 text-body text-warn">{tr('These settings could not be read, so every task uses the usual model.')} {say(config.reason)}</p>}
      {config.from === 'env' && <p className="mt-3 text-body text-slate-400">{tr('On or off is decided by ISL_MODEL_ROUTING, a variable of the server. The switch here takes over from it.')}</p>}
      {config.enabled && models.length > 0 && usable.length < 2 && <p className="mt-3 text-body text-slate-400">{tr('Only one suitable model is installed, so for now there is no smaller one to use.')}</p>}

      <details className="mt-3 text-body">
        <summary className="cursor-pointer text-slate-400">{tr('When a task counts as simple')}</summary>
        <form onSubmit={save} className="mt-3 space-y-4">
          <p className="text-slate-500">{tr('All of these must be true. If one is not, the task keeps the usual model.')}</p>
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {LIMITS.map((l) => (
              <label key={l.key} className="flex items-center justify-between gap-3 text-slate-300">
                {tr(l.label)}
                <input type="number" min={l.min} max={l.max} step={l.step || 1} required value={form[l.key]} onChange={(e) => setForm((f) => ({ ...f, [l.key]: e.target.value }))} className="input w-24 shrink-0 py-1 text-right text-body tabular-nums" />
              </label>
            ))}
          </div>
          <fieldset>
            <legend className="mb-1.5 text-slate-300">{tr('Only for the tasks of these agents')}</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {choices.map((id) => (
                <label key={id} className="flex items-center gap-2 text-slate-400">
                  <input type="checkbox" className="h-3.5 w-3.5 accent-pick" checked={form.agents.includes(id)} onChange={() => toggleAgent(id)} /> {nameOf(id)}
                </label>
              ))}
            </div>
            {!form.agents.length && <p className="mt-1.5 text-warn">{tr('With no agent chosen, no task ever uses a smaller model.')}</p>}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary" disabled={busy || !dirty}>{tr('Save')}</button>
            <Edits dirty={dirty} about="rules:models" parts={['enabled', 'minParamsB', 'minSavingRatio', 'maxFiles', 'maxSteps', 'maxTargetBytes', 'agents']} onUndo={() => setForm(JSON.parse(saved))} />
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => send({ reset: true }, tr('Back to the recommended values'))}>{tr('Use the recommended values')}</button>
          </div>
        </form>
      </details>
    </section>
  );
}

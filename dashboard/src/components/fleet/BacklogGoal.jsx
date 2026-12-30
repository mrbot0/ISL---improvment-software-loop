import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import Edits from '../Edits.jsx';

const MEASURE = { coverage: 'code covered by tests', health: 'health of the project', passRate: 'changes that pass the checks', compliance: 'good practices followed', backlog: 'entries left in the backlog' };

function Progress({ p }) {
  const unit = p.unit === '%' ? '%' : '';
  return (
    <div className="mt-1.5 max-w-md">
      <div role="progressbar" aria-label={tr('Objective')} aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-ink-800"><div className={`h-full rounded-full ${p.reached ? 'bg-good' : 'bg-good'}`} style={{ width: `${p.pct}%` }} /></div>
      <p className="mt-1 text-note text-slate-500">
        {tr(MEASURE[p.measure])}: {p.now == null ? tr('never measured so far') : p.reached ? tr('reached, it is at {now}', { now: `${p.now}${unit}` }) : tr('from {start} to {target}, now {now}', { start: `${p.start ?? '—'}${unit}`, target: `${p.target}${unit}`, now: `${p.now}${unit}` })}
      </p>
    </div>
  );
}

/** One objective above the whole backlog: the entries that serve it are picked first. */
export default function BacklogGoal({ areas, toast }) {
  const { data: goal, error } = useResource('goal', () => api.goal(), { interval: SAFETY_NET_MS });
  const [draft, setDraft] = useState(null); // null: not being edited
  const [busy, setBusy] = useState(false);

  const save = async (text) => {
    setBusy(true);
    try {
      await api.setGoal(text.trim(), draft?.area || '', { measure: draft?.measure || '', target: draft?.target ?? '' });
      invalidateResource('goal');
      setDraft(null);
      toast?.(text.trim() ? tr('Objective saved: the next plans aim for it') : tr('Objective removed'), { type: 'success' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p role="alert" className="text-body text-warn">{tr('The objective could not be read: {why}', { why: error.message })}</p>;
  if (!draft) {
    return (
      <section className="card flex flex-wrap items-center gap-3 px-4 py-3">
        <span className={goal?.text ? 'text-white' : 'text-slate-500'}><Icon name="target" /></span>
        <div className="min-w-0 flex-1 basis-60 text-body">
          <h3 className="text-lead font-medium text-slate-200">{tr('Objective')}</h3>
          <p className={`break-words ${goal?.text ? 'text-slate-300' : 'text-slate-500'}`}>
            {goal?.text || tr('None. The agents follow the priorities below.')}
            {goal?.text && goal.area && <span className="text-slate-500"> · {goal.area}</span>}
          </p>
          {goal?.progress && <Progress p={goal.progress} />}
        </div>
        <button type="button" className="btn-ghost" disabled={!goal} onClick={() => setDraft({ text: goal.text || '', area: goal.area || '', measure: goal.measure || '', target: goal.target ?? '' })}>{goal?.text ? tr('Change the objective') : tr('Set an objective')}</button>
      </section>
    );
  }

  const measure = goal?.measures?.find((m) => m.key === draft.measure);
  // The area chosen before stays on offer, even when the project no longer has it.
  const choices = [...new Set([...(goal?.areas ?? areas), draft.area].filter(Boolean))];
  return (
    <form className="card space-y-3 px-4 py-3" onSubmit={(e) => { e.preventDefault(); save(draft.text); }}>
      <label className="block text-body text-slate-400">
        {tr('What should the next runs achieve?')}
        <input autoFocus className="input mt-1" maxLength={400} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} placeholder={tr('For example: make the pages open faster')} />
      </label>
      <div className="flex flex-wrap items-end gap-2">
        {choices.length > 0 && (
          <label className="text-body text-slate-400">
            {tr('Mostly in')}
            <select className="input mt-1 w-auto py-1.5" value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })}>
              <option value="">{tr('the whole project')}</option>
              {choices.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        )}
        {goal?.measures?.length > 0 && (
          <label className="text-body text-slate-400">
            {tr('Measured by')}
            <select className="input mt-1 w-auto py-1.5" value={draft.measure} onChange={(e) => setDraft({ ...draft, measure: e.target.value })}>
              <option value="">{tr('nothing')}</option>
              {goal.measures.map((m) => <option key={m.key} value={m.key}>{tr(MEASURE[m.key])}</option>)}
            </select>
          </label>
        )}
        {measure && (
          <label className="text-body text-slate-400">
            {tr('To reach')}
            <span className="mt-1 flex items-center gap-2"><input required type="number" step="any" min="0" className="input w-24 py-1.5 tabular-nums" value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} /> {measure.now == null ? tr('never measured so far') : tr('now {now}', { now: `${measure.now}${measure.unit === '%' ? '%' : ''}` })}</span>
          </label>
        )}
        <div className="flex-1" />
        {goal?.text && <button type="button" className="btn-ghost" disabled={busy} onClick={() => save('')}>{tr('Remove the objective')}</button>}
        <button type="button" className="btn-ghost" onClick={() => setDraft(null)}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || !draft.text.trim()}>{tr('Save')}</button>
        <Edits about="rules:goal" />
      </div>
    </form>
  );
}

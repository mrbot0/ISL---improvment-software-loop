import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';

/** The areas the server can link an objective to. Offered only when the project really has them. */
const LINKABLE = ['backend', 'frontend', 'services', 'infra'];

/** One objective above the whole backlog: the entries that serve it are picked first. */
export default function BacklogGoal({ areas, toast }) {
  const { data: goal, error } = useResource('goal', () => api.goal(), { interval: SAFETY_NET_MS });
  const [draft, setDraft] = useState(null); // null: not being edited
  const [busy, setBusy] = useState(false);

  const save = async (text) => {
    setBusy(true);
    try {
      await api.setGoal(text.trim(), draft?.area || '');
      invalidateResource('goal');
      setDraft(null);
      toast?.(text.trim() ? tr('Objective saved: the next plans aim for it') : tr('Objective removed'), { type: 'success' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p role="alert" className="text-[12px] text-amber-300">{tr('The objective could not be read: {why}', { why: error.message })}</p>;
  if (!draft) {
    return (
      <section className="card flex flex-wrap items-center gap-3 px-4 py-3">
        <span className={goal?.text ? 'text-brand-light' : 'text-slate-500'}><Icon name="target" /></span>
        <div className="min-w-0 flex-1 basis-60 text-[12px]">
          <h3 className="text-[13px] font-medium text-slate-200">{tr('Objective')}</h3>
          <p className={`break-words ${goal?.text ? 'text-slate-300' : 'text-slate-500'}`}>
            {goal?.text || tr('None. The agents follow the priorities below.')}
            {goal?.text && goal.area && <span className="text-slate-500"> · {goal.area}</span>}
          </p>
        </div>
        <button type="button" className="btn-ghost" disabled={!goal} onClick={() => setDraft({ text: goal.text || '', area: goal.area || '' })}>{goal?.text ? tr('Change the objective') : tr('Set an objective')}</button>
      </section>
    );
  }

  const choices = LINKABLE.filter((a) => areas.includes(a) || a === draft.area);
  return (
    <form className="card space-y-3 px-4 py-3" onSubmit={(e) => { e.preventDefault(); save(draft.text); }}>
      <label className="block text-[12px] text-slate-400">
        {tr('What should the next runs achieve?')}
        <input autoFocus className="input mt-1" maxLength={400} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} placeholder={tr('For example: make the pages open faster')} />
      </label>
      <div className="flex flex-wrap items-end gap-2">
        {choices.length > 0 && (
          <label className="text-[12px] text-slate-400">
            {tr('Mostly in')}
            <select className="input mt-1 w-auto py-1.5" value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })}>
              <option value="">{tr('the whole project')}</option>
              {choices.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        )}
        <div className="flex-1" />
        {goal?.text && <button type="button" className="btn-ghost" disabled={busy} onClick={() => save('')}>{tr('Remove the objective')}</button>}
        <button type="button" className="btn-ghost" onClick={() => setDraft(null)}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || !draft.text.trim()}>{tr('Save')}</button>
      </div>
    </form>
  );
}

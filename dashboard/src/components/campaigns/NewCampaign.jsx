import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { useAction } from '../rules/hooks.js';
import { Check, Choices, Field } from '../rules/parts.jsx';
import { Spinner } from '../ui.jsx';

/** What has to be done, where, and whether the projects are tied to each other. */
export default function NewCampaign({ projects, toast, onClose }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [chosen, setChosen] = useState({}); // project → what is to be done there in particular
  const [together, setTogether] = useState(false);
  const [inTurn, setInTurn] = useState(false);
  const [busy, act] = useAction(toast);
  const parts = projects.filter((p) => chosen[p.id] != null); // the order of the list is the order of the work
  const pick = (id, on) => setChosen(({ [id]: before, ...rest }) => (on ? { ...rest, [id]: before ?? '' } : rest));
  const start = async (e) => {
    e.preventDefault();
    const made = await act(() => api.startCampaign({ title, description, together: together && parts.length > 1, inTurn: together || inTurn, parts: parts.map((p) => ({ projectId: p.id, text: chosen[p.id] })) }), tr('The campaign has begun'));
    if (made) { invalidateResource('campaigns'); onClose(); }
  };
  return (
    <form className="card space-y-4 p-4" onSubmit={start} aria-label={tr('New campaign')}>
      <Field label={tr('What has to be done, in a few words')}>
        <input className="input" required minLength={4} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={tr('What the agents should know')} hint={tr('The same for every project: why it is needed, how it must be when it is done, what must not change.')}>
        <textarea className="input" rows={4} maxLength={6000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="mb-1 flex w-full flex-wrap items-center gap-3 text-[11px] font-medium text-slate-400">
          {tr('In which projects')}
          <button type="button" className="underline" onClick={() => setChosen(parts.length === projects.length ? {} : Object.fromEntries(projects.map((p) => [p.id, chosen[p.id] ?? ''])))}>{parts.length === projects.length ? tr('None') : tr('All of them')}</button>
        </legend>
        {projects.map((p) => (
          <div key={p.id} className="rounded-lg border border-ink-800 px-3 py-2">
            <Check label={p.name} checked={chosen[p.id] != null} onChange={(on) => pick(p.id, on)} />
            {chosen[p.id] != null && (
              <textarea className="input mt-2" rows={2} maxLength={2000} aria-label={tr('What is to be done in {name} in particular', { name: p.name })} placeholder={tr('What is to be done here in particular, if there is something')} value={chosen[p.id]} onChange={(e) => setChosen((c) => ({ ...c, [p.id]: e.target.value }))} />
            )}
          </div>
        ))}
      </fieldset>
      <Choices legend={tr('How the projects depend on each other')} value={together ? 'yes' : 'no'} onChange={(v) => setTogether(v === 'yes')} options={[
        { value: 'no', label: tr('Each on its own'), hint: tr('The same work everywhere. A project that is ready can be released without waiting for the others.') },
        { value: 'yes', label: tr('One change made together'), hint: tr('Each project is told what the one before it did, and they are released all or none. Choose at least two.') },
      ]} />
      {!together && <Check label={tr('One project after the other')} hint={tr('In the order of the list: if one does not succeed, the next ones do not begin.')} checked={inTurn} onChange={setInTurn} />}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primary" disabled={busy || title.trim().length < 4 || parts.length < (together ? 2 : 1)}>{busy && <Spinner />}{parts.length > 1 ? tr('Start in {n} projects', { n: parts.length }) : tr('Start')}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
      </div>
    </form>
  );
}

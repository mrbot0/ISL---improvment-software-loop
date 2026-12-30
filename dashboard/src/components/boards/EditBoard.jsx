import { useState } from 'react';
import Icon from '../Icon.jsx';
import ShareWith from '../ShareWith.jsx';
import { Field, SaveButton } from '../rules/parts.jsx';
import { t as tr } from '../../i18n.js';
import { PANELS, panelOf } from './panels.jsx';

/** What a new one starts with: something to look at, to be changed. */
export const FIRST = { name: '', panels: ['figures', 'health', 'runs', 'needs-you', 'landed'].map((id) => ({ id, wide: !!panelOf(id)?.wide })), shared: { everyone: false, roles: [], groups: [] } };

const swap = (list, i, by) => { const next = [...list]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next; };

/** Name, panels in their order, and who else sees it. */
export default function EditBoard({ start, mayShareWith, busy, onSave, onClose }) {
  const [name, setName] = useState(start.name);
  const [panels, setPanels] = useState(start.panels.filter((p) => panelOf(p.id)));
  const [shared, setShared] = useState(start.shared);
  const rest = PANELS.filter((p) => !panels.some((q) => q.id === p.id));

  return (
    <form className="card-main space-y-4 p-4" aria-label={start.id ? tr('Change the dashboard') : tr('New dashboard')} onSubmit={(e) => { e.preventDefault(); if (name.trim() && panels.length) onSave({ name: name.trim(), panels, shared: { everyone: shared.everyone, roles: shared.roles, groups: shared.groups } }); }}>
      <Field label={tr('Name')}><input autoFocus required maxLength={80} className="input max-w-md" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('For example: Monday meeting')} /></Field>

      <div className="grid gap-4 lg:grid-cols-2">
        <fieldset className="min-w-0">
          <legend className="text-body font-medium text-slate-300">{tr('On the dashboard')}</legend>
          {!panels.length && <p className="mt-2 text-body text-warn">{tr('Choose at least one panel.')}</p>}
          <ol className="mt-2 divide-y divide-ink-800">
            {panels.map((p, i) => {
              const title = tr(panelOf(p.id).title);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-1.5 text-body">
                  <span className="min-w-0 flex-1 basis-40 break-words text-slate-200">{title}</span>
                  <label className="flex items-center gap-2 text-note text-slate-400"><input type="checkbox" className="accent-pick" checked={p.wide} onChange={(e) => setPanels(panels.map((q) => (q === p ? { ...q, wide: e.target.checked } : q)))} aria-label={tr('{title}: as wide as the page', { title })} /> {tr('wide')}</label>
                  <button type="button" className="btn-ghost h-8 px-2" disabled={i === 0} onClick={() => setPanels(swap(panels, i, -1))} aria-label={tr('Move "{title}" up', { title })}><Icon name="up" /></button>
                  <button type="button" className="btn-ghost h-8 px-2" disabled={i === panels.length - 1} onClick={() => setPanels(swap(panels, i, 1))} aria-label={tr('Move "{title}" down', { title })}><Icon name="down" /></button>
                  <button type="button" className="btn-ghost h-8 px-2" onClick={() => setPanels(panels.filter((q) => q !== p))} aria-label={tr('Take away "{title}"', { title })}><Icon name="x" /></button>
                </li>
              );
            })}
          </ol>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="text-body font-medium text-slate-300">{tr('What can be added')}</legend>
          {!rest.length && <p className="mt-2 text-body text-slate-500">{tr('They are all there.')}</p>}
          <ul className="mt-2 divide-y divide-ink-800">
            {rest.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-1.5 text-body">
                <span className="min-w-0 flex-1 text-slate-200">{tr(p.title)}<span className="block text-note text-slate-500">{tr(p.hint)}</span></span>
                <button type="button" className="btn-ghost h-8 px-2" onClick={() => setPanels([...panels, { id: p.id, wide: !!p.wide }])} aria-label={tr('Add "{title}"', { title: tr(p.title) })}><Icon name="plus" /></button>
              </li>
            ))}
          </ul>
        </fieldset>
      </div>

      <ShareWith className="border-t border-ink-800 pt-4" shared={shared} mayShareWith={mayShareWith} onChange={setShared} hint={tr('Others see the panels and not your figures: each panel shows what whoever looks may see. Only you can change it, and they can make a copy.')} />

      <div className="flex gap-2">
        <SaveButton busy={busy} dirty={!!name.trim() && panels.length > 0} />
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
      </div>
    </form>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import Dialog from '../Dialog.jsx';
import { Resource } from '../Resource.jsx';
import { useAction } from '../rules/hooks.js';

/** Whose one of the things that wait is. A change to approve goes only to who can decide on it: the server says who. */
export default function GiveItem({ item, title, user, toast, onClose }) {
  const res = useResource(`inbox-people:${item.id}`, () => api.inboxPeople(item.id));
  const [to, setTo] = useState(item.forUser || '');
  const [note, setNote] = useState('');
  const [busy, act] = useAction(toast);
  const isReview = item.kind === 'review'; // its rules have no word to add
  const give = async (e, person) => {
    e.preventDefault();
    const name = res.data.people.find((p) => p.id === person)?.name;
    if (!await act(() => api.giveItem(item.id, { to: person || null, ...(!isReview && note.trim() && { note: note.trim() }) }), person ? tr('Given to {name}', { name }) : tr('It belongs to nobody in particular now'))) return;
    invalidateResource('inbox');
    onClose();
  };
  return (
    <Dialog wide title={tr('Who looks after it?')} message={title} onClose={onClose}>
      <Resource {...res} rows={2} isEmpty={(d) => !d?.people.length} emptyTitle={tr('There is nobody to give it to')} emptyHint={tr('Nobody else has a role in this project that allows it.')}>
        {({ people }) => (
          <form className="mt-3 space-y-3" onSubmit={(e) => give(e, to)}>
            <label className="block text-body text-slate-400">{tr('Person')}
              <select data-autofocus required className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="" disabled>{tr('Choose a person')}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.id === user?.id ? tr('{name} (you)', { name: p.name }) : p.name}</option>)}
              </select>
            </label>
            {!isReview && (
              <label className="block text-body text-slate-400">{tr('A word for them (optional)')}
                <input className="input mt-1" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {item.forUser && <button type="button" className="btn-ghost mr-auto" disabled={busy} onClick={(e) => give(e, '')}>{tr('Nobody in particular')}</button>}
              <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
              <button type="submit" className="btn-primary" disabled={busy || !to || (to === item.forUser && !note.trim())}>{tr('Give it')}</button>
            </div>
          </form>
        )}
      </Resource>
    </Dialog>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { pageOf } from '../../pages.js';
import { roleName } from '../../rights.js';
import Dialog from '../Dialog.jsx';
import { useAction } from '../rules/hooks.js';

/** How a page is called in the menu. */
/** "Codebase, Files": the name of a tab alone says too little away from its page. */
export function pageName(id) {
  const page = pageOf(id);
  const tab = page?.tabs.find((t) => t.id === id);
  return !tab ? id : tab.label === page.label ? tr(tab.label) : `${tr(page.label)}, ${tr(tab.label)}`;
}

/**
 * Yes or no to somebody who asks to open a page. No role is chosen beforehand: each says what it takes away, because a
 * person has one role in a project and the new one takes the place of theirs.
 */
export default function AnswerAccess({ request, why, toast, onNavigate, onClose }) {
  const { page, need, person, roles } = request;
  const [role, setRole] = useState('');
  const [until, setUntil] = useState('');
  const [said, setSaid] = useState('');
  const [busy, act] = useAction(toast);
  const forAdmins = need === 'admin';
  const answer = async (body, done) => {
    if (!await act(() => api.answerAccess(request.id, { answer: said.trim(), ...body }), done)) return;
    for (const key of ['inbox', 'governance-roles', 'projects']) invalidateResource(key);
    onClose();
  };
  return (
    <Dialog wide title={tr('{name} asks to open {page}', { name: person.name, page: pageName(page) })} message={why} onClose={onClose}>
      <form className="mt-3 space-y-3 text-body" onSubmit={(e) => { e.preventDefault(); answer({ role, ...(until && { until }) }, tr('{name} can open it now', { name: person.name })); }}>
        {forAdmins ? <p className="leading-relaxed text-slate-400">{tr('This page is only for who looks after ISL. It is opened from the account of this person, among the people: once they are an administrator, this request ends by itself.')}</p>
          : !roles.length ? <p className="text-warn">{tr('None of the roles you can give opens this page.')}</p> : (
            <>
              <fieldset className="space-y-2">
                <legend className="text-slate-400">{tr('Which role should they have in this project?')}</legend>
                {roles.map((r) => (
                  <label key={r.id} className="flex items-start gap-2 text-slate-200">
                    <input type="radio" name="role" className="accent-pick mt-1" checked={role === r.id} onChange={() => setRole(r.id)} />
                    <span>{roleName(r.id, r.name)}
                      <span className={`block text-note ${r.loses ? 'text-warn' : 'text-slate-500'}`}>{!r.loses ? tr('It takes nothing away from them') : r.loses === 1 ? tr('It takes away 1 thing they can do now') : tr('It takes away {n} things they can do now', { n: r.loses })}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <label className="block text-slate-400">{tr('Until (optional)')}
                <input type="date" className="input mt-1 block w-auto" value={until} onChange={(e) => setUntil(e.target.value)} />
              </label>
            </>
          )}
        <label className="block text-slate-400">{tr('A word for them (optional)')}
          <input className="input mt-1" maxLength={500} value={said} onChange={(e) => setSaid(e.target.value)} />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
          <button type="button" className="btn-danger" disabled={busy} onClick={() => answer({ role: null }, tr('Your answer was sent'))}>{tr('Refuse')}</button>
          {forAdmins ? <button type="button" className="btn-primary" onClick={() => { onClose(); onNavigate('admin?show=users'); }}>{tr('Go to the people')}</button>
            : roles.length > 0 && <button type="submit" className="btn-primary" disabled={busy || !role}>{tr('Give this role')}</button>}
        </div>
      </form>
    </Dialog>
  );
}

import { useState } from 'react';
import { t as tr } from '../i18n.js';
import { roleName } from '../rights.js';
import { Field } from './rules/parts.jsx';
import { day as dayOf, dayText } from '../dates.js';
import Pick from './Pick.jsx';

export const untilWords = (ts) => tr('until {when}', { when: dayOf(ts) });

/**
 * A role and, for who is only passing through, the last day it is good for. With `usual`, the choice of having none of
 * their own is first in the list, and is sent as null.
 */
export default function RoleUntil({ roles, value = '', until = null, usual = null, busy, label, onSave, onCancel, children }) {
  const [role, setRole] = useState(value);
  const [day, setDay] = useState(until ? dayText(until) : '');
  const ready = usual ? role !== value || (role && day !== (until ? dayText(until) : '')) : role;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); onSave(role || null, role && day ? day : null); }}>
      {children}
      <Field label={tr('Role')} className="min-w-0 flex-1 basis-44">
        <Pick className="input" value={role} onChange={setRole} placeholder={tr('Choose a role')} options={[...(usual ? [{ value: '', label: usual }] : []), ...roles.map((r) => ({ value: r.id, label: roleName(r.id, r.name) }))]} />
      </Field>
      <Field label={tr('Until (optional)')} className="min-w-0 basis-40">
        <input type="date" className="input" min={dayText(Date.now())} value={role ? day : ''} disabled={!role} onChange={(e) => setDay(e.target.value)} />
      </Field>
      <button type="submit" className="btn-primary" disabled={busy || !ready}>{label}</button>
      {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>}
      {role && day && <p className="basis-full text-note text-slate-500">{tr('After that day the usual role is back, also when it allows more.')}</p>}
    </form>
  );
}

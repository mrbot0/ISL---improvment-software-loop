import { useState } from 'react';
import { getLocale, t as tr } from '../i18n.js';
import { roleName } from '../rights.js';
import { Field } from './rules/parts.jsx';

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const untilWords = (ts) => tr('until {when}', { when: new Date(ts).toLocaleDateString(getLocale(), { dateStyle: 'medium' }) });

/**
 * A role and, for who is only passing through, the last day it is good for. With `usual`, the choice of having none of
 * their own is first in the list, and is sent as null.
 */
export default function RoleUntil({ roles, value = '', until = null, usual = null, busy, label, onSave, onCancel, children }) {
  const [role, setRole] = useState(value);
  const [day, setDay] = useState(until ? dayOf(until) : '');
  const ready = usual ? role !== value || (role && day !== (until ? dayOf(until) : '')) : role;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); onSave(role || null, role && day ? day : null); }}>
      {children}
      <Field label={tr('Role')} className="min-w-0 flex-1 basis-44">
        <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
          {usual ? <option value="">{usual}</option> : <option value="" disabled>{tr('Choose a role')}</option>}
          {roles.map((r) => <option key={r.id} value={r.id}>{roleName(r.id, r.name)}</option>)}
        </select>
      </Field>
      <Field label={tr('Until (optional)')} className="min-w-0 basis-40">
        <input type="date" className="input" min={dayOf(Date.now())} value={role ? day : ''} disabled={!role} onChange={(e) => setDay(e.target.value)} />
      </Field>
      <button type="submit" className="btn-primary" disabled={busy || !ready}>{label}</button>
      {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>}
      {role && day && <p className="basis-full text-[11px] text-slate-500">{tr('After that day the usual role is back, also when it allows more.')}</p>}
    </form>
  );
}

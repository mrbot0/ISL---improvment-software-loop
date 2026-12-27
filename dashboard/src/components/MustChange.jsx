import { useState } from 'react';
import { api } from '../api.js';
import { t as tr } from '../i18n.js';
import { Logo } from './Logo.jsx';
import { Field, Note } from './rules/parts.jsx';
import { Spinner } from './ui.jsx';

/** The whole page, for whose password is older than the company allows: nothing else opens before it is changed. */
export default function MustChange({ user, onDone, onLogout }) {
  const [v, setV] = useState({ current: '', next: '', repeat: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const send = async (e) => {
    e.preventDefault();
    if (v.next !== v.repeat) return setError(tr('The two passwords are different.'));
    setBusy(true);
    setError(null);
    try { await api.changePassword(v.current, v.next); await onDone(); } catch (err) { setError(err.message); setBusy(false); }
    return undefined;
  };
  return (
    <main className="grid min-h-screen place-items-center bg-ink-950 px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center"><Logo size={34} subtitle={tr('Improvement Software Loop')} /></div>
        <form onSubmit={send} className="card space-y-3 p-6">
          <h1 className="text-lg font-semibold text-white">{tr('Time for a new password')}</h1>
          <p className="text-[12px] leading-relaxed text-slate-400">{tr('The company asks everybody to change it now and then, and yours is older than that. The keys of your scripts stop working with the old one.')}</p>
          <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
          <Field label={tr('Current password')}><input type="password" className="input" required autoFocus autoComplete="current-password" value={v.current} onChange={set('current')} /></Field>
          <Field label={tr('New password')}><input type="password" className="input" required autoComplete="new-password" value={v.next} onChange={set('next')} /></Field>
          <Field label={tr('New password, again')}><input type="password" className="input" required autoComplete="new-password" value={v.repeat} onChange={set('repeat')} /></Field>
          {error && <Note tone="bad" role="alert">{error}</Note>}
          <button type="submit" className="btn-primary w-full justify-center py-2" disabled={busy}>{busy && <Spinner />} {tr('Change password')}</button>
        </form>
        <p className="mt-3 text-center text-[11px] text-slate-500">{user.email} · <button type="button" className="underline hover:text-slate-300" onClick={onLogout}>{tr('Sign out')}</button></p>
      </div>
    </main>
  );
}

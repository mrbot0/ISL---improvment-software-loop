import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { t as tr } from '../i18n.js';
import { onPasswordAgain } from '../passwordAgain.js';
import Dialog from './Dialog.jsx';
import { Field, Note } from './rules/parts.jsx';
import { Spinner } from './ui.jsx';

/** The box that asks for the password again, once for the whole application. */
export default function PasswordAgain({ username }) {
  const answer = useRef(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const stop = onPasswordAgain(() => new Promise((resolve) => { answer.current = resolve; setPassword(''); setError(null); setOpen(true); }));
    return () => { stop(); answer.current?.(false); };
  }, []);
  if (!open) return null;

  const close = (done) => { setOpen(false); setBusy(false); setPassword(''); answer.current?.(done); answer.current = null; };
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await api.confirmPassword(password); close(true); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Dialog title={tr('Is it still you?')} message={tr('This changes who may do what. Type your password again: for a quarter of an hour it is not asked any more.')} onClose={() => close(false)}>
      <form onSubmit={send} className="mt-3 space-y-3">
        <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
        <Field label={tr('Your password')}><input type="password" className="input" required data-autofocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <Note tone="bad" role="alert">{error}</Note>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => close(false)}>{tr('Cancel')}</button>
          <button type="submit" className="btn-primary" disabled={busy || !password}>{busy && <Spinner />} {tr('Go on')}</button>
        </div>
      </form>
    </Dialog>
  );
}

import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { t as tr } from '../i18n.js';
import { onPasswordAgain } from '../passwordAgain.js';
import Dialog from './Dialog.jsx';
import { Field, Note } from './rules/parts.jsx';
import { Spinner } from './ui.jsx';

/** The box that asks whether it is still them, once for the whole application. */
export default function PasswordAgain({ user }) {
  const answer = useRef(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const stop = onPasswordAgain(() => new Promise((resolve) => { answer.current = resolve; setOpen(true); }));
    return () => { stop(); answer.current?.(false); };
  }, []);
  if (!open) return null;

  const close = (done) => { setOpen(false); answer.current?.(done); answer.current = null; };
  // Who came in through the company has no password here to type.
  const Way = user.company ? ThroughTheCompany : WithThePassword;
  return (
    <Dialog
      asks title={tr('Is it still you?')}
      message={user.company ? tr('This changes who may do what. Show again that it is you: for a quarter of an hour it is not asked any more.') : tr('This changes who may do what. Type your password again: for a quarter of an hour it is not asked any more.')}
      onClose={() => close(false)}
    >
      <Way user={user} onDone={() => close(true)} onCancel={() => close(false)} />
    </Dialog>
  );
}

/** One field and its refusal, sent to be confirmed. */
function useConfirming(onDone) {
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = (what) => async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await api.confirmItIsMe({ [what]: what === 'code' ? value.trim() : value }); onDone(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return { value, setValue, error, busy, send };
}

function WithThePassword({ user, onDone, onCancel }) {
  const { value, setValue, error, busy, send } = useConfirming(onDone);
  return (
    <form onSubmit={send('password')} data-not-lost className="mt-3 space-y-3">
      <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
      <Field label={tr('Your password')}><input type="password" className="input" required data-autofocus autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
      {error && <Note tone="bad" role="alert">{error}</Note>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || !value}>{busy && <Spinner />} {tr('Go on')}</button>
      </div>
    </form>
  );
}

const EVERY = 1500;

/** In a small window: this page, and what was being written in it, stays where it is and waits. */
function ThroughTheCompany({ user, onDone, onCancel }) {
  const { value, setValue, error, busy, send } = useConfirming(onDone);
  const [waiting, setWaiting] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(async () => { if ((await api.proof().catch(() => null))?.fresh) { clearInterval(t); done.current(); } }, EVERY);
    return () => clearInterval(t);
  }, [waiting]);
  const again = () => {
    const opened = window.open('/api/auth/sso/start?again=1', 'isl-again', 'popup,width=520,height=720');
    setBlocked(!opened);
    setWaiting(!!opened);
  };
  return (
    <div className="mt-3 space-y-3">
      <button type="button" className="btn-primary w-full justify-center" data-autofocus onClick={again}>{tr('Sign in again with {name}', { name: user.company })}</button>
      {waiting && <p role="status" className="flex items-center gap-2 text-body text-slate-400"><Spinner /> {tr('Waiting for you in the other window…')}</p>}
      {blocked && <Note tone="warn" role="alert">{tr('The browser did not let the window open: allow it for this page and try again.')}</Note>}
      {user.secondFactor && (
        <form onSubmit={send('code')} data-not-lost className="space-y-3 border-t border-ink-800 pt-3">
          <Field label={tr('Or the code of your second factor')}><input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={12} placeholder="000000" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          {error && <Note tone="bad" role="alert">{error}</Note>}
          <div className="flex justify-end"><button type="submit" className="btn-ghost" disabled={busy || !value.trim()}>{busy && <Spinner />} {tr('Go on')}</button></div>
        </form>
      )}
      <div className="flex justify-end"><button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button></div>
    </div>
  );
}

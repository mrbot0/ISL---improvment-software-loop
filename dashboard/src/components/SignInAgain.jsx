import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { t as tr } from '../i18n.js';
import { onSignInAgain, signInAgain } from '../signInAgain.js';
import { letGo } from '../unsaved.js';
import { useAsked } from './Asks.jsx';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';
import { Field, Note } from './rules/parts.jsx';
import { Spinner } from './ui.jsx';

const EVERY = 1500;
const SOON = 10 * 60_000; // how long before the end it is said

/**
 * In again, over the page as it was. Until then the page is covered: whoever finds the computer reads nothing of it.
 * `onEnter` gets what the server says of who is in; `onLeave` gives the page up.
 */
export default function SignInAgain({ user, onEnter, onLeave }) {
  const [asked, close] = useAsked(onSignInAgain);
  if (!asked) return null;
  const soon = !!asked.what?.soon;
  const back = (said) => {
    // Somebody else at the same computer: nothing of what is on this page is theirs.
    if (said.user.id !== user.id) { letGo(); location.reload(); return; }
    onEnter(said);
    close(true);
  };
  const Way = user.company ? ThroughTheCompany : WithThePassword;
  return (
    <Dialog
      asks stay={!soon} cover={!soon} title={soon ? tr('Go on working') : tr('Your session has ended')}
      message={soon ? tr('Sign in again now, and the session starts over from here.') : tr('Sign in again to go on: the page is as you left it, with what you were writing.')}
      onClose={() => close(false)}
    >
      <Way user={user} onBack={back} />
      <div className="mt-3 border-t border-ink-800 pt-3 text-body">
        {soon ? <button type="button" className="btn-ghost" onClick={() => close(false)}>{tr('Not now')}</button>
          : <button type="button" className="text-slate-400 underline hover:text-slate-200" onClick={() => { letGo(); close(false); onLeave(); }}>{tr('Leave, and lose what is not saved')}</button>}
      </div>
    </Dialog>
  );
}

function WithThePassword({ user, onBack }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState(null); // null until the server asks for it
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { onBack(await api.login(user.email, password, code === null ? {} : { code: code.trim() })); } catch (err) {
      if (err.needsCode && code === null) setCode(''); else setError(err.message);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} data-not-lost className="mt-3 space-y-3">
      <Field label={tr('Email')}><input className="input" type="email" name="username" autoComplete="username" value={user.email} readOnly /></Field>
      <Field label={tr('Your password')}><input type="password" className="input" required data-autofocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      {code !== null && <Field label={tr('Code of your second factor')} hint={tr('Without the phone, use one of your recovery codes.')}><input className="input" required autoFocus autoComplete="one-time-code" placeholder="000000" maxLength={12} value={code} onChange={(e) => setCode(e.target.value)} /></Field>}
      {error && <Note tone="bad" role="alert">{error}</Note>}
      <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={busy || !password}>{busy && <Spinner />} {tr('Go on')}</button></div>
    </form>
  );
}

/** In a small window. This one asks the server now and then whether somebody has come in, and closes it. */
function ThroughTheCompany({ user, onBack }) {
  const [waiting, setWaiting] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const small = useRef(null);
  const done = useRef(onBack);
  done.current = onBack;
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(async () => {
      const said = await api.whoIsIn().catch(() => null);
      if (!said?.user || said.endsIn <= SOON) return; // the one that is about to end is still this one
      clearInterval(t);
      small.current?.close();
      done.current(said);
    }, EVERY);
    return () => clearInterval(t);
  }, [waiting]);
  const open = () => {
    small.current = window.open('/api/auth/sso/start', 'isl-again', 'popup,width=520,height=720');
    setBlocked(!small.current);
    setWaiting(!!small.current);
  };
  return (
    <div className="mt-3 space-y-3">
      <button type="button" className="btn-primary w-full justify-center" data-autofocus onClick={open}>{tr('Sign in again with {name}', { name: user.company })}</button>
      {waiting && <p role="status" className="flex items-center gap-2 text-body text-slate-400"><Spinner /> {tr('Waiting for you in the other window…')}</p>}
      {blocked && <Note tone="warn" role="alert">{tr('The browser did not let the window open: allow it for this page and try again.')}</Note>}
    </div>
  );
}

/**
 * At the top of the page, in the last minutes of a session. It does not begin at the end: a form takes time to finish.
 * `onLook` asks the server again: they may have signed in from another tab, which is the same session.
 */
export function SessionEnding({ endsAt, onLook }) {
  const [now, setNow] = useState(Date.now);
  const look = useRef(onLook);
  look.current = onLook;
  useEffect(() => {
    if (!endsAt) return undefined;
    const left = endsAt - Date.now();
    if (left > 0 && left <= SOON) look.current?.();
    // A browser does not wait more than 24 days, and a session can last longer: then it is asked again.
    const t = setTimeout(() => setNow(Date.now()), left > SOON ? Math.min(left - SOON + 50, 2 ** 31 - 1) : 15_000);
    return () => clearTimeout(t);
  }, [endsAt, now]);
  const left = endsAt - now;
  if (!endsAt || left > SOON || left <= 0) return null;
  const minutes = Math.ceil(left / 60_000);
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-warn bg-warn-soft px-5 py-1.5 text-body text-warn">
      <Icon name="clock" />
      <span className="min-w-0 flex-1 basis-60">{minutes === 1 ? tr('Your session ends in one minute. Then ISL asks who you are again, and what you were writing stays.') : tr('Your session ends in {n} minutes. Then ISL asks who you are again, and what you were writing stays.', { n: minutes })}</span>
      <button type="button" className="underline hover:text-white" onClick={() => signInAgain({ soon: true })}>{tr('Sign in again now')}</button>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { backWhereOneWas, forgetTheWord, goToTheCompany, signInWord, WORDS } from '../signInWord.js';
import { Spinner } from './ui.jsx';
import { PlaceLabel } from './Banners.jsx';
import { Logo } from './Logo.jsx';
import { t as tr, useLocale } from '../i18n.js';
import { Remedy } from './Failure.jsx';

const EMPTY = { email: '', password: '', repeat: '', code: '', inviteCode: '' };

/**
 * The way in: with the account of the company, when it is connected, or one question at a time: the password; the code
 * of the second factor, when the account has one; or, the first time, the invitation code together with the password one
 * chooses; an account that has a second factor already is asked for its code then too. Who comes back from the company with a second factor of ISL is asked for its code (`half`).
 */
export default function Login({ onLogin, onEntered }) {
  useLocale();
  const [came] = useState(signInWord);
  const [step, setStep] = useState(came === 'code' ? 'half' : 'password'); // password | code | invitation | half
  const [values, setValues] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => (WORDS[came] ? tr(WORDS[came]) : null));
  const [options, setOptions] = useState({ sso: null, passwords: { min: 8, mixed: false } });
  const [withPassword, setWithPassword] = useState(false); // asked for, where the company is the usual way
  useEffect(() => { forgetTheWord(); api.signInOptions().then(setOptions, () => { /* then a password is what there is */ }); }, []);
  const set = (name) => (e) => { const { value } = e.target; setValues((v) => ({ ...v, [name]: value })); };
  const go = (to) => { setStep(to); setError(null); setValues((v) => ({ ...v, code: '', ...(to === 'code' ? {} : { password: '', repeat: '', inviteCode: '' }) })); };

  const submit = async (e) => {
    e.preventDefault();
    if (step === 'invitation' && values.password !== values.repeat) return setError(tr('The two passwords are different.'));
    setBusy(true);
    setError(null);
    try {
      if (step === 'half') {
        await api.finishSignIn(values.code.trim());
        backWhereOneWas();
        await onEntered();
      } else await onLogin(values.email.trim(), values.password, { ...(step === 'code' ? { code: values.code.trim() } : {}), ...(values.inviteCode ? { inviteCode: values.inviteCode.trim() } : {}) });
    } catch (err) {
      if (err.needsCode && step !== 'code') go('code');
      else {
        if (step === 'half' && err.status === 401) go('password');
        setError(err.message || tr('Sign in failed'));
      }
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  const field = (name, label, props) => (
    <label className="block">
      <span className="stat-label">{label}</span>
      <input className="input mt-1" value={values[name]} onChange={set(name)} required {...props} />
    </label>
  );
  const TITLE = { password: tr('Sign in'), code: tr('Second factor'), half: tr('Second factor'), invitation: tr('Your first time here') };
  const other = 'text-body text-slate-400 underline hover:text-slate-200';
  const { sso, passwords } = options;
  const company = step === 'password' && sso;
  const asksPassword = !company || !sso.only || withPassword;

  return (
    <main className="grid min-h-screen place-items-center bg-ink-950 px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-wrap items-center justify-center gap-3">
          <Logo size={34} subtitle={tr('Improvement Software Loop')} />
          <PlaceLabel />
        </div>

        <form onSubmit={submit} data-not-lost className="card space-y-4 p-6">
          <h1 className="text-title font-semibold text-white">{TITLE[step]}</h1>

          {company && (
            <>
              <button type="button" className={`${asksPassword && sso.only ? 'btn-ghost' : 'btn-primary'} w-full justify-center py-2`} onClick={() => goToTheCompany()}>{tr('Sign in with {name}', { name: sso.name })}</button>
              {asksPassword && <p className="flex items-center gap-3 text-note text-slate-500 before:h-px before:flex-1 before:bg-ink-800 after:h-px after:flex-1 after:bg-ink-800">{tr('or with a password')}</p>}
            </>
          )}

          {(step === 'code' || step === 'half') && (
            <>
              <p className="text-body leading-relaxed text-slate-400">{tr('Write the code your authenticator app shows for ISL. Without the phone, use one of your recovery codes.')}</p>
              {field('code', tr('Code'), { autoFocus: true, inputMode: 'text', autoComplete: 'one-time-code', placeholder: '000000', maxLength: 12 })}
            </>
          )}
          {(step === 'password' || step === 'invitation') && asksPassword && (
            <>
              {step === 'invitation' && <p className="text-body leading-relaxed text-slate-400">{tr('Whoever invited you gave you a code. For the first administrator, ISL writes it where it was started.')}</p>}
              {field('email', tr('Email'), { type: 'email', autoComplete: 'username', placeholder: tr('name@example.com'), autoFocus: true })}
              {step === 'invitation' && field('inviteCode', tr('Invitation code'), { autoComplete: 'off', spellCheck: false, placeholder: 'XXXXX-XXXXX-XXXXX-XXXXX', maxLength: 40 })}
              {field('password', step === 'invitation' ? tr('Choose a password') : tr('Password'), { type: 'password', autoComplete: step === 'invitation' ? 'new-password' : 'current-password', ...(step === 'invitation' ? { minLength: passwords.min, placeholder: tr('at least {n} characters', { n: passwords.min }) } : {}) })}
              {step === 'invitation' && passwords.mixed && <p className="text-note text-slate-500">{tr('With small letters, capital letters and numbers')}</p>}
              {step === 'invitation' && field('repeat', tr('The password again'), { type: 'password', autoComplete: 'new-password' })}
            </>
          )}

          {error && (
            <div role="alert" className="rounded-lg border border-bad bg-bad-soft px-3 py-2 text-body text-bad">{error}<Remedy error={error} /></div>
          )}

          {asksPassword && (
            <button type="submit" disabled={busy} className={`${company && !sso.only ? 'btn-ghost' : 'btn-primary'} w-full justify-center py-2`}>
              {busy ? <Spinner /> : step === 'invitation' ? tr('Set the password and sign in') : tr('Sign in')}
            </button>
          )}
          <div className="text-center">
            {step !== 'password' ? <button type="button" className={other} onClick={() => go('password')}>{tr('Back')}</button>
              : !asksPassword ? <button type="button" className={other} onClick={() => setWithPassword(true)}>{tr('I am an administrator, and the company does not answer')}</button>
                : <button type="button" className={other} onClick={() => go('invitation')}>{tr('I have an invitation code')}</button>}
          </div>
        </form>
      </div>
    </main>
  );
}

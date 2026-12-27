import { useState } from 'react';
import { Spinner } from './ui.jsx';
import { Logo } from './Logo.jsx';
import { t as tr, useLocale } from '../i18n.js';

/**
 * The way in. Three questions, one at a time: the password; the code of the second factor, when the account has
 * one; or, the first time, the invitation code together with the password one chooses.
 */
export default function Login({ onLogin }) {
  useLocale();
  const [step, setStep] = useState('password'); // password | code | invitation
  const [values, setValues] = useState({ email: '', password: '', repeat: '', code: '', inviteCode: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (name) => (e) => { const { value } = e.target; setValues((v) => ({ ...v, [name]: value })); };
  const go = (to) => { setStep(to); setError(null); setValues((v) => ({ ...v, code: '', ...(to === 'code' ? {} : { password: '', repeat: '' }) })); };

  const submit = async (e) => {
    e.preventDefault();
    if (step === 'invitation' && values.password !== values.repeat) return setError(tr('The two passwords are different.'));
    setBusy(true);
    setError(null);
    try {
      await onLogin(values.email.trim(), values.password, { ...(step === 'code' ? { code: values.code.trim() } : {}), ...(step === 'invitation' ? { inviteCode: values.inviteCode.trim() } : {}) });
    } catch (err) {
      if (err.needsCode && step === 'password') go('code');
      else setError(err.message || tr('Sign in failed'));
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
  const TITLE = { password: tr('Sign in'), code: tr('Second factor'), invitation: tr('Your first time here') };
  const other = 'text-[12px] text-slate-400 underline hover:text-slate-200';

  return (
    <main className="grid min-h-screen place-items-center bg-ink-950 px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <Logo size={34} subtitle={tr('Improvement Software Loop')} />
        </div>

        <form onSubmit={submit} className="card space-y-4 p-6">
          <h1 className="text-lg font-semibold text-white">{TITLE[step]}</h1>

          {step === 'code' ? (
            <>
              <p className="text-[12px] leading-relaxed text-slate-400">{tr('Write the code your authenticator app shows for ISL. Without the phone, use one of your recovery codes.')}</p>
              {field('code', tr('Code'), { autoFocus: true, inputMode: 'text', autoComplete: 'one-time-code', placeholder: '000000', maxLength: 12 })}
            </>
          ) : (
            <>
              {step === 'invitation' && <p className="text-[12px] leading-relaxed text-slate-400">{tr('Whoever invited you gave you a code. For the first administrator, ISL writes it where it was started.')}</p>}
              {field('email', tr('Email'), { type: 'email', autoComplete: 'username', placeholder: tr('name@example.com'), autoFocus: true })}
              {step === 'invitation' && field('inviteCode', tr('Invitation code'), { autoComplete: 'off', spellCheck: false, placeholder: 'XXXXX-XXXXX-XXXXX-XXXXX', maxLength: 40 })}
              {field('password', step === 'invitation' ? tr('Choose a password') : tr('Password'), { type: 'password', autoComplete: step === 'invitation' ? 'new-password' : 'current-password', ...(step === 'invitation' ? { minLength: 8, placeholder: tr('at least 8 characters') } : {}) })}
              {step === 'invitation' && field('repeat', tr('The password again'), { type: 'password', autoComplete: 'new-password' })}
            </>
          )}

          {error && (
            <div role="alert" className="rounded-lg border border-rose-900/60 bg-rose-950/40 px-3 py-2 text-[12px] text-rose-300">{error}</div>
          )}

          <button type="submit" disabled={busy} className="btn-primary w-full justify-center py-2">
            {busy ? <Spinner /> : step === 'invitation' ? tr('Set the password and sign in') : tr('Sign in')}
          </button>
          <div className="text-center">
            {step === 'password'
              ? <button type="button" className={other} onClick={() => go('invitation')}>{tr('I have an invitation code')}</button>
              : <button type="button" className={other} onClick={() => go('password')}>{tr('Back')}</button>}
          </div>
        </form>
      </div>
    </main>
  );
}

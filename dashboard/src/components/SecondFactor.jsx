import { useId, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { qrCode, qrPath } from '../qr.js';
import Dialog from './Dialog.jsx';
import { Logo } from './Logo.jsx';
import OnceOnly from './OnceOnly.jsx';
import { Resource } from './Resource.jsx';
import { useToast } from './Toast.jsx';
import { Spinner } from './ui.jsx';
import { t as tr } from '../i18n.js';

/** A small form with one or two fields, whose refusal is shown next to the button. */
function Ask({ fields, label, tone = 'btn-primary', onSend, onCancel, children }) {
  const id = useId();
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await onSend(values); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={send} className="mt-3 space-y-3">
      {children}
      {fields.map(({ name, label: text, ...input }, i) => (
        <div key={name} className="text-[12px] text-slate-400">
          <label htmlFor={`${id}-${name}`}>{text}</label>
          <input
            id={`${id}-${name}`} className="input mt-1" required value={values[name] || ''} data-autofocus={i === 0 || undefined}
            aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => { const { value } = e.target; setValues((v) => ({ ...v, [name]: value })); }} {...input}
          />
        </div>
      ))}
      {error && <p id={`${id}-error`} role="alert" className="text-[11px] text-rose-400">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>}
        <button type="submit" className={tone} disabled={busy}>{busy && <Spinner />} {label}</button>
      </div>
    </form>
  );
}

const PASSWORD = () => ({ name: 'password', label: tr('Your password'), type: 'password', autoComplete: 'current-password' });
const CODE = () => ({ name: 'code', label: tr('Code shown by the app'), inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 12, placeholder: '000000' });

function Square({ address }) {
  const rows = useMemo(() => qrCode(address), [address]);
  if (!rows) return null;
  const side = rows.length + 8; // the white border is part of the code
  return (
    <svg role="img" aria-label={tr('Code to scan with the authenticator app')} viewBox={`-4 -4 ${side} ${side}`} shapeRendering="crispEdges" className="mx-auto mt-3 block w-52 max-w-full rounded-lg">
      <rect x="-4" y="-4" width={side} height={side} fill="#fff" />
      <path d={qrPath(rows)} fill="#000" />
    </svg>
  );
}

/** From nothing to on: the key, a first code to prove that the app has it, and the codes for a lost phone. */
function TurnOn({ askPassword, onDone, onCancel, onCodes }) {
  const [started, setStarted] = useState(null);
  const [codes, setCodes] = useState(null);

  if (codes) {
    return (
      <>
        <p className="mt-3 text-[12px] leading-relaxed text-slate-300">{tr('It is on. Keep these codes somewhere that is not your phone: each one opens your account once, if you lose it. They are not shown again.')}</p>
        <OnceOnly label={tr('Recovery codes')} lines={codes} />
        <div className="mt-4 flex justify-end"><button type="button" className="btn-primary" onClick={onDone}>{tr('I have saved them')}</button></div>
      </>
    );
  }
  if (!started) {
    return (
      <Ask key="begin" fields={askPassword ? [PASSWORD()] : []} label={tr('Begin')} onCancel={onCancel} onSend={async ({ password }) => setStarted(await api.startSecondFactor(password))}>
        <p className="text-[12px] leading-relaxed text-slate-400">{tr('After the password, ISL will also ask for a code that changes every 30 seconds. An authenticator app on your phone shows it, also without a network.')}</p>
      </Ask>
    );
  }
  return (
    <Ask key="prove" fields={[CODE()]} label={tr('Turn it on')} onCancel={onCancel} onSend={async ({ code }) => { setCodes((await api.turnOnSecondFactor(code)).codes); onCodes?.(); }}>
      <p className="text-[12px] leading-relaxed text-slate-400">{tr('Scan this with the app, or type the key by hand. Then write the code it shows.')}</p>
      <Square address={started.address} />
      <p className="select-all break-all text-center font-mono text-[12px] text-slate-300" aria-label={tr('Key to type by hand')}>{started.secret.replace(/(.{4})(?!$)/g, '$1 ')}</p>
    </Ask>
  );
}

/** One's own second factor: on, off, and new codes. */
export function SecondFactorDialog({ onClose, onChanged, throughCompany = false }) {
  const res = useResource('second-factor', api.secondFactor);
  const toast = useToast();
  const [doing, setDoing] = useState(null);
  const [codes, setCodes] = useState(null);
  const [once, setOnce] = useState(false); // the first codes are on the screen
  const both = throughCompany ? [CODE()] : [PASSWORD(), CODE()]; // who came in through the company has no password here
  const changed = (message) => { toast(message, { type: 'success' }); onChanged?.(); onClose(); };
  return (
    <Dialog stay={once || !!codes} title={tr('Second factor')} onClose={onClose}>
      {codes ? (
        <>
          <p className="mt-3 text-[12px] leading-relaxed text-slate-300">{tr('These replace the old ones, which no longer work. They are not shown again.')}</p>
          <OnceOnly label={tr('Recovery codes')} lines={codes} />
          <div className="mt-4 flex justify-end"><button type="button" className="btn-primary" onClick={onClose}>{tr('I have saved them')}</button></div>
        </>
      ) : (
        <Resource {...res} rows={2}>
          {(d) => {
            if (!d.on) return <TurnOn askPassword={!throughCompany} onCancel={onClose} onCodes={() => setOnce(true)} onDone={() => { onChanged?.(); onClose(); }} />;
            if (doing === 'codes') return <Ask key="codes" fields={both} label={tr('Make new codes')} onCancel={() => setDoing(null)} onSend={async ({ password, code }) => { setCodes((await api.renewRecoveryCodes(password, code)).codes); res.refetch(); }} />;
            if (doing === 'off') {
              return (
                <Ask key="off" fields={both} label={tr('Turn it off')} tone="btn-danger" onCancel={() => setDoing(null)} onSend={async ({ password, code }) => { await api.turnOffSecondFactor(password, code); changed(tr('The second factor is off')); }}>
                  <p className="text-[12px] leading-relaxed text-slate-400">{tr('Then the password alone opens your account.')}</p>
                </Ask>
              );
            }
            return (
              <>
                <p className="mt-3 text-[12px] leading-relaxed text-slate-300">{tr('It is on: signing in also asks for the code of your app.')}</p>
                <p className={`mt-1 text-[12px] ${d.codesLeft < 3 ? 'text-amber-300' : 'text-slate-500'}`}>{tr('Recovery codes left: {n}', { n: d.codesLeft })}</p>
                {d.required && <p className="mt-1 text-[12px] text-slate-500">{tr('An administrator requires it, so it cannot be turned off.')}</p>}
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  {!d.required && <button type="button" className="btn-danger" onClick={() => setDoing('off')}>{tr('Turn it off')}</button>}
                  <button type="button" className="btn-ghost" onClick={() => setDoing('codes')}>{tr('New recovery codes')}</button>
                  <button type="button" className="btn-primary" onClick={onClose}>{tr('Close')}</button>
                </div>
              </>
            );
          }}
        </Resource>
      )}
    </Dialog>
  );
}

/** The whole page, for who has to set it up before anything else. */
export function MustEnrol({ user, onDone, onLogout }) {
  return (
    <main className="grid min-h-screen place-items-center bg-ink-950 px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center"><Logo size={34} subtitle={tr('Improvement Software Loop')} /></div>
        <div className="card p-6">
          <h1 className="text-lg font-semibold text-white">{tr('One more step')}</h1>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-400">{tr('An administrator asks everybody with your role to protect the account with a second factor.')}</p>
          <TurnOn onDone={onDone} />
        </div>
        <p className="mt-3 text-center text-[11px] text-slate-500">{user.email} · <button type="button" className="underline hover:text-slate-300" onClick={onLogout}>{tr('Sign out')}</button></p>
      </div>
    </main>
  );
}

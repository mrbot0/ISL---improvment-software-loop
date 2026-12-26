import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from '../../useFocusTrap.js';
import { Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

const MIN = 8;

/**
 * Sets a password: your own (asking for the present one) or, for an administrator, somebody else's.
 *
 * `username` is there for password managers: without it they save the new password under no account. A
 * problem is shown under the field it is about, and nothing typed is lost.
 */
export default function PasswordDialog({ title, message, username, askCurrent = false, confirmLabel, onSubmit, onClose }) {
  const trap = useFocusTrap(true, onClose);
  const id = useId();
  const [values, setValues] = useState({ current: '', next: '', repeat: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const send = async (e) => {
    e.preventDefault();
    const found = {};
    if (askCurrent && !values.current) found.current = tr('Type your current password.');
    if (values.next.length < MIN) found.next = tr('Use at least {n} characters.', { n: MIN });
    else if (values.repeat !== values.next) found.repeat = tr('The two passwords are different.');
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await onSubmit(values.current, values.next);
    } catch (err) {
      setErrors(askCurrent && (err.raw ?? err.message) === 'Current password is incorrect' ? { current: tr('This is not your current password.') } : { form: err.message });
      setBusy(false);
    }
  };

  const field = (name, label, autoComplete, focus) => (
    <div className="mt-3 text-[12px] text-slate-400">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <input
        id={`${id}-${name}`}
        type="password"
        className="input mt-1"
        autoComplete={autoComplete}
        value={values[name]}
        onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
        aria-invalid={!!errors[name]}
        aria-describedby={errors[name] ? `${id}-${name}-error` : undefined}
        data-autofocus={focus || undefined}
      />
      {errors[name] && <p id={`${id}-${name}-error`} role="alert" className="mt-1 text-[11px] text-rose-400">{errors[name]}</p>}
    </div>
  );

  // In the body: the menu that opens it may be inside a panel that moves, and a fixed box would move with it.
  return createPortal(
    <div ref={trap} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={onClose} className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
      <form noValidate onSubmit={send} onClick={(e) => e.stopPropagation()} className="card w-full max-w-sm p-4" style={{ boxShadow: 'var(--elev-3)' }}>
        <h2 className="text-[14px] font-semibold text-white">{title}</h2>
        {message && <p className="mt-1.5 text-[12px] leading-relaxed text-slate-400">{message}</p>}
        <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
        {askCurrent && field('current', tr('Current password'), 'current-password', true)}
        {field('next', tr('New password'), 'new-password', !askCurrent)}
        {field('repeat', tr('New password, again'), 'new-password')}
        {errors.form && <p role="alert" className="mt-3 text-[11px] text-rose-400">{errors.form}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner />} {confirmLabel}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

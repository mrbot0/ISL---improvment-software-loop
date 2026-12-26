import { useId } from 'react';
import Icon from '../Icon.jsx';
import { Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

export const Panel = ({ title, subtitle, state, action, children }) => (
  <section className="card p-4">
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-60">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[13px] font-medium text-slate-200">{title}</h3>
          {state}
        </div>
        {subtitle && <p className="mt-0.5 max-w-2xl text-[12px] leading-relaxed text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
    <div className="mt-3 space-y-3">{children}</div>
  </section>
);

const TONES = {
  warn: ['alert', 'border-amber-900/50 bg-amber-950/30 text-amber-300'],
  bad: ['alert', 'border-rose-900/50 bg-rose-950/20 text-rose-300'],
  good: ['check', 'border-emerald-800/50 bg-emerald-500/10 text-emerald-300'],
  info: ['info', 'border-ink-700 bg-ink-950/40 text-slate-400'],
};

export const Note = ({ tone = 'info', children, ...rest }) => (
  <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] leading-relaxed ${TONES[tone][1]}`} {...rest}>
    <span className="mt-px"><Icon name={TONES[tone][0]} /></span>
    <div className="min-w-0 flex-1 space-y-1">{children}</div>
  </div>
);

/** Where the rows of a sealed record went. It stays on the page: a path in a message that disappears is lost. */
export const Kept = ({ seal }) => (
  <Note tone="good" role="status">
    <p>{tr('Sealed. {n} rows were moved to this file, on the machine where ISL runs:', { n: seal.archived })}</p>
    <p className="break-all font-mono">{seal.file}</p>
  </Note>
);

export const State = ({ ok, children }) => (
  <span className={`flex items-center gap-1 text-[12px] ${ok ? 'text-emerald-300' : 'text-amber-300'}`}>
    <Icon name={ok ? 'check' : 'alert'} />{children}
  </span>
);

/** One choice among a few, each with a sentence that says what it does. */
export function Choices({ legend, value, options, onChange, disabled }) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 ${o.value === value ? 'border-brand/50 bg-ink-800/40' : 'border-ink-800'} ${disabled ? '' : 'cursor-pointer'}`}>
          <input type="radio" name={name} className="mt-0.5 accent-brand" checked={o.value === value} onChange={() => onChange(o.value)} />
          <span className="min-w-0">
            <span className="block text-[12px] text-slate-200">{o.label}</span>
            {o.hint && <span className="block text-[11px] leading-relaxed text-slate-500">{o.hint}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export const Check = ({ label, hint, checked, onChange, disabled }) => (
  <label className={`flex items-start gap-2.5 text-[12px] ${disabled ? '' : 'cursor-pointer'}`}>
    <input type="checkbox" className="mt-0.5 accent-brand" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span className="min-w-0">
      <span className="block text-slate-300">{label}</span>
      {hint && <span className="block text-[11px] leading-relaxed text-slate-500">{hint}</span>}
    </span>
  </label>
);

export const Field = ({ label, hint, className = '', children }) => (
  <label className={`block min-w-0 ${className}`}>
    <span className="mb-1 block text-[11px] font-medium text-slate-400">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-[11px] leading-relaxed text-slate-500">{hint}</span>}
  </label>
);

export const SaveButton = ({ busy, dirty, disabled, onClick, label }) => (
  <button type={onClick ? 'button' : 'submit'} className="btn-primary" disabled={busy || !dirty || disabled} onClick={onClick}>
    {busy && <Spinner />}{label || (dirty ? tr('Save') : tr('Saved'))}
  </button>
);

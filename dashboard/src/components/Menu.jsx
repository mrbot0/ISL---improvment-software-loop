import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

const EDGE = 12;

/**
 * A button that opens a small panel next to it.
 *
 * Every dropdown of the dashboard had its own copy of this and none of them closed on Escape, gave the
 * focus back, or told a screen reader that something had opened. It is a disclosure rather than an ARIA
 * `menu` on purpose: what goes inside is mixed (figures, a theme switch, links), and `role="menu"` would
 * promise that every child is a command.
 *
 * `children` receives `close`, so an item can close the panel it is in. With `align="auto"` it goes where there is room, for a
 * button that can be anywhere.
 */
export default function Menu({ trigger, label, className = 'btn-ghost', panelClass = 'w-64', align = 'left', side = 'bottom', disabled, children }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  const panel = useRef(null);
  const [shift, setShift] = useState(0);
  const id = useId();

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!root.current?.contains(e.target)) close(false); };
    const elsewhere = () => close(false); // another page: what was open belonged to the one before
    document.addEventListener('pointerdown', outside);
    window.addEventListener('hashchange', elsewhere);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('hashchange', elsewhere); };
  }, [open, close]);

  useLayoutEffect(() => {
    if (!open || align !== 'auto') return;
    const { left, right } = panel.current.getBoundingClientRect();
    const over = right - (document.documentElement.clientWidth - EDGE);
    setShift(over > 0 ? -Math.min(over, left - EDGE) : 0);
  }, [open, align]);

  const onKeyDown = (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...root.current.querySelectorAll('[data-panel] button:not(:disabled), [data-panel] a[href]')];
    if (!items.length || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  };

  return (
    <div className="relative" ref={root} onKeyDown={onKeyDown}>
      <button
        type="button"
        ref={button}
        className={className}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={id}
          ref={panel}
          data-panel
          className={`absolute z-50 max-w-[calc(100vw-1.5rem)] animate-rise rounded-xl border border-ink-700 bg-ink-900 p-1.5 text-body ${align === 'right' ? 'right-0' : 'left-0'} ${side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${panelClass}`}
          style={{ boxShadow: 'var(--elev-3)', ...(align === 'auto' && { marginLeft: shift }) }}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

export const MenuTitle = ({ children }) => <div className="px-2 pb-1 pt-1.5 text-note font-semibold text-slate-500">{children}</div>;
export const MenuLine = () => <div className="my-1.5 border-t border-ink-800" />;

export function MenuItem({ icon, label, hint, tone, active, className = '', ...rest }) {
  return (
    <button
      type="button"
      className={`flex w-full items-start gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-ink-800 focus-visible:bg-ink-800 disabled:cursor-not-allowed disabled:opacity-40 ${
        tone === 'danger' ? 'text-bad' : active ? 'bg-ink-800 text-white' : 'text-slate-300 hover:text-white'
      } ${className}`}
      {...rest}
    >
      {icon && <span className={`mt-px ${tone === 'danger' ? '' : 'text-slate-500'}`}><Icon name={icon} /></span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-note leading-snug text-slate-500">{hint}</span>}
      </span>
    </button>
  );
}

/** A choice between two or three values, all visible. */
export function Segmented({ label, value, options, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2 px-2 py-1">
      <span className="flex-1 text-slate-400">{label}</span>
      <span className="flex rounded-lg border border-ink-700 p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={`rounded px-2 py-0.5 text-note transition-colors ${o.value === value ? 'bg-ink-700 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`}
          >
            {o.label}
          </button>
        ))}
      </span>
    </div>
  );
}

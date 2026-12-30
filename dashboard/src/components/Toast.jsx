import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { codeOf, failureOf, saidThere } from '../failures.js';
import { t as tr } from '../i18n.js';
import { Remedy } from './Failure.jsx';
import Icon from './Icon.jsx';

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

const STYLE = {
  success: { icon: 'check', ring: 'border-good', dot: 'text-good' },
  error: { icon: 'x', ring: 'border-bad', dot: 'text-bad' },
  warn: { icon: 'alert', ring: 'border-warn', dot: 'text-warn' },
  info: { icon: 'info', ring: 'border-ink-600', dot: 'text-info' },
};

let seq = 0;
const UNDO_MS = 12_000;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const push = useCallback(
    // An error is read, not glanced at: it stays long enough for that, and one with a code to copy until somebody closes it.
    // `undo` puts things back as they were.
    (message, { type = 'info', title, undo = null, ttl = undo ? UNDO_MS : type !== 'error' ? 4500 : codeOf(failureOf(message)) ? null : 10_000 } = {}) => {
      const id = ++seq;
      if (type === 'error' && saidThere(message)) return id; // under the field it is about
      setToasts((t) => [...t, { id, message, type, title, undo, ttl }].slice(-5));
      return id;
    },
    [],
  );

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="toasts pointer-events-none fixed z-[90] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
        {toasts.map((t) => <Toast key={t.id} toast={t} onClose={() => dismiss(t.id)} push={push} />)}
      </div>
    </ToastCtx.Provider>
  );
}

/** Its time does not run while somebody is on it, or the way back would vanish under the hand reaching for it. */
function Toast({ toast: t, onClose, push }) {
  const s = STYLE[t.type] || STYLE.info;
  const [held, setHeld] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!t.ttl || held) return undefined;
    const timer = setTimeout(() => close.current(), t.ttl);
    return () => clearTimeout(timer);
  }, [t.ttl, held]);
  const undo = async () => {
    onClose();
    try {
      await t.undo();
      push(tr('Everything is back as it was'), { type: 'success' });
    } catch (e) {
      push(e.status === 410 ? tr('It can no longer be undone') : e.message, { type: 'error' });
    }
  };
  return (
    <div
      role={t.type === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={`pointer-events-auto animate-slideIn rounded-xl border ${s.ring} bg-ink-900/95 px-3.5 py-2.5 shadow-2xl backdrop-blur`}
    >
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 text-lead font-bold ${s.dot}`}><Icon name={s.icon} /></span>
        <div className="min-w-0 flex-1">
          {t.title && <div className="text-body font-semibold text-white">{t.title}</div>}
          <div className="break-words text-body text-slate-400">{t.message}{t.type === 'error' && <Remedy error={t.message} />}</div>
        </div>
        {t.undo && <button type="button" onClick={undo} className="btn-ghost -my-1 shrink-0 text-info"><Icon name="undo" /> {tr('Undo')}</button>}
        <button type="button" onClick={onClose} className="-my-1 -mr-1.5 grid h-7 w-7 shrink-0 place-items-center rounded text-slate-500 hover:text-slate-300" aria-label={tr('Close')}>
          <Icon name="x" />
        </button>
      </div>
    </div>
  );
}

import { createPortal } from 'react-dom';
import { useFocusTrap } from '../useFocusTrap.js';
import { leaving } from '../unsaved.js';

/**
 * A box over the page. In the body: what opens it may be inside a panel that moves, and it would move with it.
 * `wide` gives it room for a form, and `wide="page"` for something to read, such as a diff.
 * With `stay`, a click outside or Esc does not close it: for what is shown once and would be lost.
 * A click outside and Esc ask first when something was written in it: it is easy to do either without meaning to.
 * `asks`: it is only a question about what is under it. `cover`: nothing under it can be read.
 */
export default function Dialog({ title, message, onClose, wide = false, stay = false, asks = false, cover = false, children }) {
  const away = stay ? undefined : () => leaving(onClose, trap.current);
  const trap = useFocusTrap(true, away);
  return createPortal(
    <div ref={trap} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} data-asks={asks || undefined} onClick={away} className={`fixed inset-0 grid place-items-center overflow-y-auto p-4 ${cover ? 'z-[100] bg-ink-950' : 'z-[80] bg-black/50 backdrop-blur-sm'}`}>
      <div onClick={(e) => e.stopPropagation()} className={`card w-full p-4 ${wide === 'page' ? 'max-w-5xl' : wide ? 'max-w-lg' : 'max-w-sm'}`} style={{ boxShadow: 'var(--elev-3)' }}>
        <h2 className="text-lead font-semibold text-white">{title}</h2>
        {message && <p className="mt-1.5 text-body leading-relaxed text-slate-400">{message}</p>}
        {children}
      </div>
    </div>,
    document.body,
  );
}

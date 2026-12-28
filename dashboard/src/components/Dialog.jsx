import { createPortal } from 'react-dom';
import { useFocusTrap } from '../useFocusTrap.js';

/**
 * A box over the page. In the body: what opens it may be inside a panel that moves, and it would move with it.
 * `wide` gives it room for a form, and `wide="page"` for something to read, such as a diff.
 * With `stay`, a click outside or Esc does not close it: for what is shown once and would be lost.
 */
export default function Dialog({ title, message, onClose, wide = false, stay = false, children }) {
  const trap = useFocusTrap(true, stay ? undefined : onClose);
  return createPortal(
    <div ref={trap} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={stay ? undefined : onClose} className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
      <div onClick={(e) => e.stopPropagation()} className={`card w-full p-4 ${wide === 'page' ? 'max-w-5xl' : wide ? 'max-w-lg' : 'max-w-sm'}`} style={{ boxShadow: 'var(--elev-3)' }}>
        <h2 className="text-[14px] font-semibold text-white">{title}</h2>
        {message && <p className="mt-1.5 text-[12px] leading-relaxed text-slate-400">{message}</p>}
        {children}
      </div>
    </div>,
    document.body,
  );
}

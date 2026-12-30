import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { leaving } from '../../unsaved.js';
import { useFocusTrap } from '../../useFocusTrap.js';

let sides = 0; // how many side panels are open now

/**
 * A dialog on top of the page: a panel on the right side, or a box in the middle. It owns what every
 * modal owes a keyboard: focus goes in and stays in, Escape closes, focus goes back.
 */
export default function Overlay({ label, side = false, wide = false, onClose, children }) {
  // The trap starts over when its callback changes, and these pages render again at every event of the
  // fleet: with an unstable callback the focus would jump while somebody is typing.
  const latest = useRef(onClose);
  latest.current = onClose;
  // Esc and a press outside are easy to do without meaning to: when something was written in it, they ask.
  const box = useRef(null);
  const close = useCallback(() => leaving(() => latest.current(), box.current), []);
  const ref = useFocusTrap(true, close);
  useEffect(() => { box.current = ref.current; }, [ref]);
  // Going from one thing to the next, the panel is already there: only what is in it changes, and nothing slides in.
  const [still] = useState(() => side && sides > 0);
  useEffect(() => { if (!side) return undefined; sides++; return () => { sides--; }; }, [side]);

  // The press, not the click: selecting text and letting go outside must not close what is being written.
  return createPortal(
    <div className={`fixed inset-0 z-[70] flex bg-black/50 backdrop-blur-sm ${still ? '' : 'animate-fadeIn'} ${side ? 'justify-end' : 'items-center justify-center p-4'}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={side
          ? `flex h-full w-full flex-col border-l border-ink-700 bg-ink-900 ${still ? '' : 'animate-fromSide'} ${wide ? 'sm:w-[46rem]' : 'sm:w-[30rem]'}`
          : 'animate-rise max-h-full w-full max-w-md overflow-y-auto rounded-xl border border-ink-700 bg-ink-900 p-4'}
        style={{ boxShadow: 'var(--elev-3)' }}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

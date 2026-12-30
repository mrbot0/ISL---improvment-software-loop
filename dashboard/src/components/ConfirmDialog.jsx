import { useCallback, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from '../useFocusTrap.js';
import { t as tr } from '../i18n.js';

/**
 * useConfirm — a promise-based confirmation dialog (ISL_Frontend §6, §2).
 *
 * Replaces `window.confirm` (ugly, blocking, un-styleable) with an accessible modal. Usage:
 *
 *   const [confirm, confirmUI] = useConfirm();
 *   ...
 *   {confirmUI}
 *   onClick={async () => { if (await confirm({ title, message, confirmLabel })) doIt(); }}
 *
 * `typed: 'ISL'` asks for that word before the button works. It is for the few actions with no way back
 * from the interface: one click is accepted by reflex, typing a word is not.
 */
export function useConfirm() {
  const [req, setReq] = useState(null);
  const confirm = useCallback((opts = {}) => new Promise((resolve) => setReq({ ...opts, resolve })), []);
  const close = (val) => {
    req?.resolve(val);
    setReq(null);
  };
  const ui = req ? <ConfirmDialog {...req} onCancel={() => close(false)} onConfirm={() => close(true)} /> : null;
  return [confirm, ui];
}

function ConfirmDialog({ title = tr('Are you sure?'), message, confirmLabel = tr('Confirm'), cancelLabel = tr('Cancel'), tone = 'danger', typed = null, onCancel, onConfirm }) {
  /*
   * The trap replaces a hand-rolled focus + Escape pair that did two of the five things a modal
   * owes a keyboard user. It moved focus in and closed on Escape — and Tab walked straight out
   * behind the backdrop, leaving the focus ring on controls hidden under a dimmed overlay, with no
   * way back and no way to see where you were.
   */
  const trapRef = useFocusTrap(true, onCancel);
  const [word, setWord] = useState('');
  const id = useId();
  const allowed = !typed || word.trim().toUpperCase() === typed.toUpperCase();

  // Drawn at the end of the page: inside a panel, its margins moved the dialog and the page behind it.
  return createPortal((
    <div
      className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      data-asks
      data-not-lost
      aria-label={title}
      aria-describedby={message ? id : undefined}
      // A portal still bubbles to whoever drew it: a click here is not a click on the row behind.
      onClick={(e) => { e.stopPropagation(); onCancel(); }}
      ref={trapRef}
      // Focusable so the trap has somewhere to park focus if the dialog ever renders no controls.
      tabIndex={-1}
    >
      <form
        className={`card w-full p-4 ${typed ? 'max-w-md' : 'max-w-sm'}`}
        style={{ boxShadow: 'var(--elev-3)' }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (allowed) onConfirm(); }}
      >
        <div className="text-lead font-semibold text-white">{title}</div>
        {message && <p id={id} className="mt-1.5 text-body leading-relaxed text-slate-400">{message}</p>}
        {typed && (
          <label className="mt-3 block text-body text-slate-400">
            {tr('Type {word} to confirm', { word: typed })}
            <input data-autofocus className="input mt-1" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-ghost">{cancelLabel}</button>
          <button type="submit" {...(typed ? {} : { 'data-autofocus': true })} disabled={!allowed} className={tone === 'danger' ? 'btn-danger' : 'btn-primary'}>{confirmLabel}</button>
        </div>
      </form>
    </div>
  ), document.body);
}

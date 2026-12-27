import { useKeyboard } from '../../hooks.js';

/** The list may be under its own open item, marked `data-review`; under any other dialog the keys are not for it. */
const elsewhere = () => [...document.querySelectorAll('[aria-modal="true"]')].some((d) => !d.matches('[data-review]'));

/**
 * Going through a list of decisions without the mouse: J and K move, A and X go to the button that approves or
 * refuses. They move the focus and do not press it: with one letter, a decision would follow a typing mistake.
 */
export function useReviewKeys({ ids, current, onSelect }) {
  const move = (step) => () => {
    if (elsewhere() || !ids.length) return;
    const now = ids.indexOf(current);
    const next = now < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, now + step));
    if (ids[next] !== current) onSelect(ids[next]);
  };
  const go = (what) => () => { if (!elsewhere()) document.querySelector(`[data-review="${what}"]:not(:disabled)`)?.focus(); };
  useKeyboard({ j: move(1), k: move(-1), a: go('approve'), x: go('reject') }, [ids.join(), current, onSelect]);
}

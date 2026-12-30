const GAP = 4;
const EDGE = 8;

/**
 * Keeps `panel` beside `anchor` while it is open: under it, or over it when there is no room, and never out of the window.
 * It goes above everything (`popover`): inside a box that scrolls, a list would otherwise be cut. Returns how to stop.
 */
export function stayBeside(panel, anchor, { wide = false, middle = false } = {}) {
  panel.showPopover?.();
  const place = () => {
    const a = anchor.getBoundingClientRect();
    const [w, h] = [document.documentElement.clientWidth, document.documentElement.clientHeight];
    if (wide) { panel.style.minWidth = `${a.width}px`; panel.style.maxWidth = `${Math.min(w - 2 * EDGE, Math.max(a.width, 420))}px`; }
    const { width, height } = panel.getBoundingClientRect();
    const over = h - a.bottom < height + GAP + EDGE && a.top > h - a.bottom;
    const left = middle ? a.left + a.width / 2 - width / 2 : a.left;
    panel.style.left = `${Math.max(EDGE, Math.min(left, w - EDGE - width))}px`;
    panel.style.top = `${Math.max(EDGE, over ? a.top - GAP - height : a.bottom + GAP)}px`;
  };
  place();
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null; // fewer choices, a shorter list
  watch?.observe(panel);
  window.addEventListener('scroll', place, { capture: true, passive: true });
  window.addEventListener('resize', place);
  return () => { watch?.disconnect(); window.removeEventListener('scroll', place, { capture: true }); window.removeEventListener('resize', place); };
}

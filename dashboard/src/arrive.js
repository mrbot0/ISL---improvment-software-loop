import { useEffect } from 'react';
import { t as tr } from './i18n.js';
import { panelOf } from './settingsIndex.js';

/**
 * Arriving at ONE setting, and not only at its page: `#/governance?show=checks&at=Minimum+score`. `at` is the name of a
 * field or of a panel as it is in the code, in English, so the same address works in every language.
 */
const NAMED = 'label, legend, h2, h3, h4, span, summary, dt';
const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
const LOOK_FOR_MS = 8000; // the page asks the server for its values before it draws them
const THEN_ITS_PANEL_MS = 2500;

/** What is called `words` under `root`: the box to show and the control to be ready on. */
export function settingIn(root, words) {
  const named = [...(root?.querySelectorAll(NAMED) ?? [])].find((el) => own(el) === words && !el.closest('nav'));
  if (!named) return null;
  const folded = named.closest('summary')?.parentElement;
  if (folded) return { box: folded, control: folded.querySelector('input, select, textarea') };
  const label = named.closest('label');
  const group = named.closest('fieldset');
  const control = label?.control ?? label?.querySelector('input, select, textarea') ?? group?.querySelector('input:checked, input, select, textarea') ?? null;
  return { box: (label?.contains(control) ? label : label?.parentElement) ?? group ?? named.closest('section') ?? named, control };
}

function goTo({ box, control }) {
  const closed = box.closest('details:not([open])');
  if (closed) closed.open = true;
  // In the middle, unless it is taller than the page: then from its title.
  box.scrollIntoView?.({ block: box.offsetHeight > window.innerHeight * 0.7 ? 'start' : 'center' });
  const on = control && !control.disabled ? control : box;
  if (on === box && !box.hasAttribute('tabindex')) box.tabIndex = -1;
  on.focus({ preventScroll: true });
  box.classList.add('arrived');
  setTimeout(() => box.classList.remove('arrived'), 3000);
}

const parts = () => { const [path, query = ''] = location.hash.split('?'); return { path, query: new URLSearchParams(query) }; };

export function useArrival() {
  useEffect(() => {
    let stop = () => {};
    const arrive = () => {
      const { path, query } = parts();
      const at = query.get('at');
      if (!at) return;
      stop();
      // Said once: a page that is read again must not jump back there.
      query.delete('at');
      history.replaceState(history.state, '', query.size ? `${path}?${query}` : path);
      const show = query.get('show');
      const panel = panelOf(at, `${path.replace(/^#\/?/, '')}${show ? `?show=${show}` : ''}`);
      const main = document.getElementById('main');
      const from = Date.now();
      const look = () => {
        const found = settingIn(main, tr(at)) ?? (Date.now() - from > THEN_ITS_PANEL_MS ? settingIn(main, tr(panel)) : null);
        if (!found) return;
        stop();
        goTo(found);
      };
      // Also by the clock: a field that is not there because its panel is switched off changes nothing on the page.
      const seen = new MutationObserver(look);
      const clock = setInterval(look, 500);
      const end = setTimeout(() => stop(), LOOK_FOR_MS);
      stop = () => { seen.disconnect(); clearInterval(clock); clearTimeout(end); };
      seen.observe(main, { childList: true, subtree: true });
      look();
    };
    window.addEventListener('hashchange', arrive);
    arrive();
    return () => { window.removeEventListener('hashchange', arrive); stop(); };
  }, []);
}

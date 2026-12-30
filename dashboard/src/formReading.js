/**
 * WHAT A FORM SAYS, READ FROM THE FORM.
 *
 * Every form of ISL keeps what is being changed in its own way: a draft, eight pieces of state, a list of rows. What a
 * person sees is the same everywhere: a control, with a name, that says something. So what is about to change is read there,
 * where a list written by hand for each of eighty forms would have been wrong in one of them the day after.
 */
const FORM = 'form, [data-edits], [role="dialog"]';
/** What a control belongs to: its form, or the panel that saves together (`data-edits`), or the card it is in. */
export const formOf = (el) => el?.closest?.(FORM) ?? el?.closest?.('section.card') ?? null;
/** What is chosen here is not kept by anybody: a search, a trial, a text ISL puts away by itself. */
export const NOT_LOST = '[data-not-lost], [role="search"]';
const NO_WORDS = /^(hidden|file|search|button|submit|reset|image)$/;

const tidy = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
/** The first words in an element that are not inside another control: the name in a label, and not its explanation. */
function firstWords(el) {
  for (const node of el.childNodes) {
    if (node.nodeType === 3 && node.data.trim()) return el.children.length ? tidy(node.data) : tidy(el.textContent);
    if (node.nodeType === 1 && !node.matches('input, select, textarea, svg, button')) { const said = firstWords(node); if (said) return said; }
  }
  return '';
}
const byId = (el, attribute) => tidy((el.getAttribute(attribute) ?? '').split(/\s+/).map((id) => id && el.ownerDocument.getElementById(id)?.textContent).filter(Boolean).join(' '));

/** What a control is called on the page. */
export function nameOf(el) {
  const label = el.labels?.[0];
  return tidy(el.getAttribute('aria-label')) || byId(el, 'aria-labelledby') || (label ? firstWords(label) : '') || tidy(el.placeholder);
}
const groupOf = (el) => { const g = el.closest('fieldset, [role="radiogroup"], [role="group"]'); return g ? tidy(g.querySelector(':scope > legend')?.textContent) || tidy(g.getAttribute('aria-label')) || byId(g, 'aria-labelledby') : ''; };

/** What it says now, in the words of the page. */
function said(el) {
  if (el.type === 'password') return { secret: true, value: el.value };
  if (el.matches('[role="switch"]')) return { on: el.getAttribute('aria-checked') === 'true', value: el.getAttribute('aria-checked') === 'true' ? '1' : '' };
  if (el.type === 'checkbox') return { on: el.checked, value: el.checked ? '1' : '' };
  if (el.tagName === 'SELECT') return { value: [...el.selectedOptions].map((o) => tidy(o.textContent)).join(', ') };
  return { value: el.value, long: el.tagName === 'TEXTAREA' };
}

/** All that a form says: `[{ key, name, value, … }]`. The controls of a form inside it are not its own. */
export function read(form) {
  if (!form) return [];
  const seen = new Map();
  const all = [];
  const add = (name, what) => { const n = (seen.get(name) ?? 0) + 1; seen.set(name, n); all.push({ key: `${name}#${n}`, name, ...what }); };
  const radios = new Set();
  for (const el of form.querySelectorAll('input, select, textarea, [role="switch"]')) {
    if ((el.tagName !== 'BUTTON' && NO_WORDS.test(el.type)) || formOf(el) !== form || el.closest(NOT_LOST)) continue;
    if (el.type !== 'radio') { add(nameOf(el), said(el)); continue; }
    if (radios.has(el.name)) continue;
    radios.add(el.name);
    const chosen = [...form.querySelectorAll('input[type="radio"]')].find((r) => r.name === el.name && r.checked);
    add(groupOf(el), { value: chosen ? nameOf(chosen) : '' });
  }
  return all;
}

const lines = (t) => t.split('\n').map((l) => l.trim()).filter(Boolean);
/** What is not the same: `[{ key, name, from, to }]`, and for a long text the lines that came and the ones that went. */
export function changesIn(was, now) {
  const [a, b] = [new Map(was.map((c) => [c.key, c])), new Map(now.map((c) => [c.key, c]))];
  return [...new Set([...b.keys(), ...a.keys()])].flatMap((key) => {
    const [x, y] = [a.get(key), b.get(key)];
    if (x?.value === y?.value) return [];
    const { name, secret, long } = y ?? x;
    if (secret) return y?.value ? [{ key, name, secret: true }] : [];
    if (long) {
      const [before, after] = [lines(x?.value ?? ''), lines(y?.value ?? '')];
      const change = { key, name, out: before.filter((l) => !after.includes(l)), in: after.filter((l) => !before.includes(l)) };
      return change.out.length || change.in.length ? [change] : []; // only spaces, or the same lines in another order
    }
    if (!x?.value && !y?.value) return []; // a field that came or went, with nothing in it
    if ('on' in (y ?? x)) return [{ key, name, turned: y?.on ? 'on' : 'off' }];
    return [{ key, name, from: x?.value ?? '', to: y?.value ?? '' }];
  });
}

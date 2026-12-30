import { useEffect } from 'react';

/**
 * THE KEYS OF A PAGE.
 *
 * A button that answers to a letter says so itself, `data-key="n"`: it is the button that is pressed, so a key can never
 * do what the button would not. The letter is drawn on the button (see `index.css`), and the list of the shortcuts reads
 * what is on the screen at that moment. With `data-key-focus` the letter only goes to the button: a decision must not
 * follow a typing mistake. The bar / goes to the first box to search in.
 *
 * What is open on top of the page has the keys for itself.
 */
const layer = () => [...document.querySelectorAll('[aria-modal="true"]')].at(-1) ?? document.getElementById('main');
const there = (el) => !el.disabled && !el.closest('[inert], [hidden]') && (el.checkVisibility?.() ?? true);
const first = (selector) => [...(layer()?.querySelectorAll(selector) ?? [])].find(there);

/** Letters of the application: a page cannot take them. */
export const TAKEN = ['c', 't', 'h', '?', ...'123456789'];

export function pressKey(letter) {
  if (letter === '/') {
    const box = first('input[type="search"]');
    box?.focus();
    box?.select?.();
    return !!box;
  }
  if (!/^[a-z]$/.test(letter)) return false;
  const button = first(`[data-key="${letter}"]`);
  if (!button) return false;
  if (button.hasAttribute('data-key-focus')) button.focus(); else button.click();
  return true;
}

/** What the keys do on this page now: [{ key, label, goes }]. `goes`: it goes there and does not press. */
export function keysHere() {
  const here = layer();
  const seen = new Map();
  for (const el of here?.querySelectorAll('[data-key]') ?? []) {
    const label = (el.getAttribute('aria-label') || el.textContent).trim();
    if (there(el) && label && !seen.has(el.dataset.key)) seen.set(el.dataset.key, { key: el.dataset.key, label, goes: el.hasAttribute('data-key-focus') });
  }
  const search = [...(here?.querySelectorAll('input[type="search"]') ?? [])].find(there);
  return [...seen.values(), ...(search ? [{ key: '/', label: search.getAttribute('aria-label') || search.placeholder, goes: true }] : [])];
}

/** `on`: somebody who dictates, or who often presses a key by accident, can do without letters that act by themselves. */
export function usePageKeys(on) {
  useEffect(() => {
    document.documentElement.dataset.keys = on ? 'on' : 'off';
    if (!on) return undefined;
    const press = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
      if (pressKey(e.key.toLowerCase())) e.preventDefault();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [on]);
}

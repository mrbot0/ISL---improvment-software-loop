import { useSyncExternalStore } from 'react';
import { api } from './api.js';

/**
 * WHAT THE COMPANY LOOKS LIKE: its name, its logo and its colours, in place of those of ISL.
 *
 * Two colours at most: the first marks the brand and the main action of a page, the second what is chosen and where one is.
 * A colour is somebody's brand and was not chosen for this page. So it is used as it is wherever it can be seen, and moved
 * only as far as it takes where it cannot: a yellow gets darker on the white theme, a navy blue lighter on the dark one.
 * Every value that comes out of here reaches the contrast the ones of ISL reach.
 */
const NONE = { name: null, color: null, accent: null, logo: null, logoDark: null, plate: false, place: null, signIn: null };
let look = NONE;
const listeners = new Set();
const listen = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useCompanyLook = () => useSyncExternalStore(listen, () => look);

/** The surfaces of each theme, as `index.css` has them (a test compares them). */
export const SURFACES = {
  dark: { 950: [12, 13, 18], 900: [18, 20, 27], 850: [23, 26, 35], 800: [30, 34, 45] },
  light: { 950: [244, 246, 249], 900: [255, 255, 255], 850: [249, 250, 252], 800: [234, 238, 244] },
  darkHigh: { 950: [0, 0, 0], 900: [8, 9, 13], 850: [13, 15, 20], 800: [26, 29, 39] },
  lightHigh: { 950: [255, 255, 255], 900: [255, 255, 255], 850: [250, 250, 250], 800: [230, 234, 240] },
};
const WHITE = [255, 255, 255], BLACK = [0, 0, 0];
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const light = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const worst = (c, all) => Math.min(...all.map((s) => contrast(c, s)));

/** The nearest to `c`, going towards `to`, that can be told from all of `all`. */
function until(c, to, all, least) {
  for (let i = 0; i <= 50; i++) { const now = mix(c, to, i / 50); if (worst(now, all) >= least) return now; }
  return to;
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const awayFrom = (theme) => (theme.startsWith('dark') ? WHITE : BLACK);
/** A colour where it shows a state, or where a button ends: 3 to 1 with everything it may be on. */
export const seen = (hex, theme) => until(rgb(hex), awayFrom(theme), Object.values(SURFACES[theme]), 3);

/** The colours of one theme that come from the first of the company. */
export function coloursFor(hex, theme) {
  const s = SURFACES[theme], all = Object.values(s), away = awayFrom(theme);
  const brand = seen(hex, theme);
  const on = contrast(brand, WHITE) >= 4.5 ? WHITE : BLACK;
  const over = [mix(brand, WHITE, 0.12), mix(brand, BLACK, 0.12)].find((c) => contrast(c, on) >= 4.5 && worst(c, all) >= 3) ?? brand;
  // As words it stands on every surface, and on a pale panel of itself.
  const text = until(brand, away, [...all, mix(s[900], brand, 0.2), mix(s[800], brand, 0.2)], theme.endsWith('High') ? 7 : 4.5);
  return { brand, 'brand-light': over, 'brand-dark': mix(brand, BLACK, 0.2), 'brand-muted': mix(brand, s[900], 0.5), 'brand-text': text, onbrand: on };
}

const SELECTORS = {
  dark: ':root,:root[data-theme="dark"]', light: ':root[data-theme="light"]',
  darkHigh: ':root[data-contrast="high"],:root[data-theme="dark"][data-contrast="high"]', lightHigh: ':root[data-theme="light"][data-contrast="high"]',
};
const sheetFor = ({ color, accent }) => Object.entries(SELECTORS).map(([theme, at]) => {
  const own = { ...(color && coloursFor(color, theme)), ...(accent && { pick: seen(accent, theme), here: seen(accent, theme) }) };
  return `${at}{${Object.entries(own).map(([k, v]) => `--${k}:${v.join(' ')}`).join(';')}}`;
}).join('\n');

/** Put it on, from now, in this page. */
export function wear(next) {
  look = { ...NONE, ...next };
  let sheet = document.getElementById('company-look');
  const coloured = look.color || look.accent;
  if (coloured && !sheet) { sheet = document.createElement('style'); sheet.id = 'company-look'; }
  if (sheet) { sheet.textContent = coloured ? sheetFor(look) : ''; document.head.append(sheet); } // the last one, after those of ISL
  const icon = document.querySelector('link[rel="icon"]');
  if (icon) { icon.dataset.own ??= icon.getAttribute('href'); icon.setAttribute('href', look.logo ?? icon.dataset.own); if (look.logo) icon.removeAttribute('type'); }
  listeners.forEach((fn) => fn());
}

/** Before anything is drawn, so that the page does not change colour under the eyes. If it does not come, ISL looks like ISL. */
export const dressed = () => Promise.race([
  api.look().then(wear, () => {}),
  new Promise((r) => { setTimeout(r, 1500); }), // when it is late, it is put on as it comes
]);

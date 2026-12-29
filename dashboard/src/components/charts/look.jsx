import { getLocale, t as tr } from '../../i18n.js';

/** What the charts share: their colours, how a figure is written, and what stands in the place of a chart without figures. */

// Lines and figures take the colour that words use: it can be read on both themes.
const ACCENT = {
  good: 'var(--good-word)', warn: 'var(--warn-word)', bad: 'var(--bad-word)', info: 'var(--info-word)', slate: 'var(--slate-500)',
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`cat-${n}`, `var(--cat-${n})`])),
};
/** A status colour by name, for the places a class cannot reach (SVG, computed styles). */
export const accentRgb = (name, alpha = 1) => `rgb(${ACCENT[name] ?? ACCENT.slate} / ${alpha})`;

export const figure = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const shown = (v) => figure(v).toLocaleString(getLocale(), { maximumFractionDigits: 1 });
export const sentences = (...parts) => parts.filter(Boolean).join('. ');
export const NoData = ({ className = '', style }) => <div className={`grid place-items-center py-4 text-body text-slate-500 ${className}`} style={style}>{tr('No data yet')}</div>;

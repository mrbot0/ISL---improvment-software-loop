import { useId } from 'react';
import { getLocale } from '../../i18n.js';
import Icon from '../Icon.jsx';

/** Words, figures and cards the metrics pages share, so the same thing reads the same everywhere. */

export const num = (n) => Number(n ?? 0).toLocaleString(getLocale());
export const compact = (n) => new Intl.NumberFormat(getLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0);
export const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

/** A date, or nothing at all: an unusable timestamp must not read "Invalid Date". */
export function when(ts, options = { dateStyle: 'medium', timeStyle: 'short' }) {
  const d = new Date(ts ?? NaN);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(getLocale(), options);
}

/** Milliseconds as the two largest units. The unit symbols are the same in every language. */
export function took(ms) {
  const s = Math.round((ms || 0) / 1000);
  if (s < 60) return `${s} s`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
  const m = Math.floor((s % 3600) / 60);
  return m ? `${Math.floor(s / 3600)} h ${m} min` : `${Math.floor(s / 3600)} h`;
}

export const tone = (v, good = 70, ok = 45) => (v == null ? 'slate' : v >= good ? 'emerald' : v >= ok ? 'amber' : 'rose');
export const TONE_TEXT = { emerald: 'text-emerald-300', amber: 'text-amber-300', rose: 'text-rose-300', slate: 'text-slate-400' };
export const TONE_PILL = { emerald: 'bg-emerald-500/15 text-emerald-300', amber: 'bg-amber-500/15 text-amber-300', rose: 'bg-rose-500/15 text-rose-300', slate: 'bg-slate-500/15 text-slate-400' };

/** The colour of the way a run ended. Its words are in runs/states.js. */
export const RUN_ACCENT = { running: 'sky', committed: 'emerald', promoted: 'emerald', rolled_back: 'amber', error: 'rose' };
export const kept = (run) => run.status === 'committed' || run.status === 'promoted';

/** What the health score is made of. Each part goes from 0 to 100, and higher is better. */
export const HEALTH_PARTS = {
  structure: 'Code outside huge files',
  complexity: 'Simplicity of the code',
  testRatio: 'Number of test files',
  sizeSpread: 'Files of a sensible size',
};

/** The checks that give a run its score. */
export const CHECKS = [
  { id: 'review', label: 'Review', accent: 'sky', hint: 'A model reads the change and compares it with what was asked.' },
  { id: 'security', label: 'Security', accent: 'rose', hint: 'Looks for secrets and weakened protections.' },
  { id: 'regression', label: 'Regression', accent: 'amber', hint: 'Checks that nothing other code relies on was removed.' },
  { id: 'test', label: 'Tests', accent: 'emerald', hint: 'Runs the tests of the project.' },
  { id: 'workbench', label: 'Boot check', accent: 'violet', hint: 'Starts the app and sees whether it answers. Not counted when there is no app to start.' },
];

/** One card: a title, an optional way to the page with the detail, and the content. */
export function Panel({ title, note, onOpen, openLabel, level = 3, className = '', children }) {
  const id = useId();
  const H = `h${level}`;
  return (
    <section className={`card min-w-0 p-4 ${className}`} aria-labelledby={id}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <H id={id} className="text-[13px] font-medium text-slate-200">{title}</H>
        {note && <span className="text-[11px] text-slate-500">{note}</span>}
        <div className="flex-1" />
        {onOpen && <button type="button" onClick={onOpen} className="btn-ghost">{openLabel} <Icon name="chevron-right" /></button>}
      </div>
      {children}
    </section>
  );
}

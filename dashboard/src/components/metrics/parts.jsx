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

export const tone = (v, good = 70, ok = 45) => (v == null ? 'slate' : v >= good ? 'good' : v >= ok ? 'warn' : 'bad');
export const TONE_TEXT = { good: 'text-good', warn: 'text-warn', bad: 'text-bad', slate: 'text-slate-400' };
export const TONE_PILL = { good: 'bg-good-soft text-good', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', slate: 'bg-slate-500/15 text-slate-400' };

/** The colour of the way a run ended. Its words are in runs/states.js. */
export const RUN_ACCENT = { running: 'info', committed: 'good', promoted: 'good', rolled_back: 'warn', error: 'bad' };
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
  { id: 'review', label: 'Review', accent: 'info', hint: 'A model reads the change and compares it with what was asked.' },
  { id: 'security', label: 'Security', accent: 'bad', hint: 'Looks for secrets and weakened protections.' },
  { id: 'regression', label: 'Regression', accent: 'warn', hint: 'Checks that nothing other code relies on was removed.' },
  { id: 'test', label: 'Tests', accent: 'good', hint: 'Runs the tests of the project.' },
  { id: 'workbench', label: 'Boot check', accent: 'cat-2', hint: 'Starts the app and sees whether it answers. Not counted when there is no app to start.' },
];

/** One card: a title, an optional way to the page with the detail, and the content. */
const RANK = { main: 'card-main', quiet: 'card-quiet' };

/** `rank` says how much a panel matters: "main" for the one the page is about, "quiet" for what only helps. */
export function Panel({ title, note, onOpen, openLabel, level = 3, rank, className = '', children }) {
  const id = useId();
  const H = `h${level}`;
  return (
    <section className={`${RANK[rank] || 'card'} min-w-0 p-4 ${className}`} aria-labelledby={id}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <H id={id} className="card-title">{title}</H>
        {note && <span className="text-note text-slate-500">{note}</span>}
        <div className="flex-1" />
        {onOpen && <button type="button" onClick={onOpen} className="btn-ghost panel-open">{openLabel} <Icon name="chevron-right" /></button>}
      </div>
      {children}
    </section>
  );
}

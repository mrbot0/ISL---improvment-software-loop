import { Fragment } from 'react';
import { exact } from '../dates.js';
import { t as tr } from '../i18n.js';
import Icon from './Icon.jsx';

/**
 * The fields of work, each with its colour: the same agent has the same colour in the list, on its page and in a run. What is
 * close has the same one, so there are as many as the eye tells apart.
 */
export const AREAS = {
  ux: { label: 'UX & design', tint: 'text-cat-5' },
  frontend: { label: 'Frontend', tint: 'text-cat-5' },
  backend: { label: 'Backend & API', tint: 'text-cat-1' },
  architecture: { label: 'Architecture', tint: 'text-cat-2' },
  security: { label: 'Security', tint: 'text-cat-4' },
  performance: { label: 'Performance', tint: 'text-cat-6' },
  tests: { label: 'Tests', tint: 'text-cat-3' },
  infra: { label: 'Infra & deploy', tint: 'text-cat-7' },
  docs: { label: 'Docs', tint: 'text-cat-8' },
  research: { label: 'Online research', tint: 'text-cat-8' },
};
const SIGNS = {
  security: ['shield', 'security'],
  tests: ['flask', 'tests'],
  performance: ['bolt', 'performance'],
  quality: ['broom', 'architecture'],
  frontend: ['person', 'frontend'],
  services: ['link', 'backend'],
  workbench: ['wrench', 'infra'],
  research: ['globe', 'research'],
  resilience: ['health', 'backend'],
  compliance: ['clipboard', 'security'],
  docs: ['edit', 'docs'],
  infra: ['rocket', 'infra'],
  refactor: ['bricks', 'architecture'],
  ux: ['spark', 'ux'],
  database: ['database', 'backend'],
  dependencies: ['box', 'infra'],
  observability: ['pulse', 'infra'],
  i18n: ['globe', 'frontend'],
  privacy: ['lock', 'security'],
  api: ['code', 'backend'],
  upgrade: ['up', 'architecture'],
  debugger: ['target', 'tests'],
};
export const AGENT_META = Object.fromEntries(Object.entries(SIGNS).map(([id, [icon, area]]) => [id, { icon, area, tint: AREAS[area].tint }]));

const PILLS = {
  good: ['bg-good-soft text-good', 'check'], warn: ['bg-warn-soft text-warn', 'alert'], bad: ['bg-bad-soft text-bad', 'x'],
  info: ['bg-info-soft text-info', 'dot'], quiet: ['bg-slate-500/15 text-slate-300', null],
};

/**
 * A state, as an icon and a word: who does not tell the colours apart still has the icon. The word starts with a
 * capital here, so the same word can be used inside a sentence. `asIs` is for a name that is not ours to change.
 */
export function Pill({ tone = 'quiet', icon, asIs = false, className = '', children, ...rest }) {
  const [colours, own] = PILLS[tone] || PILLS.quiet;
  const drawn = icon === undefined ? own : icon;
  return (
    <span className={`pill ${colours} ${className}`} {...rest}>
      {drawn && <Icon name={drawn} />}
      <span className={`min-w-0 truncate ${asIs ? '' : 'first-letter:uppercase'}`}>{children}</span>
    </span>
  );
}

const SEVERITY_STYLES = {
  critical: 'bad',
  high: 'bad',
  medium: 'warn',
  low: 'quiet',
};

export const SeverityPill = ({ severity }) => (
  <Pill tone={SEVERITY_STYLES[severity] ?? SEVERITY_STYLES.low}>{tr(severity)}</Pill>
);

export const Churn = ({ additions, deletions }) => (
  <span className="font-mono text-note">
    <span className="text-good">+{additions}</span>
    <span className="text-slate-600">/</span>
    <span className="text-bad">−{deletions}</span>
  </span>
);

/**
 * How long ago something happened, also in the middle of a sentence (`filled`): the exact moment, with its time zone, is one step away.
 * `none` is what is said when it never did.
 */
export const Ago = ({ ts, none, className = '' }) => (Number(ts) > 0
  ? <time className={`whitespace-nowrap ${className}`} dateTime={new Date(Number(ts)).toISOString()} title={exact(ts)}>{ago(ts)}</time>
  : ago(ts, none));
/** The same for a cell of a table, where what never happened is a dash. */
export const When = ({ ts }) => (Number(ts) > 0 ? <Ago ts={ts} /> : '—');

/** A sentence with pieces of the page in it: `filled(tr('read {when}'), { when: <Ago ts={at} /> })`. */
export const filled = (text, parts) => text.split(/\{(\w+)\}/).map((piece, i) => (i % 2 ? <Fragment key={i}>{piece in parts ? parts[piece] : `{${piece}}`}</Fragment> : piece));
/** One after the other on a line, with a dot between them. What is not there is left out. */
export const dotted = (parts) => parts.filter(Boolean).map((part, i) => <Fragment key={i}>{i > 0 && ' · '}{part}</Fragment>);

export function ago(ts, fallback = 'never') {
  /*
   * A MISSING TIMESTAMP MUST NOT RENDER AS A NUMBER.
   *
   * `Date.now() - undefined` is NaN, every comparison against NaN is false, and the function fell
   * through to its last line — printing **"NaNd ago"** on screen. Compliance showed exactly that for
   * "Last run" before an audit had ever been run: the honest answer is "never", and instead the page
   * showed a broken number that looks like a bug in the product rather than an absent value.
   *
   * There are 29 call sites across 22 files, and any of them can be handed a null timestamp by an
   * endpoint that has nothing to report yet — so the guard belongs here, once, not at each caller.
   */
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return tr(fallback);

  const s = Math.floor((Date.now() - n) / 1000);
  // A timestamp in the future is a clock skew between the server and the browser, not a negative
  // age. Clamping to 0 said "0s ago", which is at least true.
  if (s < 0) return tr('just now');
  if (s < 60) return tr('{n}s ago', { n: s });
  if (s < 3600) return tr('{n}m ago', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('{n}h ago', { n: Math.floor(s / 3600) });
  return tr('{n}d ago', { n: Math.floor(s / 86400) });
}

const COUNT_TONES = {
  alert: 'bg-bad-soft text-bad',
  warn: 'bg-warn-soft text-warn',
  info: 'bg-ink-700 text-white',
};

/** How many things on a page want attention, and how much. Never colour alone: the number is the message. */
export function Count({ n, tone = 'info', className = '' }) {
  if (!(n > 0)) return null;
  return <span className={`rounded-full px-1.5 text-note font-bold leading-4 tabular-nums ${COUNT_TONES[tone] || COUNT_TONES.info} ${className}`}>{n > 99 ? '99+' : n}</span>;
}

export const Spinner = ({ className = '' }) => (
  <svg className={`h-3.5 w-3.5 animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
    <path className="opacity-90" d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

/** How a run ended: the tone of its pill. */
export const ITER_STATUS = {
  running: 'info',
  committed: 'good',
  rolled_back: 'warn',
  rejected: 'quiet',
  promoted: 'good',
  empty: 'quiet',
  error: 'bad',
  interrupted: 'quiet',
};

/**
 * The empty state. Pass children for a one-liner, or icon/title/hint when the
 * emptiness deserves an explanation — "nothing here" is rarely the whole story,
 * and an operator staring at a blank panel wants to know whether that is good news.
 */
/**
 * There is nothing to show: why, and what to do about it. `action` is the button that starts things, `{ label, onClick, icon }`;
 * who reads may not have the right to press it, and then it is left out by who calls.
 */
export const Empty = ({ children, icon, title, hint, action }) => (
  <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 px-6 py-6 text-center">
    {icon && <div className="text-slate-600"><Icon name={icon} size="big" /></div>}
    {title && <div className="text-lead font-medium text-slate-400">{title}</div>}
    {hint && <div className="max-w-md text-body leading-relaxed text-slate-500">{hint}</div>}
    {children && <div className="text-body text-slate-500">{children}</div>}
    {action && <button type="button" className="btn-ghost mt-1" onClick={action.onClick}>{action.icon && <Icon name={action.icon} />} {action.label}</button>}
  </div>
);

/**
 * The one page header every view should use (ISL_Frontend §1). An h2: the page itself is named by the
 * h1 in the top bar. A title, an optional
 * one-line description, and an actions slot. Keeps titles/spacing consistent instead of
 * each view hand-rolling its own heading.
 */
export const PageHeader = ({ title, subtitle, children }) => (
  <div className="flex flex-wrap items-start justify-between gap-2">
    <div className="min-w-0">
      <h2 className="page-title">{title}</h2>
      {subtitle && <p className="page-sub">{subtitle}</p>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);

/**
 * The header every panel already draws by hand (ISL_Frontend §1 P0).
 *
 * `<div className="card-head"><span className="card-title">…</span><div className="flex-1" />…</div>`
 * appears **50 times across 19 views**. The CSS was already shared, so this is not about styling —
 * it is about two things the copies get wrong identically:
 *
 *   1. `<span>` IS NOT A HEADING. Fifty panel titles were spans, so a screen-reader user navigating
 *      the dashboard by heading found nothing below the page title. axe does not flag this (a span
 *      is not a heading out of order, it is simply absent), which is exactly why it survived an
 *      automated audit and needed someone to look.
 *   2. The `flex-1` spacer that pushes actions right was hand-written every time, and forgetting it
 *      silently left-aligns a panel's controls.
 *
 * `level` exists because heading order has to make sense per page: a panel inside a section may need
 * an h3 where a top-level panel wants an h2.
 */
export const CardHead = ({ title, level = 2, children, className = '' }) => {
  const H = `h${Math.min(6, Math.max(2, level))}`;
  return (
    <div className={`card-head ${className}`}>
      <H className="card-title">{title}</H>
      {children != null && <><div className="flex-1" />{children}</>}
    </div>
  );
};

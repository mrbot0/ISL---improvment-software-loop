import About from './About.jsx';
import Icon from './Icon.jsx';
import { SaveChart } from './Saved.jsx';
import { describe } from './charts/Lines.jsx';
import { NoData, accentRgb, figure, sentences, shown } from './charts/look.jsx';
import { movedBy } from './charts/scale.js';
import { t as tr } from '../i18n.js';

/**
 * Dependency-free SVG charts. Kept deliberately small and self-contained — the
 * whole system avoids heavyweight deps, and a chart lib would dwarf everything else.
 * Colours come from CSS variables so light/dark and accents stay consistent.
 *
 * Every chart is an image with a sentence: who cannot see it hears the real figures, not "chart".
 */

export { AreaChart } from './charts/Lines.jsx';
export { accentRgb };

/** Horizontal bars, one per row. `max` is the end of the scale, `format` how a figure is written. */
export function BarChart({ rows = [], label, max, format = shown, className = '', saved = true, tall }) {
  if (!rows.length) return <NoData className={className} />;
  const top = max ?? Math.max(1, ...rows.map((r) => figure(r.value)));
  const said = (r) => tr('{name}: {value}', { name: r.label, value: format(r.value) });
  return (
    <div className={`${tall ? 'flex flex-1 flex-col' : ''} ${className}`}>
    <div role="img" aria-label={sentences(label, ...rows.map(said))} className={tall ? 'flex flex-1 flex-col justify-around gap-2' : 'space-y-2'}>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 text-body">
          <span className="w-28 shrink-0 truncate text-slate-400 sm:w-40" title={r.label}>{r.label}</span>
          <div className="relative h-4 min-w-0 flex-1 overflow-hidden rounded bg-ink-800">
            <div
              className="absolute inset-y-0 left-0 rounded"
              style={{ width: `${Math.min(100, Math.max(0, (figure(r.value) / top) * 100))}%`, background: accentRgb(r.accent, 0.33), borderRight: `2px solid ${accentRgb(r.accent)}` }}
            />
          </div>
          <span className="min-w-[2.5rem] shrink-0 text-right tabular-nums text-slate-300">{format(r.value)}</span>
        </div>
      ))}
    </div>
    {saved && <SaveChart colourOf={accentRgb} chart={{ kind: 'bars', title: label, max, rows: rows.map((r) => ({ ...r, shown: format(r.value) })) }} />}
    </div>
  );
}

/** How a total is divided: a ring, and next to it the words and the figures. Empty parts are left out. */
export function Donut({ segments = [], size = 132, thickness = 16, label, centerLabel, centerValue, unit = '' }) {
  const parts = segments.filter((s) => figure(s.value) > 0);
  const total = parts.reduce((a, s) => a + figure(s.value), 0);
  if (!parts.length) return <NoData style={{ minHeight: size }} />;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div
        role="img"
        aria-label={sentences(label, ...parts.map((s) => tr('{name}: {value}', { name: s.label, value: `${shown(s.value)}${unit}` })))}
        className="relative grid shrink-0 place-items-center"
        style={{ width: size, height: size }}
      >
        <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" style={{ width: size, height: size }} aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--ink-800))" strokeWidth={thickness} />
          {parts.map((s) => {
            const len = (figure(s.value) / total) * c;
            const ring = (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={accentRgb(s.accent)}
                strokeWidth={thickness}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
              />
            );
            offset += len;
            return ring;
          })}
        </svg>
        <div className="absolute text-center">
          <div className="text-title font-semibold tabular-nums text-white">{centerValue ?? shown(total)}</div>
          {centerLabel && <div className="text-note text-slate-500">{centerLabel}</div>}
        </div>
      </div>
      {/* The same figures as the sentence above, for who can see them. */}
      <ul aria-hidden="true" className="min-w-[9rem] flex-1 space-y-2 text-body">
        {parts.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded" style={{ background: accentRgb(s.accent) }} />
            <span className="min-w-0 flex-1 truncate text-slate-400">{s.label}</span>
            <span className="tabular-nums text-slate-300">{shown(s.value)}{unit}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A tiny inline line. Below two points there is no trend, and nothing is drawn. */
export function Sparkline({ data = [], accent = 'slate', width = 96, height = 24, label }) {
  if (data.length < 2) return null;
  const values = data.map(figure);
  const max = Math.max(1, ...values);
  const y = (v) => height - (v / max) * (height - 2) - 1;
  const colour = accentRgb(accent);
  return (
    <svg role="img" aria-label={describe(label || tr('Trend'), values)} viewBox={`0 0 ${width} ${height}`} width={width} height={height} preserveAspectRatio="none" className="overflow-visible">
      <polyline points={values.map((v, i) => `${(i / (values.length - 1)) * width},${y(v)}`).join(' ')} fill="none" stroke={colour} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />
      <circle cx={width} cy={y(values.at(-1))} r="1.8" fill={colour} />
    </svg>
  );
}

/**
 * How a figure moved since the period before. The arrow says which way; the colour, whether it is good: `better` is the way
 * one hopes for, and without it moving is only moving. `points` is for what is already out of a hundred.
 */
export function Change({ now, before, better, points = false, format = shown }) {
  const m = movedBy(now, before, points);
  if (!m) return null;
  const tone = m.way === 'same' || !better ? 'text-slate-400' : m.way === better ? 'text-good' : 'text-bad';
  const by = m.by === null ? null : points ? shown(Math.abs(m.by)) : `${shown(Math.abs(m.by))}%`;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      {m.way === 'same'
        ? <span className="text-slate-400">{tr('the same as before')}</span>
        : <span className={`inline-flex items-center gap-1 font-medium tabular-nums ${tone}`}><Icon name={m.way === 'up' ? 'up' : 'down'} label={m.way === 'up' ? tr('more than before') : tr('less than before')} />{by}</span>}
      {m.way !== 'same' && <span className="text-slate-500">{tr('before: {value}', { value: format(before) })}</span>}
    </span>
  );
}

/** The figures at the top of a page: as many in a row as there is room for, all of the same width. */
export const Figures = ({ children }) => <dl className="figures">{children}</dl>;

/**
 * One figure: its name, the value with its `unit` beside it, smaller, how it moved and a line that says what it means.
 * It is the only card for a number, so what one learns to read on a page is read the same on the others. It goes in `Figures`.
 * `flat` is for the ones inside a panel, which has its own edge. `about` is where the number comes from (`numbers.js`), and
 * `at` when it was measured, if it is not worked out now.
 */
export function Kpi({ label, value, unit, sub, accent = 'slate', icon, spark, change, flat, about, at }) {
  return (
    <div className={flat ? 'min-w-0 rounded-lg bg-ink-800/40 px-3 py-2' : 'card min-w-0 p-3.5'}>
      <dt className="flex items-center justify-between gap-2 text-note text-slate-400"><span className="flex min-w-0 items-center gap-1">{label}<About of={about} name={label} at={at} /></span>{icon && <span className="text-lead text-slate-500"><Icon name={icon} /></span>}</dt>
      <dd className="mt-1 flex items-end justify-between gap-2">
        <div className={`truncate font-semibold tabular-nums text-white ${flat ? 'text-title' : 'text-figure'}`} style={accent === 'slate' ? undefined : { color: accentRgb(accent) }}><span>{value}</span>{unit && <span className="ml-1 text-body font-normal text-slate-500">{unit}</span>}</div>
        {spark?.length > 1 && <Sparkline data={spark} accent={accent} label={label} />}
      </dd>
      {change && <dd className="mt-0.5 text-note"><Change {...change} /></dd>}
      {sub && <dd className="mt-0.5 text-note text-slate-500">{sub}</dd>}
    </div>
  );
}

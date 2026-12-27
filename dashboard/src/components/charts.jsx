import Icon from './Icon.jsx';
import { SaveChart } from './Saved.jsx';
import { getLocale, t as tr } from '../i18n.js';

/**
 * Dependency-free SVG charts. Kept deliberately small and self-contained — the
 * whole system avoids heavyweight deps, and a chart lib would dwarf everything else.
 * Colours come from CSS variables so light/dark and accents stay consistent.
 *
 * Every chart is an image with a sentence: who cannot see it hears the real figures, not "chart".
 */

// On the light theme figures and lines take the darker colour that words use there.
const ACCENT = {
  emerald: 'var(--tint-emerald, 52 211 153)',
  amber: 'var(--tint-amber, 251 191 36)',
  rose: 'var(--tint-rose, 251 113 133)',
  sky: 'var(--tint-sky, 56 189 248)',
  violet: 'var(--tint-violet, 167 139 250)',
  teal: 'var(--tint-teal, 45 212 191)',
  slate: 'var(--slate-500)',
};
/** A status colour by name, for the places a class cannot reach (SVG, computed styles). */
export const accentRgb = (name, alpha = 1) => `rgb(${ACCENT[name] ?? ACCENT.slate} / ${alpha})`;

const figure = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const shown = (v) => figure(v).toLocaleString(getLocale(), { maximumFractionDigits: 1 });
const sentences = (...parts) => parts.filter(Boolean).join('. ');
const NoData = ({ className = '', style }) => <div className={`grid place-items-center py-4 text-[12px] text-slate-500 ${className}`} style={style}>{tr('No data yet')}</div>;

/** One series, as a sentence. A single reading has no trend to describe. */
function describe(name, values) {
  if (values.length < 2) return tr('{name}: {value}', { name, value: shown(values[0]) });
  return tr('{name}: from {first} to {last}, lowest {low}, highest {high}', {
    name, first: shown(values[0]), last: shown(values.at(-1)), low: shown(Math.min(...values)), high: shown(Math.max(...values)),
  });
}

/**
 * One or more lines over the same points.
 * @param series [{ key, accent, label }]
 * @param label what the chart is about, for a screen reader
 * @param ends the words under the first and the last point
 * @param max the top of the scale, when it has one (a score out of 100)
 * @param marks the points where something changed: a dashed line stands there
 */
export function AreaChart({ data, series = [], height = 120, label, ends, max, marks = [], className = '', saved = true }) {
  if (!data?.length) return <NoData className={className} style={{ height }} />;
  const w = 600;
  const pad = { top: 8, right: 8, bottom: 6, left: 8 };
  const iw = w - pad.left - pad.right;
  const ih = height - pad.top - pad.bottom;
  const top = max ?? Math.max(1, ...data.flatMap((d) => series.map((s) => figure(d[s.key]))));
  const x = (i) => pad.left + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v) => pad.top + ih - (Math.min(top, Math.max(0, figure(v))) / top) * ih;
  const floor = pad.top + ih;

  return (
    <div className={className}>
      <svg role="img" aria-label={sentences(label, ...series.map((s) => describe(s.label || s.key, data.map((d) => figure(d[s.key])))))} viewBox={`0 0 ${w} ${height}`} className="w-full" preserveAspectRatio="none" style={{ height }}>
        {[0, 0.5, 1].map((f) => (
          <line key={f} x1={pad.left} x2={w - pad.right} y1={pad.top + ih * f} y2={pad.top + ih * f} stroke="rgb(var(--ink-700))" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {marks.map((i) => <line key={i} data-mark x1={x(i)} x2={x(i)} y1={pad.top} y2={floor} stroke={accentRgb('amber')} strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />)}
        {series.map((s) => {
          const colour = accentRgb(s.accent);
          const pts = data.map((d, i) => `${x(i)},${y(d[s.key])}`);
          // One reading is a level, not a line: drawn as a short dash, because a dot would be stretched.
          if (pts.length === 1) return <line key={s.key} x1={x(0) - 12} x2={x(0) + 12} y1={y(data[0][s.key])} y2={y(data[0][s.key])} stroke={colour} strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />;
          return (
            <g key={s.key}>
              <path d={`M ${x(0)},${floor} L ${pts.join(' L ')} L ${x(data.length - 1)},${floor} Z`} fill={colour} opacity="0.12" />
              <polyline points={pts.join(' ')} fill="none" stroke={colour} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}
      </svg>
      {ends && <div className="mt-1 flex justify-between gap-2 text-[11px] text-slate-500"><span>{ends[0]}</span>{data.length > 1 && <span>{ends[1]}</span>}</div>}
      {saved && <SaveChart colourOf={accentRgb} chart={{ kind: 'lines', title: label, rows: data, series, max, ends }} />}
    </div>
  );
}

/** Horizontal bars, one per row. `max` is the end of the scale, `format` how a figure is written. */
export function BarChart({ rows = [], label, max, format = shown, className = '', saved = true }) {
  if (!rows.length) return <NoData className={className} />;
  const top = max ?? Math.max(1, ...rows.map((r) => figure(r.value)));
  const said = (r) => tr('{name}: {value}', { name: r.label, value: format(r.value) });
  return (
    <div className={className}>
    <div role="img" aria-label={sentences(label, ...rows.map(said))} className="space-y-2">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 text-[12px]">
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
          <div className="text-lg font-semibold tabular-nums text-white">{centerValue ?? shown(total)}</div>
          {centerLabel && <div className="text-[11px] text-slate-500">{centerLabel}</div>}
        </div>
      </div>
      {/* The same figures as the sentence above, for who can see them. */}
      <ul aria-hidden="true" className="min-w-[9rem] flex-1 space-y-1.5 text-[12px]">
        {parts.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: accentRgb(s.accent) }} />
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

/** A figure with its name, and a line that says what it means. */
export function Kpi({ label, value, sub, accent = 'slate', icon, spark }) {
  return (
    <div className="card min-w-0 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400">{label}</span>
        {icon && <span className="text-sm text-slate-500"><Icon name={icon} /></span>}
      </div>
      <div className="mt-1 flex items-end justify-between gap-2">
        <div className="truncate text-2xl font-semibold tabular-nums text-white" style={accent === 'slate' ? undefined : { color: accentRgb(accent) }}>{value}</div>
        {spark?.length > 1 && <Sparkline data={spark} accent={accent} label={label} />}
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

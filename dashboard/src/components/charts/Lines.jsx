import { useMemo, useRef, useState } from 'react';
import Icon from '../Icon.jsx';
import { SaveChart } from '../Saved.jsx';
import Table from '../table/Table.jsx';
import { t as tr } from '../../i18n.js';
import { NoData, accentRgb, sentences, shown } from './look.jsx';
import { known, momentOf, namedPoints, nearest, placeOfMoment, placesOf, stretchesOf, ticksOf } from './scale.js';

const KIND = { release: 'rocket', undone: 'undo', model: 'model', instructions: 'edit', rules: 'scale' };
const TOGETHER = 0.03; // two things that happened this near each other share one sign

/** One line, as a sentence. A single reading has no trend to describe. */
export function describe(name, all, format = shown) {
  const values = all.map(known).filter((v) => v !== null);
  if (!values.length) return tr('{name}: {value}', { name, value: '—' });
  if (values.length < 2) return tr('{name}: {value}', { name, value: format(values[0]) });
  return tr('{name}: from {first} to {last}, lowest {low}, highest {high}', { name, first: format(values[0]), last: format(values.at(-1)), low: format(Math.min(...values)), high: format(Math.max(...values)) });
}

/**
 * One or more lines over the same points, with their scale written beside them.
 *
 * The exact figure of a point is under the pointer, under a finger, and under the arrows of the keyboard: a line says how
 * something moved, and then somebody asks how much it was on that day.
 *
 * @param {object[]} data  the points, each with its figures and, when it has one, its moment (`t` or `ts`)
 * @param {{ key: string, label: string, accent: string }[]} series
 * @param {(d: object) => string} at  how a point is called: its day, its number
 * @param {{ from: number, to: number }} [span]  the stretch of time that is shown; without it the points are one after the other
 * @param {number} [max]  the top of the scale, when it has one (a score out of 100)
 * @param {(v: number) => string} [format]
 * @param {{ value: number, label: string }} [goal]  a line to reach, or not to go over
 * @param {{ t: number, kind: string, text: string, day: string }[]} [marks]  what happened meanwhile
 * @param {{ rows: object[], label: string }} [before]  the same stretch of time, earlier: `rows` already moved onto this one
 * @param {(d: object) => void} [onPoint]  and `pointHint`, what a press on a point does
 */
export function AreaChart({ data, series = [], at, span, max, height = 140, label, format = shown, goal, marks = [], before, onPoint, pointHint, className = '', saved = true }) {
  const [on, setOn] = useState(null);
  const [numbers, setNumbers] = useState(false);
  const finger = useRef(null);
  const plot = useRef(null);
  const rows = data || [];
  const places = useMemo(() => placesOf(rows, span), [rows, span]);
  if (!rows.length || !series.length) return <NoData className={className} style={{ height }} />;

  const figures = [...rows.flatMap((d) => series.map((s) => known(d[s.key]))), ...(before?.rows || []).map((d) => known(d[series[0].key])), known(goal?.value)].filter((v) => v !== null);
  const ticks = ticksOf(max ?? Math.max(0, ...figures), height < 100 ? 2 : height < 200 ? 4 : 5, figures.every(Number.isInteger));
  const top = max ?? ticks.at(-1);
  const down = (v) => 100 - (Math.min(top, Math.max(0, v)) / top) * 100; // in hundredths of the height
  const nameOf = (d, i) => (at ? at(d) : `${i + 1}`);
  const beforePlaces = before?.rows.length ? placesOf(before.rows, span) : [];
  const happened = together(marks.map((m) => ({ ...m, place: placeOfMoment(m.t, rows, places, span) })).filter((m) => m.place !== null));
  const near = (i) => happened.flatMap((g) => (nearest(places, g.place) === i ? g.marks : []));
  const earlier = (i) => (beforePlaces.length ? before.rows[nearest(beforePlaces, places[i])] : null);

  const move = (e) => {
    const box = plot.current.getBoundingClientRect();
    if (box.width) setOn(nearest(places, (e.clientX - box.left) / box.width));
  };
  const open = (i) => { if (onPoint && i !== null) onPoint(rows[i], i); };
  const keys = (e) => {
    const from = on ?? rows.length - 1;
    const to = { ArrowRight: from + 1, ArrowUp: from + 1, ArrowLeft: from - 1, ArrowDown: from - 1, Home: 0, End: rows.length - 1, PageUp: from + 7, PageDown: from - 7 }[e.key];
    if (to !== undefined) { e.preventDefault(); setOn(Math.min(rows.length - 1, Math.max(0, to))); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(from); } else if (e.key === 'Escape' && on !== null) { e.stopPropagation(); setOn(null); }
  };
  const spoken = (i) => [nameOf(rows[i], i), ...series.map((s) => tr('{name}: {value}', { name: s.label || s.key, value: known(rows[i][s.key]) === null ? tr('not measured') : format(rows[i][s.key]) })), ...near(i).map((m) => m.text)].join('. ');

  return (
    <div className={className}>
      <div className="flex gap-2">
        <div className="relative shrink-0 text-right text-note leading-none tabular-nums text-slate-500" style={{ height }} aria-hidden="true">
          <span className="invisible">{ticks.map(format).reduce((a, b) => (b.length > a.length ? b : a), '')}</span>
          {ticks.map((v) => <span key={v} className="absolute right-0 -translate-y-1/2 whitespace-nowrap" style={{ top: `${down(v)}%` }}>{format(v)}</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div ref={plot} className="relative" style={{ height }}>
            <svg role="img" aria-label={sentences(label, ...series.map((s) => describe(s.label || s.key, rows.map((d) => d[s.key]), format)), goal && tr('{name}: {value}', { name: goal.label, value: format(goal.value) }))} viewBox="0 0 1000 100" className="absolute inset-0 h-full w-full overflow-visible" preserveAspectRatio="none">
              {ticks.map((v) => <line key={v} x1="0" x2="1000" y1={down(v)} y2={down(v)} stroke="rgb(var(--ink-700))" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
              {happened.map((g) => <line key={g.place} data-mark x1={g.place * 1000} x2={g.place * 1000} y1="0" y2="100" stroke="rgb(var(--slate-500) / 0.45)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
              {before && <Line values={before.rows.map((d) => known(d[series[0].key]))} places={beforePlaces} down={down} colour={accentRgb(series[0].accent, 0.45)} thin />}
              {goal && <line data-goal x1="0" x2="1000" y1={down(goal.value)} y2={down(goal.value)} stroke="rgb(var(--slate-300))" strokeWidth="1.5" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
              {series.map((s) => <Line key={s.key} values={rows.map((d) => known(d[s.key]))} places={places} down={down} colour={accentRgb(s.accent)} filled={series.length === 1} />)}
              {on !== null && <line x1={places[on] * 1000} x2={places[on] * 1000} y1="0" y2="100" stroke="rgb(var(--slate-300))" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
            </svg>
            {/* A lone figure between two holes, and the ones being read, are dots: a line of one point cannot be seen. */}
            {series.map((s) => stretchesOf(rows.map((d) => known(d[s.key]))).filter((x) => x.length === 1).map(([i]) => <Dot key={`${s.key}${i}`} x={places[i]} y={down(known(rows[i][s.key]))} accent={s.accent} />))}
            {on !== null && series.map((s) => known(rows[on][s.key]) !== null && <Dot key={s.key} x={places[on]} y={down(known(rows[on][s.key]))} accent={s.accent} />)}
            <div
              role="slider" tabIndex={0} aria-label={label ? tr('{name}, point by point', { name: label }) : tr('Point by point')}
              aria-valuemin={1} aria-valuemax={rows.length} aria-valuenow={(on ?? rows.length - 1) + 1} aria-valuetext={spoken(on ?? rows.length - 1)}
              className={`absolute inset-0 rounded ${onPoint ? 'cursor-pointer' : 'cursor-crosshair'}`} style={{ touchAction: 'pan-y' }}
              onPointerMove={move}
              onPointerDown={(e) => { finger.current = e.pointerType === 'touch' ? { was: on } : null; move(e); }}
              onPointerLeave={(e) => { if (e.pointerType !== 'touch') setOn(null); }}
              onClick={() => { if (!finger.current || finger.current.was === on) open(on); }} // with a finger the first touch reads, the second opens
              onFocus={() => setOn((i) => i ?? rows.length - 1)} onBlur={() => setOn(null)} onKeyDown={keys}
            />
            {on !== null && (
              <div aria-hidden="true" data-reading className="pointer-events-none absolute top-0 z-20 w-max max-w-[16rem] rounded-lg border border-ink-600 bg-ink-850 px-2.5 py-1.5 text-note shadow-lift" style={places[on] > 0.5 ? { right: `calc(${(1 - places[on]) * 100}% + 10px)` } : { left: `calc(${places[on] * 100}% + 10px)` }}>
                <p className="text-slate-400">{nameOf(rows[on], on)}</p>
                {series.map((s) => <Reading key={s.key} accent={s.accent} value={known(rows[on][s.key]) === null ? tr('not measured') : format(rows[on][s.key])} name={s.label} />)}
                {earlier(on) && known(earlier(on)[series[0].key]) !== null && <Reading accent={series[0].accent} faint value={format(earlier(on)[series[0].key])} name={before.label} />}
                {near(on).slice(0, 4).map((m, i) => <p key={i} className="mt-0.5 flex items-start gap-2 text-slate-300"><Icon name={KIND[m.kind] || 'dot'} className="mt-0.5 shrink-0" />{m.text}</p>)}
                {near(on).length > 4 && <p className="text-slate-500">{tr('and {n} more', { n: near(on).length - 4 })}</p>}
                {onPoint && pointHint && <p className="mt-0.5 text-slate-500">{pointHint}</p>}
              </div>
            )}
          </div>
          <div aria-hidden="true" className="relative mt-1 h-4 text-note leading-4 text-slate-500">
            {happened.map((g) => <span key={g.place} className="absolute top-3.5 -translate-x-1/2 text-slate-400" style={{ left: `${g.place * 100}%` }}>{new Set(g.marks.map((m) => m.kind)).size > 1 ? <span className="rounded bg-ink-700 px-1 tabular-nums text-slate-300">{g.marks.length}</span> : <Icon name={KIND[g.marks[0].kind] || 'dot'} />}</span>)}
            {names(rows, places, nameOf).map(({ i, text, last }) => <span key={i} className={`absolute whitespace-nowrap ${i === 0 ? (rows.length === 1 ? '-translate-x-1/2' : '') : last ? '-translate-x-full' : 'hidden -translate-x-1/2 sm:inline'}`} style={{ left: `${places[i] * 100}%` }}>{text}</span>)}
          </div>
        </div>
      </div>
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${happened.length ? 'mt-4' : 'mt-1'}`}>
        {(series.length > 1 || before || goal) && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-note text-slate-400">
            {series.map((s) => <Key key={s.key} accent={s.accent}>{s.label}</Key>)}
            {before && <Key accent={series[0].accent} faint>{before.label}</Key>}
            {goal && <li className="inline-flex items-center gap-2"><span className="w-4 border-t-2 border-dashed border-slate-300" aria-hidden="true" />{tr('{name}: {value}', { name: goal.label, value: format(goal.value) })}</li>}
          </ul>
        )}
        {saved && <SaveChart colourOf={accentRgb} chart={{ kind: 'lines', title: label, rows, series, max: top, ticks, goal, places, format, names: names(rows, places, nameOf), called: nameOf }}>
          <button type="button" aria-expanded={numbers} className="inline-flex min-w-6 items-center justify-center gap-1 rounded text-note text-slate-500 hover:text-slate-200" onClick={() => setNumbers(!numbers)} aria-label={label ? tr('The numbers of "{name}"', { name: label }) : undefined}><Icon name="list" /> {tr('Numbers')}</button>
        </SaveChart>}
      </div>
      {numbers && (
        <div className="mt-2">
          <Table plain name={label || tr('Numbers')} maxHeight="16rem" rows={rows.map((d, i) => ({ d, i })).reverse()} rowKey={(r) => r.i} columns={[
            { key: 'at', label: tr('Point'), main: true, value: (r) => nameOf(r.d, r.i) },
            ...series.map((s) => ({ key: s.key, label: s.label, num: true, value: (r) => known(r.d[s.key]), render: (r) => (known(r.d[s.key]) === null ? '—' : format(r.d[s.key])) })),
          ]} />
        </div>
      )}
      {marks.length > 0 && <Happened marks={marks} />}
    </div>
  );
}

/** The names below the line, without saying twice a day that has two points. */
function names(rows, places, nameOf) {
  const picked = namedPoints(places);
  return picked.map((i, k) => ({ i, text: nameOf(rows[i], i), last: k > 0 && k === picked.length - 1 })).filter((n, k, all) => k === 0 || n.text !== all[k - 1].text);
}

function together(marks) {
  const out = [];
  for (const m of [...marks].sort((a, b) => a.place - b.place)) {
    const last = out.at(-1);
    if (last && m.place - last.place < TOGETHER) last.marks.push(m); else out.push({ place: m.place, marks: [m] });
  }
  return out;
}

function Line({ values, places, down, colour, filled, thin }) {
  return stretchesOf(values).filter((s) => s.length > 1).map((s) => {
    const points = s.map((i) => `${places[i] * 1000},${down(values[i])}`);
    return (
      <g key={s[0]}>
        {filled && <path d={`M ${places[s[0]] * 1000},100 L ${points.join(' L ')} L ${places[s.at(-1)] * 1000},100 Z`} fill={colour} opacity="0.1" />}
        <polyline points={points.join(' ')} fill="none" stroke={colour} strokeWidth={thin ? 1.5 : 2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </g>
    );
  });
}

const Dot = ({ x, y, accent }) => <span aria-hidden="true" data-dot className="pointer-events-none absolute z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-ink-900" style={{ left: `${x * 100}%`, top: `${y}%`, background: accentRgb(accent) }} />;

const Reading = ({ accent, value, name, faint }) => (
  <p className="flex items-center gap-2"><span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: accentRgb(accent, faint ? 0.45 : 1) }} /><strong className="font-semibold tabular-nums text-white">{value}</strong><span className="text-slate-400">{name}</span></p>
);

const Key = ({ accent, faint, children }) => <li className="inline-flex items-center gap-2"><span className="h-0.5 w-3 rounded-full" style={{ background: accentRgb(accent, faint ? 0.45 : 1) }} aria-hidden="true" />{children}</li>;

/** What the signs on the line stand for, in words: a sign is small, and a screen reader does not see it. */
function Happened({ marks }) {
  return (
    <details className="mt-1 text-note text-slate-400">
      <summary className="w-fit cursor-pointer rounded hover:text-slate-200">{marks.length === 1 ? tr('1 thing changed meanwhile') : tr('{n} things changed meanwhile', { n: marks.length })}</summary>
      <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
        {[...marks].sort((a, b) => b.t - a.t).map((m, i) => <li key={i} className="flex items-start gap-2"><Icon name={KIND[m.kind] || 'dot'} className="mt-0.5 shrink-0" /><span><span className="text-slate-500">{m.day}</span> {m.text}</span></li>)}
      </ul>
    </details>
  );
}

export { momentOf };

import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { AreaChart } from '../components/charts.jsx';
import Coverage from '../components/metrics/Coverage.jsx';
import ProjectMap from '../components/metrics/ProjectMap.jsx';
import { HEALTH_PARTS, Panel, TONE_TEXT, num, tone, when } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import Skeleton from '../components/Skeletons.jsx';
import { PageHeader, Pill } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Period from '../components/Period.jsx';
import { usePeriod } from '../components/period.js';
import { openRunsOf, shiftedOnto, useMoments } from '../components/charts/moments.js';
import { t as tr } from '../i18n.js';

const BAR = { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad', slate: 'bg-slate-500' };
// How each part is counted, for who asks where the number comes from.
const HOW = {
  structure: 'It goes down with the share of the code that is in files over 500 lines',
  complexity: 'It goes down with the average number of branches in a file',
  testRatio: 'It goes up with the test files, compared with the source files',
  sizeSpread: 'It goes down with how many files are over 500 lines',
};
const RISK = { high: 'bad', medium: 'warn', low: 'slate' };
const day = (ts) => when(ts, { dateStyle: 'medium' });

/** What ISL suggests for a file. The server sends one of a few fixed names. */
const RECIPE = { 'extract-component': 'Split the component', 'split-god-file': 'Split the file', 'reduce-complexity': 'Simplify it' };
const ACTION = { 'add tests': 'Add tests', 'refactor / split': 'Split it', harden: 'Make it sturdier' };

/**
 * Is the code getting better? One score, what it is made of, how it moved, and where to act first.
 *
 * The key is `health-index` and not `health`: that one is the state of the server, read by the top bar,
 * and sharing it once blanked this page.
 */
export default function Health({ toast }) {
  const [period] = usePeriod();
  const res = useResource(`health-index:${period.key}`, () => api.healthIndex(period.query), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="page">
      <PageHeader title={tr('Codebase health')} subtitle={tr('A score out of 100, worked out from the files and not from an opinion.')}><Period compared /></PageHeader>
      <Resource {...res} shape="page" rows={4} isEmpty={(h) => !h?.components}>
        {(h) => <Score h={h} period={period} />}
      </Resource>
      <ProjectMap />
      <Coverage toast={toast} />
      <Split toast={toast} />
      <Leverage />
    </div>
  );
}

function Score({ h, period }) {
  const moments = useMoments(period);
  const trend = h.trend || [];
  const past = period.to <= Date.now(); // a period that is over is judged by how it ended
  const score = past ? h.end : h.score;
  const f = h.facts || {};
  const since = trend.length ? day(trend[0].ts) : '';
  return (
    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
      <section className="card-main flex flex-col justify-center p-4 text-center" aria-label={tr('Health score')}>
        <div className={`font-display text-display leading-none tabular-nums ${TONE_TEXT[tone(score)]}`}>{score ?? '—'}</div>
        <div className="mt-1 text-body text-slate-500">{!past ? tr('out of 100') : score == null ? tr('not measured in this period') : tr('out of 100, on {date}', { date: day(trend.at(-1).ts) })}</div>
        {(trend.length > 0 || !past) && <p className="mt-3 text-body text-slate-400">{trendSentence(h.delta, since)}</p>}
      </section>

      <Panel title={tr('What it is made of')}>
        <ul className="space-y-3">
          {Object.entries(h.components).map(([k, v]) => (
            <li key={k}>
              <div className="flex justify-between gap-3 text-body">
                <span className="text-slate-400">{tr(HEALTH_PARTS[k] || k)}</span>
                <span className={`tabular-nums ${TONE_TEXT[tone(v)]}`}>{v}</span>
              </div>
              {h.weights?.[k] && <p className="text-note text-slate-500">{tr(HOW[k])} · {tr('{n}% of the score', { n: Math.round(h.weights[k] * 100) })}</p>}
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-800" aria-hidden="true"><div className={`h-full ${BAR[tone(v)]}`} style={{ width: `${v}%` }} /></div>
            </li>
          ))}
        </ul>
        {f.sourceFiles != null && (
          <p className="mt-3 text-note text-slate-500">
            {tr('{files} source files, {tests} test files, {big} files longer than 500 lines.', { files: num(f.sourceFiles), tests: num(f.testFiles), big: num(f.godFiles) })}
          </p>
        )}
      </Panel>

      <Panel title={tr('How it moved')} className="md:col-span-2">
        {trend.length > 1
          ? <AreaChart label={tr('Health score over time')} data={trend} series={[{ key: 'score', accent: 'info', label: tr('Health') }]} max={100} at={(d) => day(d.ts)} span={{ from: period.from, to: period.end }} before={shiftedOnto(period, h.before)} goal={h.goal == null ? null : { value: h.goal, label: tr('Objective') }} marks={moments} onPoint={openRunsOf} pointHint={tr('Press to see the runs of that day')} />
          : <p className="text-body text-slate-500">{tr('The line appears after the second measurement. ISL takes one after each run that changes the code.')}</p>}
      </Panel>
    </div>
  );
}

function trendSentence(delta, since) {
  if (delta == null) return tr('First measurement: there is nothing to compare it with yet.');
  if (delta === 0) return tr('The same as on {date}', { date: since });
  const n = Math.abs(delta);
  if (delta > 0) return n === 1 ? tr('1 point more than on {date}', { date: since }) : tr('{n} points more than on {date}', { n, date: since });
  return n === 1 ? tr('1 point less than on {date}', { date: since }) : tr('{n} points less than on {date}', { n, date: since });
}

/** Files too long or too tangled, and how each one would be divided. Looking changes nothing. */
function Split({ toast }) {
  const res = useResource('structural', () => api.structural(), { interval: 0 });
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(null); // { file, plan }

  const add = async () => {
    setAdding(true);
    try {
      const { added } = await api.seedStructural(5);
      toast?.(added === 0 ? tr('Nothing to add: they are in the backlog already') : added === 1 ? tr('1 task added to the backlog') : tr('{n} tasks added to the backlog', { n: added }), { type: added ? 'success' : 'info' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setAdding(false);
    }
  };
  const preview = async (file) => {
    if (open?.file === file) { setOpen(null); return; }
    setOpen({ file, plan: null });
    try {
      const plan = await api.refactorPlan(file);
      setOpen((o) => (o?.file === file ? { file, plan } : o)); // another file may have been opened meanwhile
    } catch (e) {
      toast?.(e.message, { type: 'error' });
      setOpen((o) => (o?.file === file ? null : o));
    }
  };

  return (
    <Panel title={tr('Files to split')} note={tr('too long, or with too many branches')}>
      <Resource {...res} rows={3} isEmpty={(d) => !d?.candidates?.length} emptyIcon="check" emptyTitle={tr('Nothing to split')} emptyHint={tr('No file is too long or too tangled.')}>
        {(d) => (
          <>
            <button type="button" onClick={add} disabled={adding} className="btn-ghost mb-2"><Icon name="plus" /> {tr('Add the first 5 to the backlog')}</button>
            <ul className="max-h-[45vh] divide-y divide-ink-800 overflow-y-auto">
              {d.candidates.map((c) => {
                const shown = open?.file === c.file;
                return (
                  <li key={c.file} className="py-2 text-body">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="min-w-0 flex-1 basis-48 break-all font-mono text-slate-300">{c.file}</span>
                      <span className="text-note text-slate-500">{tr(RECIPE[c.recipe] || c.recipe)} · {tr('{n} lines', { n: num(c.lines) })}</span>
                      {c.blast?.dependentCount > 0 && (
                        <Pill tone={RISK[c.blast.risk]} title={c.blast.risk === 'high' ? tr('Many files rely on this one: better to look at the change yourself.') : undefined}>
                          {c.blast.dependentCount === 1 ? tr('used by 1 file') : tr('used by {n} files', { n: num(c.blast.dependentCount) })}
                        </Pill>
                      )}
                      <button type="button" onClick={() => preview(c.file)} aria-expanded={shown} className="btn-ghost" aria-label={`${shown ? tr('Hide the preview') : tr('See how')}: ${c.file}`}>{shown ? tr('Hide the preview') : tr('See how')}</button>
                    </div>
                    {shown && <div className="mt-2 rounded-lg border border-ink-800 bg-ink-950/40 p-3">{open.plan ? <SplitPreview plan={open.plan} /> : <Skeleton rows={2} />}</div>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Resource>
    </Panel>
  );
}

function SplitPreview({ plan }) {
  if (plan.error) return <p role="alert" className="text-body text-bad">{plan.error}</p>;
  const groups = plan.groups || [];
  const rewires = plan.rewires || [];
  if (!groups.length) return <p className="text-body text-slate-400">{tr('No clean way to divide this file was found.')}</p>;
  return (
    <div className="space-y-2 text-body">
      <p className="text-slate-400">
        {groups.length === 1 ? tr('It would become 1 new file. Nothing has been changed.') : tr('It would become {n} new files. Nothing has been changed.', { n: groups.length })}{' '}
        {rewires.length === 0 ? tr('No other file would need a change.') : rewires.length === 1 ? tr('1 other file would need a small change.') : tr('{n} other files would need a small change.', { n: rewires.length })}
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {groups.map((g) => (
          <li key={g.target} className="min-w-0 rounded-lg border border-ink-800 p-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate font-mono text-note text-slate-300" title={g.target}>{g.target.split('/').slice(-2).join('/')}</span>
              <span className="shrink-0 text-note text-slate-500">{tr('{n} lines', { n: num(g.lines) })}</span>
            </div>
            <p className="mt-1 break-words font-mono text-note text-slate-500">{g.symbols.slice(0, 10).map((s) => s.name).join(', ')}{g.symbols.length > 10 && ` +${g.symbols.length - 10}`}</p>
          </li>
        ))}
      </ul>
      {rewires.length > 0 && <p className="break-words font-mono text-note text-slate-500">{rewires.slice(0, 4).map((r) => r.file).join(', ')}{rewires.length > 4 && ` +${rewires.length - 4}`}</p>}
    </div>
  );
}

/** Where an hour of work counts most: how much relies on a file, whether it is tested, how long it is. */
function Leverage() {
  const res = useResource('impact', () => api.impact(), { interval: 0 });
  return (
    <Panel title={tr('Where work counts most')} note={tr('much used, little tested, or long')}>
      <Resource {...res} rows={3} isEmpty={(d) => !d?.top?.length} emptyIcon="check" emptyTitle={tr('No file stands out')}>
        {(d) => (
          <ul className="max-h-[45vh] divide-y divide-ink-800 overflow-y-auto">
            {d.top.slice(0, 20).map((r) => (
              <li key={r.file} className="flex items-center gap-3 py-2 text-body">
                <span className="min-w-0 flex-1 break-all font-mono text-slate-300">{r.file}</span>
                <span className="shrink-0 text-note text-slate-500">{tr(ACTION[r.action] || r.action)}</span>
                <Pill tone={r.score >= 70 ? 'bad' : r.score >= 45 ? 'warn' : 'quiet'} icon={false} title={tr('Importance, out of 100')}>{r.score}</Pill>
              </li>
            ))}
          </ul>
        )}
      </Resource>
    </Panel>
  );
}

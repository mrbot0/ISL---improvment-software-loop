import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Spinner } from '../ui.jsx';
import { Panel, TONE_PILL, num, tone, took, when } from './parts.jsx';

const WATCH_MS = 5000;
/** When the last attempt ended, whether it worked or not. This is how a new result is told from an old one. */
const stamp = (last) => last?.measuredAt || last?.attemptedAt || null;

/**
 * How much of the code the tests really run.
 *
 * Measuring runs the whole suite and takes minutes. The server announces the end; the state is also asked for
 * every few seconds while a measurement is going, for when the live connection is down, and never otherwise.
 */
export default function Coverage({ toast }) {
  const gaps = useResource('coverage', () => api.coverage(), { interval: 0 });
  const [watching, setWatching] = useState(false);
  const [adding, setAdding] = useState(false);
  const run = useRef({ since: null, before: null });
  const { data: state, loading, refetch } = useResource('coverage-measured', () => api.measuredCoverage(), { interval: watching ? WATCH_MS : 0 });

  useEffect(() => {
    if (!state || state.running === watching) return;
    if (state.running) {
      // Started from another window, or before this page was opened.
      run.current = { since: null, before: stamp(state.last) };
      setWatching(true);
      return;
    }
    setWatching(false);
    const last = state.last;
    if (stamp(last) === run.current.before) toast?.(state.error?.message ? tr('It was not possible to measure: {why}', { why: say(state.error.message) }) : tr('The measurement ended without a result. The log says why.'), { type: 'error' });
    else if (last?.available) toast?.(tr('Measured: the tests run {n}% of the lines', { n: num(last.totals?.pct) }), { type: 'success' });
    else toast?.(tr('It was not possible to measure: {why}', { why: say(last?.reason || '') }), { type: 'warn' });
    invalidateResource('coverage');
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const measure = async () => {
    try {
      run.current = { since: Date.now(), before: stamp(state?.last) };
      await api.measureCoverage();
      setWatching(true);
      refetch();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    }
  };
  const addTests = async () => {
    setAdding(true);
    try {
      const { added } = await api.seedCoverage(5);
      toast?.(added === 0 ? tr('Nothing to add: they are in the backlog already') : added === 1 ? tr('1 task added to the backlog') : tr('{n} tasks added to the backlog', { n: added }), { type: added ? 'success' : 'info' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setAdding(false);
    }
  };

  const last = state?.last;
  return (
    <Panel title={tr('What the tests cover')}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={measure} disabled={watching || loading} className="btn-ghost"><Icon name="ruler" /> {watching ? tr('Measuring…') : last?.available ? tr('Measure again') : tr('Measure now')}</button>
        <button type="button" onClick={addTests} disabled={adding || !gaps.data?.gaps?.length} className="btn-ghost"><Icon name="plus" /> {tr('Add the 5 most urgent tests to the backlog')}</button>
      </div>

      <div role="status">
        {watching ? (
          <p className="mb-3 flex items-start gap-2 text-[12px] text-sky-300">
            <Spinner className="mt-0.5 shrink-0" />
            <span>
              {run.current.since ? tr('The tests of the project have been running for {time}.', { time: took(Date.now() - run.current.since) }) : tr('The tests of the project are running.')}{' '}
              <span className="text-slate-400">{tr('It can take several minutes. You can leave this page: the measurement goes on.')}</span>
            </span>
          </p>
        ) : last?.available === false ? (
          <div className="mb-3 space-y-1 text-[12px] text-amber-300">
            <p>{tr('The last attempt could not measure anything: {why}', { why: say(last.reason) })}</p>
            {last.blockers?.slice(1).map((b) => <p key={`${b.dir}-${b.runner}`} className="text-slate-400">{say(b.reason)}. {b.install && <code className="font-mono">{b.install}</code>}</p>)}
          </div>
        ) : null}
      </div>

      <Resource {...gaps} isEmpty={(d) => !d} rows={4}>
        {(d) => <Gaps d={d} stale={!!state?.stale} />}
      </Resource>
    </Panel>
  );
}

function Gaps({ d, stale }) {
  const m = d.source === 'measured' ? d.measured : null;
  const gaps = d.gaps || [];
  return (
    <div className="space-y-3">
      <div className="space-y-1 text-[12px] leading-relaxed text-slate-400">
        {m?.totals ? (
          <>
            <p className="text-[13px] text-slate-200">{tr('The tests run {n}% of the lines, in {files} files.', { n: num(m.totals.pct), files: num(m.totals.files) })}</p>
            <p>
              {tr('Measured on {when}, at commit {commit}.', { when: when(m.measuredAt), commit: String(m.commit || '').slice(0, 7) })}
              {m.dirty && <> {m.uncommittedFiles === 1 ? tr('It includes 1 file not committed yet.') : tr('It includes {n} files not committed yet.', { n: num(m.uncommittedFiles) })}</>}
              {stale && !m.dirty && <> {tr('The code has changed since then.')}</>}
            </p>
            {m.suiteGreen === false && <p className="text-amber-300">{tr('Some tests failed while measuring, so the real figure is at least this one.')}</p>}
          </>
        ) : (
          <p>{tr('Never measured. For now ISL only knows which files a test mentions: run a measurement for the real figures.')}</p>
        )}
        {d.totalCritical > 0 && <p>{tr('{n} of {m} important files are covered.', { n: num(d.coveredCritical), m: num(d.totalCritical) })}</p>}
      </div>

      {gaps.length ? (
        <>
          <h4 className="text-[12px] font-medium text-slate-300">{tr('Important files to cover first')}</h4>
          <ul className="max-h-[45vh] divide-y divide-ink-800 overflow-y-auto">
            {gaps.map((g) => (
              <li key={g.file} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[12px]">
                <span className="min-w-0 flex-1 basis-48 break-all font-mono text-slate-300">{g.file}</span>
                {g.sensitive && <span className={`pill ${TONE_PILL.rose}`}>{tr('sensitive')}</span>}
                {g.dependents > 0 && <span className="text-[11px] text-slate-500">{g.dependents === 1 ? tr('used by 1 file') : tr('used by {n} files', { n: num(g.dependents) })}</span>}
                {/* Never measured is not the same as measured at zero. */}
                {g.linePct != null
                  ? <span className={`pill ${TONE_PILL[tone(g.linePct, 50, 20)]}`}>{tr('{n}% of the lines', { n: num(g.linePct) })}</span>
                  : <span className={`pill ${TONE_PILL.slate}`}>{tr('no test')}</span>}
              </li>
            ))}
          </ul>
        </>
      ) : <p className="flex items-center gap-2 text-[12px] text-emerald-300"><Icon name="check" /> {tr('Every important file is covered.')}</p>}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { CardHead, Spinner, ago } from '../ui.jsx';
import { useAction } from './useAction.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const suite = (e) => [e.project === '.' ? null : e.project, e.suite].filter(Boolean).join(' / ');

/**
 * Tests that sometimes pass and sometimes fail with the same code. They are tried again before a change is
 * refused, and the search runs the whole suite several times to see if its answer changes.
 */
export default function FlakyTests() {
  const [scanning, setScanning] = useState(false);
  const res = useResource('flaky', api.flaky, { interval: scanning ? 5000 : SAFETY_NET_MS });
  useEffect(() => { setScanning(!!res.data?.running); }, [res.data]);
  const [busy, run] = useAction();
  const toast = useToast();

  const scan = async () => {
    const r = await run('scan', () => api.scanFlaky());
    if (r && !r.started) toast(tr('A search is already running'), { type: 'info' });
    res.refetch();
  };
  const setRetries = async (n) => {
    if (await run('retries', () => api.setFlakyRetries(n))) toast(tr('Saved'), { type: 'success' });
    res.refetch();
  };

  const setQuarantine = async (on) => {
    if (await run('quarantine', () => api.setFlakyQuarantine(on))) toast(tr('Saved'), { type: 'success' });
    res.refetch();
  };
  const release = async (t) => {
    if (await run(`release-${t.id}`, () => api.releaseFlakyTest(t.id))) toast(tr('The test counts again'), { type: 'success' });
    res.refetch();
  };

  return (
    <section className="card">
      <CardHead title={tr('Unstable tests')}>
        <button type="button" className="btn-ghost" disabled={scanning || !!busy || !res.data} onClick={scan}>
          {scanning || busy === 'scan' ? <><Spinner /> {tr('Searching…')}</> : <><Icon name="search" /> {tr('Look for them')}</>}
        </button>
      </CardHead>
      <p className="px-3 pt-2 text-[11px] text-slate-500">{tr('Tests that pass and fail without any change to the code. A good change must not be refused because of them.')}</p>
      <div className="p-3">
        <Resource {...res} isEmpty={(d) => !d} rows={2}>
          {(d) => {
            const stats = d.stats || {};
            const worst = stats.topOffenders || [];
            const events = d.events || [];
            return (
              <>
                <Scan scan={d.scan} />
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-slate-400">
                  <label className="flex items-center gap-2">
                    {tr('When a test fails')}
                    <select className="input w-auto py-1 text-[12px]" value={d.retries ?? 0} disabled={!!busy} onChange={(e) => setRetries(Number(e.target.value))}>
                      <option value={0}>{tr('do not try again')}</option>
                      <option value={1}>{tr('try again once')}</option>
                      {[2, 3].map((n) => <option key={n} value={n}>{tr('try again {n} times', { n })}</option>)}
                    </select>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="accent-emerald-500" checked={d.quarantine !== false} disabled={!!busy} onChange={(e) => setQuarantine(e.target.checked)} />
                    {tr('Set aside a test seen unstable twice')}
                  </label>
                  <span>{tr('Found this week: {n}. In total: {m}.', { n: stats.week ?? 0, m: stats.total ?? 0 })}</span>
                </div>
                <SetAside tests={d.tests || []} busy={busy} onRelease={release} />
                {worst.length > 0 && <p className="mt-2 text-[11px] text-slate-500">{tr('Most often: {names}', { names: worst.map((o) => `${suite(o)} (${o.count})`).join(', ') })}</p>}
                {events.length > 0
                  ? (
                    <ul className="mt-2 max-h-56 divide-y divide-ink-800 overflow-y-auto border-t border-ink-800">
                      {events.map((e) => (
                        <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[12px]">
                          <span className="min-w-0 flex-1 truncate text-slate-300">{suite(e)}</span>
                          <span className="text-[11px] text-slate-500">
                            {[e.attempts === 1 ? tr('passed at the second try') : tr('passed after {n} more tries', { n: e.attempts }), e.iterationId ? tr('run #{id}', { id: e.iterationId }) : null, ago(e.ts, '')].filter(Boolean).join(' · ')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )
                  : <p className="mt-3 text-[11px] text-slate-500">{tr('None met so far during the runs.')}</p>}
              </>
            );
          }}
        </Resource>
      </div>
    </section>
  );
}

/** The single tests that passed and failed on the same code. The ones set aside no longer stop a change, and it is said here. */
function SetAside({ tests, busy, onRelease }) {
  if (!tests.length) return null;
  return (
    <ul className="mt-3 divide-y divide-ink-800 border-y border-ink-800">
      {tests.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[12px]">
          <div className="min-w-0 flex-1 basis-64">
            <p className="break-words text-slate-200">{t.name}</p>
            <p className="text-[11px] text-slate-500">
              {[suite(t), t.times === 1 ? tr('seen unstable once') : tr('seen unstable {n} times', { n: t.times }), t.excused ? tr('would have stopped {n} changes', { n: t.excused }) : null, ago(t.lastSeen, '')].filter(Boolean).join(' · ')}
            </p>
          </div>
          {t.quarantinedAt
            ? <><span className="pill bg-amber-500/15 text-amber-300">{tr('set aside: it does not stop a change')}</span>
              <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => onRelease(t)}>{tr('Make it count again')}</button></>
            : <span className="pill bg-ink-800 text-slate-400">{tr('it still counts')}</span>}
        </li>
      ))}
    </ul>
  );
}

/** How the last search went. A search that could not run any test has proved nothing, and says so. */
function Scan({ scan: s }) {
  if (!s) return null;
  const [tone, text] = s.running ? ['text-sky-300', tr('The tests are running several times in a separate copy. It takes as long as your suite, more than once.')]
    : s.error ? ['text-rose-300', tr('The search stopped: {reason}', { reason: s.error })]
      : !s.ran ? ['text-amber-300', s.reason ? tr('Nothing could be tested: {reason}', { reason: say(s.reason) }) : tr('Nothing could be tested.')]
        : s.flaky ? ['text-amber-300', tr('Unstable: on the same code the tests passed {n} times and failed {m}.', { n: s.passes, m: s.fails })]
          : s.fails ? ['text-rose-300', tr('Not unstable, but broken: the tests failed every time, {n} out of {n}.', { n: s.ran })]
            : ['text-emerald-300', tr('Stable: the tests passed every time, {n} out of {n}.', { n: s.ran })];
  return (
    <p role="status" className={`mb-3 flex items-start gap-2 rounded-lg bg-ink-800/50 px-3 py-2 text-[12px] ${tone}`}>
      {s.running && <Spinner className="mt-0.5" />}
      <span>{text}{s.finishedAt ? <span className="ml-1 text-slate-500">{ago(s.finishedAt)}</span> : null}</span>
    </p>
  );
}

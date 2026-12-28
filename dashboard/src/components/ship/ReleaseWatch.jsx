import Period, { usePeriod } from '../Period.jsx';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { ago } from '../ui.jsx';
import { useAction } from './useAction.js';
import { RELEASE, word } from './words.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const WINDOWS = [15, 30, 60, 120, 240, 720, 1440];
const duration = (min) => {
  if (min < 60 || min % 60) return min === 1 ? tr('1 minute') : tr('{n} minutes', { n: min });
  return min === 60 ? tr('1 hour') : tr('{n} hours', { n: min / 60 });
};

/**
 * What happens after a promotion: each one is watched for a while, and one that goes wrong is reported.
 *
 * The comparison between ISL's changes and people's is shown whichever way it comes out, and a release that
 * nothing could check is never counted as a good one: both exist to be believed.
 */
export default function ReleaseWatch() {
  const [days] = usePeriod();
  const res = useResource(`dora:${days}`, () => api.dora(days), { interval: SAFETY_NET_MS, keep: true });
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const d = res.data;

  const change = async (name, fn, done) => {
    const r = await run(name, fn);
    if (r && done) toast(done(r), { type: 'success' });
    res.refetch();
  };
  const chooseRevert = async (mode) => {
    if (mode !== 'off' && !(await confirm({
      title: tr('Undo bad releases automatically?'),
      message: mode === 'release'
        ? tr('When a release goes wrong while it is being watched, ISL undoes all of it on the main branch, without asking: the commits of people too. A change that went out in several projects together is left to you.')
        : tr('When a release goes wrong while it is being watched, ISL adds a commit that undoes its last change on the work branch, without asking. It goes out with the next release.'),
      confirmLabel: tr('Turn on'),
      tone: 'primary',
    }))) return;
    change('revert', () => api.setDoraAutoRevert(mode));
  };
  const undo = async (x) => {
    if (!(await confirm({
      title: tr('Undo the whole release?'),
      message: tr('Every commit of this release is undone on {branch} with new commits, those of people too. If your installations start from a push, send {branch} afterwards.', { branch: x.branch }),
      confirmLabel: tr('Undo the release'),
    }))) return;
    change('undo', () => api.undoRelease(x.id), (r) => (r.commits === 1 ? tr('Undone: 1 commit') : tr('Undone: {n} commits', { n: r.commits })));
  };

  return (
    <section className="card p-4 sm:p-5">
      {confirmUI}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-white">{tr('After the release')}</h2>
        {d && <span className="text-[11px] text-slate-500">{d.deployments === 1 ? tr('1 release in {days} days', { days: d.windowDays }) : tr('{n} releases in {days} days', { n: d.deployments, days: d.windowDays })}</span>}
        <div className="flex-1" />
        <Period />
        <button type="button" onClick={() => change('check', api.doraCheck, () => tr('Releases checked'))} disabled={!!busy || !d} className="btn-ghost">{tr('Check now')}</button>
      </div>
      <p className="mt-1 text-[12px] text-slate-500">{tr('Every release is watched for a while. If errors or anomalies grow, or the health score drops, ISL tells you. Connect Sentry or Datadog in the rules to count the errors of the running application too.')}</p>

      <div className="mt-3">
        <Resource {...res} isEmpty={(x) => !x} rows={4}>
          {(x) => (
            <>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-slate-400">
                <label className="flex items-center gap-2">
                  {tr('Watch each release for')}
                  <select
                    className="input w-auto py-1 text-[12px]"
                    value={x.bakeWindowMinutes}
                    disabled={!!busy}
                    onChange={(e) => change('window', () => api.setDoraBakeWindow(Number(e.target.value)), (r) => tr('From the next release on: {time}', { time: duration(r.minutes) }))}
                  >
                    {[...new Set([...WINDOWS, x.bakeWindowMinutes])].filter(Number.isFinite).sort((a, b) => a - b).map((m) => <option key={m} value={m}>{duration(m)}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  {tr('If one goes wrong')}
                  <select className="input w-auto py-1 text-[12px]" value={x.autoRevert} disabled={!!busy} onChange={(e) => chooseRevert(e.target.value)}>
                    <option value="off">{tr('tell me, and propose to undo it')}</option>
                    <option value="branch">{tr('undo its last change on the work branch')}</option>
                    <option value="release">{tr('undo all of it on the main branch')}</option>
                  </select>
                </label>
              </div>
              <Comparison metrics={x} />
              <Releases items={x.recent} busy={!!busy} onResolve={(id) => change('resolve', () => api.resolveDoraBreach(id))} onUndo={undo} />
            </>
          )}
        </Resource>
      </div>
    </section>
  );
}

function Comparison({ metrics: d }) {
  const isl = d.isl || {};
  const people = d.human || {};
  const num = (v, unit = '') => (v == null ? '—' : `${v}${unit}`);
  const rows = [
    [tr('Releases per week'), num(isl.deploymentsPerWeek), num(people.deploymentsPerWeek)],
    [tr('From written to released'), num(isl.leadTimeMedianHours, ' h'), num(people.leadTimeMedianHours, ' h')],
    [tr('Releases that went wrong'), num(isl.changeFailureRate, '%'), num(people.changeFailureRate, '%')],
    [tr('Time to put it right'), num(isl.mttrMedianHours, ' h'), num(people.mttrMedianHours, ' h')],
  ];
  const gap = d.comparison ? Math.abs(d.comparison.changeFailureRateDelta) : 0;
  return (
    <>
      <table className="mt-3 w-full text-[12px]">
        <thead>
          <tr className="text-[11px] text-slate-500">
            <th scope="col" className="py-1 text-left font-medium">{tr('Typical values')}</th>
            <th scope="col" className="py-1 text-right font-medium text-sky-400">ISL</th>
            <th scope="col" className="py-1 text-right font-medium">{tr('People')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, a, b]) => (
            <tr key={label} className="border-t border-ink-800">
              <th scope="row" className="py-1.5 text-left font-normal text-slate-400">{label}</th>
              <td className="text-right tabular-nums text-sky-300">{a}</td>
              <td className="text-right tabular-nums text-slate-300">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {d.comparison && (
        <p className={`mt-2 rounded px-2 py-1 text-[11px] ${d.comparison.islIsSafer ? 'bg-emerald-500/10 text-emerald-300' : 'bg-rose-500/10 text-rose-300'}`}>
          {gap === 0
            ? tr('Changes made by ISL go wrong as often as those made by people.')
            : d.comparison.islIsSafer
              ? tr('Changes made by ISL go wrong less often than those made by people: {n} points less.', { n: gap })
              : tr('Changes made by ISL go wrong more often than those made by people: {n} points more.', { n: gap })}
        </p>
      )}
      {d.caveat && d.deployments > 0 && (
        <p className="mt-2 text-[11px] text-amber-400">
          {d.unobserved > 0 ? tr('Too few releases to draw conclusions. Not checked, and left out of the count: {n}.', { n: d.unobserved }) : tr('Too few releases to draw conclusions.')}
        </p>
      )}
    </>
  );
}

/** Three reasons in one text, each a sentence of its own. */
const reasons = (text) => text.split('; ').map(say).join('; ');

function Releases({ items, busy, onResolve, onUndo }) {
  if (!items?.length) return <p className="mt-3 text-[11px] text-slate-500">{tr('Nothing has been released yet. The figures start with the first release.')}</p>;
  return (
    <ul className="mt-3 max-h-56 divide-y divide-ink-800 overflow-y-auto">
      {items.map((x, i) => (
        <li key={x.id} className="py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`pill ${RELEASE[x.bakeStatus]?.pill || 'bg-ink-800 text-slate-400'}`}>{word(RELEASE, x.bakeStatus)}</span>
            <code className="font-mono text-slate-500">{x.to}</code>
            <span className="text-slate-400">{x.commits === 1 ? tr('1 commit') : tr('{n} commits', { n: x.commits })}</span>
            <span className="text-slate-500">{tr('{n} by ISL', { n: x.islCommits })}</span>
            <span className="text-slate-500">{ago(x.ts, '')}</span>
            <div className="flex-1" />
            {x.revertedSha && <span className="text-rose-300">{tr('undone by')} <code className="font-mono">{x.revertedSha}</code></span>}
            {x.undoes && <span className="text-slate-500">{tr('undoes an earlier release')}</span>}
            {!x.revertedSha && !x.undoes && (i === 0 || (x.bakeStatus === 'breached' && !x.resolvedAt)) && <button type="button" onClick={() => onUndo(x)} disabled={busy} className="btn-ghost">{tr('Undo the release')}</button>}
            {x.bakeStatus === 'breached' && !x.resolvedAt && <button type="button" onClick={() => onResolve(x.id)} disabled={busy} className="btn-ghost">{tr('Mark as solved')}</button>}
          </div>
          {x.breachReason && <p className="mt-0.5 text-rose-400">{reasons(x.breachReason)}</p>}
          <Production seen={x.evidence?.production} />
          {x.bakeStatus === 'unobserved' && !x.evidence?.production?.unread?.length && <p className="mt-0.5 text-amber-400">{tr('ISL could read no signal for this release, so it does not count as a good one.')}</p>}
          {x.agents?.length > 0 && <p className="mt-0.5 text-slate-500">{tr('Agents: {names}', { names: x.agents.join(', ') })}</p>}
        </li>
      ))}
    </ul>
  );
}

/** What the running application said: how many errors, and the new ones by name. */
function Production({ seen }) {
  if (!seen) return null;
  return (
    <>
      {seen.read.map((r) => (
        <div key={r.name} className="mt-0.5 text-slate-500">
          {tr('{name}: {n} errors an hour, {before} before the release', { name: r.name, n: r.perHour, before: r.before })}
          {r.news.length > 0 && <ul className="ml-3 list-disc">{r.news.map((e) => <li key={e.url}><a className="break-words text-slate-300 underline decoration-ink-600 hover:text-white" href={e.url} target="_blank" rel="noopener noreferrer">{e.title}</a> · {tr('{n} times', { n: e.times })}</li>)}</ul>}
        </div>
      ))}
      {seen.unread.map((r) => <p key={r.name} className="mt-0.5 text-amber-400">{tr('{name} did not say: {why}. This release does not count as a good one.', { name: r.name, why: say(r.why) })}</p>)}
    </>
  );
}

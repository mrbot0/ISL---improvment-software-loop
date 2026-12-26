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
  const toggleRevert = async () => {
    if (!d.autoRevert && !(await confirm({
      title: tr('Undo bad releases automatically?'),
      message: tr('When a release goes wrong while it is being watched, ISL adds a commit that undoes it on the work branch, without asking. While this is off, you only get a proposal.'),
      confirmLabel: tr('Turn on'),
      tone: 'primary',
    }))) return;
    change('revert', () => api.setDoraAutoRevert(!d.autoRevert));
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
      <p className="mt-1 text-[12px] text-slate-500">{tr('Every release is watched for a while. If errors or anomalies grow, or the health score drops, ISL tells you and proposes to undo it.')}</p>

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
                  <input type="checkbox" checked={!!x.autoRevert} disabled={!!busy} onChange={toggleRevert} />
                  {tr('Undo bad releases automatically')}
                </label>
              </div>
              <Comparison metrics={x} />
              <Releases items={x.recent} busy={!!busy} onResolve={(id) => change('resolve', () => api.resolveDoraBreach(id))} />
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

function Releases({ items, busy, onResolve }) {
  if (!items?.length) return <p className="mt-3 text-[11px] text-slate-500">{tr('Nothing has been released yet. The figures start with the first release.')}</p>;
  return (
    <ul className="mt-3 max-h-56 divide-y divide-ink-800 overflow-y-auto">
      {items.map((x) => (
        <li key={x.id} className="py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`pill ${RELEASE[x.bakeStatus]?.pill || 'bg-ink-800 text-slate-400'}`}>{word(RELEASE, x.bakeStatus)}</span>
            <code className="font-mono text-slate-500">{x.to}</code>
            <span className="text-slate-400">{x.commits === 1 ? tr('1 commit') : tr('{n} commits', { n: x.commits })}</span>
            <span className="text-slate-500">{tr('{n} by ISL', { n: x.islCommits })}</span>
            <span className="text-slate-500">{ago(x.ts, '')}</span>
            <div className="flex-1" />
            {x.revertedSha && <span className="text-rose-300">{tr('undone by')} <code className="font-mono">{x.revertedSha}</code></span>}
            {x.bakeStatus === 'breached' && !x.resolvedAt && <button type="button" onClick={() => onResolve(x.id)} disabled={busy} className="btn-ghost">{tr('Mark as solved')}</button>}
          </div>
          {x.breachReason && <p className="mt-0.5 text-rose-400">{x.breachReason}</p>}
          {x.bakeStatus === 'unobserved' && <p className="mt-0.5 text-amber-400">{tr('ISL could read no signal for this release, so it does not count as a good one.')}</p>}
          {x.agents?.length > 0 && <p className="mt-0.5 text-slate-500">{tr('Agents: {names}', { names: x.agents.join(', ') })}</p>}
        </li>
      ))}
    </ul>
  );
}

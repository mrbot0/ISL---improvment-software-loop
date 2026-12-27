import { CardHead, Empty } from '../components/ui.jsx';
import { Sparkline } from '../components/charts.jsx';
import Icon from '../components/Icon.jsx';
import { CHECKS, CHECK_STATE, word } from '../components/ship/words.js';
import { SavedTable } from '../components/Saved.jsx';
import PagesToLookAt from '../components/ship/PagesToLookAt.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const TONES = {
  alert: 'border-rose-900/50 bg-rose-950/30 text-rose-200',
  acting: 'border-amber-900/50 bg-amber-950/30 text-amber-200',
};


/**
 * Whether the app still starts: the question no test answers.
 *
 * Every run is started in its own copy before it may land. Here is how that went, and what the agent had to
 * repair so that a change that passes its tests did not stop the app from starting.
 */
export default function Workbench({ iteration, managers, events, toast }) {
  const brief = (managers?.briefs || []).find((b) => b.name === 'Workbench');
  const stats = brief?.stats || {};
  const recent = (iteration?.recent || []).filter((i) => i.scores?.workbench != null);
  const trend = recent.slice(0, 20).map((i) => i.scores.workbench).reverse();
  const fixes = (events || []).filter((e) => e.type === 'workbench.fix').slice(-8).reverse();
  // The last answer of each check; the events arrive oldest first.
  const checks = {};
  for (const e of events || []) if (e.type === 'workbench.check') checks[e.name] = e;
  // One that was not made counts for nothing, once the others have been.
  const counts = (key) => (checks[key] ? !checks[key].skipped : !Object.keys(checks).length);
  const total = Object.entries(CHECKS).reduce((n, [key, c]) => n + (counts(key) ? c.weight : 0), 0);
  const starts = stats.lastBootOk;

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto">
      <section className="card p-4">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
          <div className="min-w-0 flex-1 basis-52">
            <h2 className="text-[12px] text-slate-500">{tr('Does the app start?')}</h2>
            <p className={`mt-1 text-lg font-semibold ${starts === true ? 'text-emerald-300' : starts === false ? 'text-rose-300' : 'text-slate-400'}`}>
              {starts === true ? tr('Yes, at the last run') : starts === false ? tr('No, at the last run') : stats.lastBootChecked === false ? tr('Nothing was checked') : tr('Not checked yet')}
            </p>
          </div>
          <Figure label={tr('Last score')} value={stats.lastBootScore ?? '—'} />
          <Figure label={tr('Average score')} value={stats.avgBootScore ?? '—'} />
          <Figure label={tr('Times it did not start')} value={stats.bootFailures ?? 0} tone={stats.bootFailures ? 'text-rose-300' : undefined} />
          <Figure label={tr('Repaired by the agent')} value={stats.autoHealed ?? 0} tone={stats.autoHealed ? 'text-amber-300' : undefined} />
          {trend.length > 2 && (
            <div>
              <div className="mb-1 text-[11px] text-slate-500">{tr('Over the last runs')}</div>
              <Sparkline data={trend} width={140} height={30} />
            </div>
          )}
        </div>
        {brief?.headline && <p className={`mt-3 rounded-lg border px-3 py-2 text-[12px] ${TONES[brief.status] || 'border-ink-700 bg-ink-800/40 text-slate-300'}`}>{say(brief.headline)}</p>}
        {(brief?.recommendations || []).map((r) => (
          <p key={r} className="mt-1.5 flex gap-2 px-1 text-[11px] text-slate-400"><span className="text-brand-light"><Icon name="chevron-right" /></span> {say(r)}</p>
        ))}
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card">
          <CardHead title={tr('What is checked')}><span className="text-[11px] text-slate-500">{tr('at every run, before it lands')}</span></CardHead>
          <ul className="space-y-2 p-3">
            {Object.entries(CHECKS).map(([key, meta]) => {
              const c = checks[key];
              const state = !c ? 'unknown' : c.skipped ? 'skipped' : c.ok ? 'ok' : 'fail';
              return (
                <li key={key} className="rounded-lg border border-ink-700/60 bg-ink-800/30 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-[11rem] flex-1 text-[12px] text-slate-300">{word(CHECKS, key)}</span>
                    {counts(key) && <span className="text-[11px] text-slate-500">{tr('counts for {n}%', { n: Math.round((100 * meta.weight) / total) })}</span>}
                    <span className={`pill ${CHECK_STATE[state].pill}`}>{word(CHECK_STATE, state)}</span>
                  </div>
                  {c?.detail && <p className="mt-1 text-[11px] text-slate-500">{say(c.detail)}</p>}
                  {c?.output && !c.ok && <pre className="mt-1.5 max-h-32 overflow-auto rounded bg-ink-950/70 p-2 font-mono text-[10px] leading-relaxed text-rose-300">{c.output.slice(-800)}</pre>}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card">
          <CardHead title={tr('What the agent repaired')} />
          <div className="p-3">
            {fixes.length ? (
              <ul className="space-y-1.5">
                {fixes.map((f, i) => (
                  <li key={`${f.path}-${f.ts ?? i}`} className="rounded-lg border border-amber-900/40 bg-amber-950/20 px-3 py-2">
                    <code className="break-all font-mono text-[11px] text-slate-300">{f.path}</code>
                    {f.summary && <p className="mt-1 text-[11px] text-slate-400">{say(f.summary)}</p>}
                  </li>
                ))}
              </ul>
            ) : <Empty icon="wrench" title={tr('Nothing to repair')} hint={tr('When a run stops the app from starting, the agent reads the error, repairs the file and tries again, twice at most. If it still does not start, the run is refused.')} />}
          </div>
        </section>
      </div>

      <PagesToLookAt toast={toast} />

      <section className="card">
        <CardHead title={tr('Run by run')} />
        {recent.length ? (
          <SavedTable name={tr('Run by run')}>
            <table className="table min-w-[560px]">
              <thead>
                <tr><th scope="col">{tr('Run')}</th><th scope="col">{tr('Start of the app')}</th><th scope="col">{tr('Outcome')}</th><th scope="col" className="num">{tr('Files changed')}</th><th scope="col">{tr('Plan')}</th></tr>
              </thead>
              <tbody>
                {recent.slice(0, 12).map((i) => (
                  <tr key={i.id}>
                    <td className="tabular-nums">#{i.id}</td>
                    <td><span className={`pill ${i.scores.workbench === 100 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>{i.scores.workbench === 100 ? tr('starts') : `${i.scores.workbench}/100`}</span></td>
                    <td>{tr(String(i.status || '').replace('_', ' '))}</td>
                    <td className="num">{i.filesChanged}</td>
                    <td className="max-w-md truncate" title={i.planTitle || undefined}>{i.planTitle || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SavedTable>
        ) : <Empty icon="wrench" title={tr('No run has been checked yet')} hint={tr('Before a run may commit, the app is started in a separate copy to see if it works.')} />}
      </section>
    </div>
  );
}

const Figure = ({ label, value, tone = 'text-slate-200' }) => (
  <div>
    <div className="text-[11px] text-slate-500">{label}</div>
    <div className={`stat mt-1 ${tone}`}>{value}</div>
  </div>
);

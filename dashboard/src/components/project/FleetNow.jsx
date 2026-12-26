import { t as tr } from '../../i18n.js';
import { CardHead } from '../ui.jsx';

const TASKS = {
  done: { label: 'Done', pill: 'bg-emerald-500/15 text-emerald-300' },
  running: { label: 'Running', pill: 'bg-sky-500/15 text-sky-300' },
  failed: { label: 'did not work', pill: 'bg-rose-500/15 text-rose-300' },
};

/** What each agent is told about the others before it starts: who is doing what, and what has just landed. */
export default function FleetNow({ snapshot: s }) {
  if (!s) return null;
  const run = s.activeIteration;
  const tasks = (s.runningTasks || []).filter((t) => t.title);
  return (
    <section className="card">
      <CardHead title={tr('What every agent is told')} level={3} />
      <div className="space-y-4 p-4">
        <dl className="grid gap-2 sm:grid-cols-3">
          <Figure label={tr('Pieces of code to improve')} value={s.backlog?.functions ?? 0} />
          <Figure label={tr('Features to build')} value={s.backlog?.features ?? 0} />
          <Figure label={tr('Problems in the documents')} value={s.contextFindings ?? 0} />
        </dl>
        <div>
          <h4 className="stat-label">{run?.live ? tr('Run in progress') : tr('Last run')}</h4>
          {run?.title
            ? <p className="mt-0.5 break-words text-[12px] text-slate-300"><span className="tabular-nums text-slate-500">#{run.id}</span> {run.title} <span className={`pill ${run.live ? 'bg-sky-500/15 text-sky-300' : 'bg-ink-800 text-slate-400'}`}>{run.live ? tr('Running') : tr((run.status || '').replace('_', ' '))}</span></p>
            : <p className="mt-0.5 text-[12px] text-slate-400">{tr('No run has a plan yet.')}</p>}
        </div>
        {tasks.length > 0 && (
          <div>
            <h4 className="stat-label">{tr('Who did what')}</h4>
            <ul className="mt-1 space-y-1">
              {tasks.slice(0, 8).map((t, i) => (
                <li key={i} className="flex items-start gap-2 text-[12px]">
                  <span className="min-w-0 flex-1 break-words text-slate-300">{t.title}</span>
                  {t.agent && <span className="text-[11px] text-slate-500">{t.agent}</span>}
                  <span className={`pill ${TASKS[t.status]?.pill || 'bg-ink-800 text-slate-400'}`}>{TASKS[t.status] ? tr(TASKS[t.status].label) : tr('waiting its turn')}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {s.recentlyLanded?.length > 0 && (
          <div>
            <h4 className="stat-label">{tr('Landed changes')}</h4>
            <ul className="mt-1 space-y-1">
              {s.recentlyLanded.map((c, i) => <li key={i} className="flex gap-2 text-[12px]"><code className="font-mono text-[11px] text-slate-500">{String(c.sha).slice(0, 8)}</code><span className="min-w-0 flex-1 break-words text-slate-300">{c.title}</span></li>)}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

const Figure = ({ label, value }) => (
  <div className="rounded-lg border border-ink-800 bg-ink-950/40 p-2.5">
    <dt className="stat-label">{label}</dt>
    <dd className="mt-0.5 text-lg font-semibold tabular-nums text-white">{value}</dd>
  </div>
);

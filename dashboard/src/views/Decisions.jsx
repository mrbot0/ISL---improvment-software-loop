import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import CompetenceHeatmap from '../components/CompetenceHeatmap.jsx';
import { useAgents } from '../components/fleet/useAgents.js';
import { Resource } from '../components/Resource.jsx';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** Which agent does best in which part of the project, learned from what really landed. */
export default function Decisions() {
  const res = useResource('decisions', () => api.decisions(), { interval: SAFETY_NET_MS });
  const { nameOf } = useAgents();
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={tr('Routing decisions')} subtitle={tr('Who does best where, learned from how the changes went. Each new task goes to the agent most likely to finish it.')} />
      <Resource
        {...res}
        rows={5}
        isEmpty={(d) => !d?.agents?.some((a) => a.attempts > 0)}
        emptyIcon="agents"
        emptyTitle={tr('Nothing learned yet')}
        emptyHint={tr('After the first runs you will see here which agent works best on which part of the project.')}
      >
        {(d) => (
          <>
            <section className="card p-4">
              <h3 className="text-[13px] font-medium text-slate-200">{tr('Changes that landed, by agent and part of the project')}</h3>
              <p className="mb-3 mt-0.5 text-[12px] leading-relaxed text-slate-500">{tr('The number is the percentage that passed review and tests and was kept. Choose a square for the details.')}</p>
              <CompetenceHeatmap network={d} nameOf={nameOf} />
            </section>
            <div className="grid gap-3 sm:grid-cols-2">
              <Pairs title={tr('Where they do best')} pairs={d.strong} nameOf={nameOf} tone="text-emerald-300" none={tr('It takes a few more runs to say.')} />
              <Pairs title={tr('Where they struggle')} hint={tr('Tasks like these go to someone else when possible.')} pairs={d.weak} nameOf={nameOf} tone="text-rose-300" none={tr('Nowhere, so far.')} />
            </div>
          </>
        )}
      </Resource>
    </div>
  );
}

const Pairs = ({ title, hint, pairs, nameOf, tone, none }) => (
  <section className="card p-4 text-[12px]">
    <h3 className="text-[13px] font-medium text-slate-200">{title}</h3>
    {hint && <p className="mt-0.5 text-slate-500">{hint}</p>}
    {pairs?.length ? (
      <ul className="mt-2 space-y-1.5">
        {pairs.map((c) => (
          <li key={`${c.agent}:${c.area}`} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-slate-300">{nameOf(c.agent)} <span className="text-slate-500">· {c.area}</span></span>
            <span className={`shrink-0 tabular-nums ${tone}`}>{tr('{n} of {m} landed', { n: c.landed, m: c.attempts })}</span>
          </li>
        ))}
      </ul>
    ) : <p className="mt-2 text-slate-500">{none}</p>}
  </section>
);

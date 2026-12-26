import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import ManagerCard, { lastDecision } from '../components/fleet/ManagerCard.jsx';
import { useAgents } from '../components/fleet/useAgents.js';
import { Empty, PageHeader, ago } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

const KIND = { request: 'question', answer: 'answer', decision: 'decision', alert: 'warning', report: 'report', error: 'error', risk: 'risk', insight: 'insight', blocker: 'blocker' };
const TONE = { warn: 'text-amber-300', error: 'text-rose-300', critical: 'text-rose-300' };

/** Those who supervise the agents: what each one decided, for whom, and what it wants from a person. */
export default function Managers({ managers }) {
  const briefs = managers?.briefs || [];
  const messages = managers?.messages || [];
  // Who answers for which agent, and the choices of model with their date. Without it the cards still
  // have what the briefs carry.
  const { data } = useResource('model-assignments', api.modelAssignments, { interval: SAFETY_NET_MS });
  const { nameOf } = useAgents();
  const agentsOf = (b) => data?.agents.filter((a) => a.manager === b.name).map((a) => a.agent) ?? (b.models || []).map((d) => d.agent);
  const waiting = briefs.filter((b) => b.status === 'alert').length;
  const ordered = [...briefs].sort((a, b) => (b.status === 'alert') - (a.status === 'alert'));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={tr('Managers')} subtitle={tr('Each one watches a part of the work and guides its agents. They do not write code.')}>
        {waiting > 0 && <span className="text-[12px] text-amber-300">{waiting === 1 ? tr('1 needs attention') : tr('{n} need attention', { n: waiting })}</span>}
      </PageHeader>

      {!briefs.length && <div className="card"><Empty icon="managers" title={tr('The managers are starting')} hint={tr('They report here within a few seconds.')} /></div>}
      <div className="grid gap-3 lg:grid-cols-2">
        {ordered.map((b) => (
          <ManagerCard key={b.name} brief={b} agents={agentsOf(b)} models={data?.agents ?? b.models} decision={lastDecision(b, messages, data?.history)} nameOf={nameOf} />
        ))}
      </div>

      <section className="card">
        <div className="border-b border-ink-800 px-4 py-3">
          <h3 className="text-[13px] font-medium text-slate-200">{tr('What they tell each other')}</h3>
        </div>
        {messages.length ? (
          <ul className="max-h-96 divide-y divide-ink-800 overflow-y-auto">
            {messages.map((m) => (
              <li key={m.id} className="px-4 py-2.5 text-[12px] leading-relaxed">
                <span className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-slate-500">
                  <span className="text-slate-300">{m.from} → {m.to === 'broadcast' ? tr('everyone') : m.to}</span>
                  <span className={TONE[m.severity] || ''}>{tr(KIND[m.kind] || m.kind)}</span>
                  <span>{ago(m.ts)}</span>
                </span>
                {m.title && <span className="block break-words text-slate-400">{m.title}</span>}
              </li>
            ))}
          </ul>
        ) : <Empty>{tr('No messages yet.')}</Empty>}
      </section>
    </div>
  );
}

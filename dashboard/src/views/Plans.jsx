import { useAgents } from '../components/fleet/useAgents.js';
import Icon from '../components/Icon.jsx';
import { AGENT_META, Empty, PageHeader, ago } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

const IMPORTANCE = {
  critical: { label: 'critical', cls: 'bg-rose-500/15 text-rose-300' },
  high: { label: 'high', cls: 'bg-amber-500/15 text-amber-300' },
  medium: { label: 'medium', cls: 'bg-sky-500/15 text-sky-300' },
  low: { label: 'low', cls: 'bg-slate-500/15 text-slate-300' },
};
const STATUS = { proposed: 'not carried out yet', executed: 'carried out', abandoned: 'dropped' };

/** What each agent meant to do before touching the code, with its reasons for and against. */
export default function Plans({ plans }) {
  const list = plans?.list || [];
  const { nameOf } = useAgents();
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title={tr('Plans')} subtitle={tr('Before touching the code, an agent writes down what it wants to do and weighs it. These are the latest.')} />
      {!list.length
        ? <div className="card"><Empty icon="plan" title={tr('No plans yet')} hint={tr('They show up here as soon as an agent starts working by itself.')} /></div>
        : <ul className="space-y-3">{list.map((p) => <Plan key={p.id} plan={p} agent={nameOf(p.agentId)} />)}</ul>}
    </div>
  );
}

function Plan({ plan: p, agent }) {
  const importance = IMPORTANCE[p.criticality];
  const steps = p.steps || [];
  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5 text-slate-300"><Icon name={AGENT_META[p.agentId]?.icon || 'agents'} /> {agent}</span>
        {p.criticality && <span className={`pill ${importance?.cls || 'bg-slate-500/15 text-slate-300'}`}>{importance ? tr(importance.label) : p.criticality}</span>}
        {p.status && <span>{STATUS[p.status] ? tr(STATUS[p.status]) : p.status}</span>}
        <span>{ago(p.createdAt)}</span>
        {p.proposalId && <a href="#/proposals" className="text-brand-light underline underline-offset-2">{tr('became proposal #{id}', { id: p.proposalId })}</a>}
      </div>
      <h3 className="mt-1.5 break-words text-[13px] font-medium text-slate-200">{p.title}</h3>
      {p.approach && <p className="mt-1 break-words text-[12px] leading-relaxed text-slate-400">{p.approach}</p>}
      {p.risks && <p className="mt-2 flex gap-2 text-[12px] leading-relaxed text-amber-300"><Icon name="alert" className="mt-0.5 shrink-0" /> <span className="min-w-0 break-words">{p.risks}</span></p>}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Reasons title={tr('Reasons for')} items={p.pros} />
        <Reasons title={tr('Reasons against')} items={p.cons} />
      </div>

      {(steps.length > 0 || p.files?.length > 0) && (
        <details className="mt-3 border-t border-ink-800 pt-3 text-[12px]">
          <summary className="cursor-pointer text-slate-500">{tr('Steps and files')}</summary>
          {steps.length > 0 && <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-300">{steps.map((s, i) => <li key={i} className="break-words">{String(s?.title ?? s)}</li>)}</ol>}
          {p.files?.length > 0 && <ul className="mt-2 space-y-0.5 font-mono text-[11px] text-slate-400">{p.files.map((f) => <li key={f} className="break-all">{f}</li>)}</ul>}
        </details>
      )}
    </li>
  );
}

const Reasons = ({ title, items }) => (items?.length ? (
  <div>
    <h4 className="text-[12px] text-slate-500">{title}</h4>
    <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-slate-300">{items.map((x, i) => <li key={i} className="break-words">{x}</li>)}</ul>
  </div>
) : null);

import { AGENT_META } from '../ui.jsx';
import { useState } from 'react';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { ConversationDialog } from './Conversation.jsx';
import { nFiles } from './words.js';

const MARK = {
  done: { icon: 'check', tint: 'text-emerald-400', label: 'landed' },
  failed: { icon: 'x', tint: 'text-rose-400', label: 'did not land' },
  running: { icon: 'refresh', tint: 'text-sky-300', label: 'in progress' },
};
const KIND = { improvement: { label: 'improvement' }, feature: { label: 'feature' } };

/** A repair has to come with a test that fails without it. */
const PROOF = {
  proved: ['text-emerald-300', 'Its test fails without the repair and passes with it.'],
  passes_before: ['text-amber-300', 'Its test also passes without the repair: it does not show the defect.'],
  fails_now: ['text-amber-300', 'Its test fails even with the repair.'],
  not_run: ['text-slate-500', 'Its test could not be run on its own, so nothing shows that the defect is gone.'],
};

/** What the run set out to do, how one would know it worked, and why each part that failed did. */
export function RunTasks({ tasks, plan, runId }) {
  const [reading, setReading] = useState(null);
  if (!tasks?.length) return null;
  const landed = tasks.filter((t) => t.status === 'done').length;
  const planned = (t) => plan?.tasks?.find((p) => p.title === t.title);
  return (
    <section className="border-b border-ink-800 px-4 py-3">
      <h3 className="mb-1.5 text-[12px] font-medium text-slate-300">{tr('Tasks')} <span className="font-normal text-slate-500">{tr('{n} of {m} landed', { n: landed, m: tasks.length })}</span></h3>
      <ul className="space-y-1">
        {tasks.map((t) => {
          const mark = MARK[t.status] || { icon: 'circle', tint: 'text-slate-600', label: 'to do' };
          const agent = AGENT_META[t.agent] || {};
          const { acceptance, breaks, opinion, stages } = planned(t) || {};
          const [proofTint, proof] = PROOF[t.proof?.status] || [];
          return (
            <li key={t.id} className="text-[12px]">
              <div className="flex flex-wrap items-start gap-x-2">
                <span className={mark.tint}><Icon name={mark.icon} label={tr(mark.label)} /></span>
                <span className="min-w-0 flex-1 basis-48 text-slate-300">{t.title}</span>
                <span className="text-[11px] text-slate-500">{KIND[t.kind] ? tr(KIND[t.kind].label) : t.kind}</span>
                {t.agent && <span className={`shrink-0 text-[11px] ${agent.tint || 'text-slate-500'}`}><Icon name={agent.icon} /> {t.agent}</span>}
                {runId != null && t.status !== 'pending' && <button type="button" className="shrink-0 text-[11px] text-sky-300 underline-offset-2 hover:underline" onClick={() => setReading(t)} aria-label={tr('Read how it was done: {title}', { title: t.title })}>{tr('Read how it was done')}</button>}
                {t.filesChanged?.length > 0 && <span className="shrink-0 text-[11px] text-slate-500">{nFiles(t.filesChanged.length)}</span>}
              </div>
              {acceptance && <p className="ml-6 text-[11px] leading-relaxed text-slate-500">{tr('It has worked when: {condition}', { condition: acceptance })}</p>}
              {breaks?.length > 0 && <p className="ml-6 text-[11px] leading-relaxed text-amber-300">{tr('Removes on purpose: {names}', { names: breaks.join(', ') })}</p>}
              {stages?.length > 1 && <p className="ml-6 text-[11px] leading-relaxed text-slate-500">{tr('First of {n} stages. The others follow, one per run: {titles}.', { n: stages.length, titles: stages.slice(1).map((s) => s.title).join('; ') })}</p>}
              {opinion?.why && <p className="ml-6 text-[11px] leading-relaxed text-slate-400">{opinion.verdict === 'fix' ? tr('Corrected by the second reader of the plan: {why}', { why: opinion.why }) : tr('The second reader of the plan doubts it: {why}', { why: opinion.why })}</p>}
              {proof && <p className={`ml-6 text-[11px] leading-relaxed ${proofTint}`} title={t.proof.why}>{tr(proof)}</p>}
              {t.status === 'failed' && (t.error || t.summary) && (
                <div className="ml-6 mt-0.5 rounded border border-rose-900/40 bg-rose-950/20 px-2 py-1 text-[11px] leading-relaxed text-rose-300">{say(t.error || t.summary)}</div>
              )}
            </li>
          );
        })}
      </ul>
      {plan?.rejected?.length > 0 && (
        <details className="mt-2 text-[12px]">
          <summary className="cursor-pointer text-slate-400">{tr('Left out of the plan: {n}', { n: plan.rejected.length })}</summary>
          <ul className="mt-1 space-y-1 pl-6">
            {plan.rejected.map((r, i) => <li key={i} className="text-slate-400">{r.title}{r.pathIssue && <span className="block text-[11px] text-slate-500">{say(r.pathIssue)}</span>}</li>)}
          </ul>
        </details>
      )}
      {reading && <ConversationDialog iteration={runId} task={reading.id} title={reading.title} onClose={() => setReading(null)} />}
    </section>
  );
}

/** Which tasks were done at the same time. Not shown when there was only one at a time. */
export function ParallelTasks({ waves, tasks, savedMs }) {
  if (!waves?.some((w) => w.tasks.length > 1)) return null;
  return (
    <section className="border-b border-ink-800 px-4 py-3">
      <h3 className="mb-1.5 text-[12px] font-medium text-slate-300">
        {tr('Done at the same time')}
        {savedMs > 1000 && <span className="ml-2 font-normal text-emerald-300">{tr('about {n} seconds saved', { n: Math.round(savedMs / 1000) })}</span>}
      </h3>
      <ol className="space-y-1">
        {waves.map((w) => (
          <li key={w.wave} className="flex items-start gap-2">
            <span className="w-4 shrink-0 text-[11px] tabular-nums text-slate-500">{w.wave}</span>
            <div className="flex min-w-0 flex-1 flex-wrap gap-1">
              {w.tasks.map((i) => {
                const t = tasks?.[i];
                return (
                  <span key={i} className="flex max-w-[240px] items-center gap-1 rounded bg-ink-800 px-2 py-0.5 text-[11px] text-slate-300" title={t?.title}>
                    <Icon name={AGENT_META[t?.agent]?.icon} /> <span className="truncate">{t?.title || tr('task {n}', { n: i + 1 })}</span>
                  </span>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

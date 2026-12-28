import { useState } from 'react';
import { api } from '../../api.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { Spinner } from '../ui.jsx';
import { PROPOSAL_STATUS, RunStatus, Tag } from '../runs/pills.jsx';
import { nFiles } from '../runs/words.js';

/** Tool calls that change something get a louder colour than the ones that only look. */
export const MUTATING = new Set([
  'approve_proposal', 'reject_proposal', 'reverify_proposal', 'configure_agent', 'run_agent', 'control_loop',
  'run_research', 'ask_researcher', 'run_compliance_check', 'build_context', 'switch_project', 'decide_advice',
]);

/** A proposal or a run the answer names: what it is now, and what can be done about it without leaving the conversation. */
function Card({ card, onOpen, onChanged }) {
  const [state, setState] = useState({ busy: false, status: null, error: null });
  const proposal = card.kind === 'proposal';
  const status = state.status || card.status;
  const approve = async () => {
    setState({ busy: true, status: null, error: null });
    try {
      await api.approve(card.id);
      setState({ busy: false, status: 'applied', error: null });
      onChanged?.();
    } catch (e) { setState({ busy: false, status: null, error: e.message }); }
  };
  const title = card.title || tr('Run without a plan');
  return (
    <article className="rounded-lg border border-ink-700 bg-ink-900 p-2.5 text-left text-[12px]" aria-label={`#${card.id} ${title}`}>
      <div className="flex items-start gap-2">
        <span className="mt-0.5 text-slate-500"><Icon name={proposal ? 'proposal' : 'runs'} /></span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-slate-200"><span className="mr-1 font-mono text-[11px] text-slate-500">#{card.id}</span>{title}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            {proposal ? <Tag of={PROPOSAL_STATUS} is={status} /> : <RunStatus status={status} />}
            {[card.agent, card.score != null && tr('score {n}', { n: card.score }), card.files > 0 && nFiles(card.files)].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      {state.error && <p role="alert" className="mt-1.5 text-[11px] text-rose-300">{state.error}</p>}
      <div className="mt-2 flex gap-1.5">
        <button type="button" className="btn-ghost" onClick={() => onOpen?.(card)}>{tr('Open')}</button>
        {/* One that failed its checks is approved where one can read why, not from here. */}
        {proposal && status === 'verified' && <button type="button" className="btn-success" onClick={approve} disabled={state.busy}>{state.busy ? <Spinner /> : <Icon name="check" />} {tr('Approve')}</button>}
      </div>
    </article>
  );
}

export default function Bubble({ message: m, streaming, onCorrect, onRetry, onOpen, onChanged }) {
  const isUser = m.role === 'user';
  const [draft, setDraft] = useState(null); // what is being corrected
  const tools = m.meta?.tools;
  const send = () => { const text = draft.trim(); setDraft(null); if (text) onCorrect(text); };
  return (
    <div className={`flex gap-2 ${isUser ? 'flex-row-reverse' : ''}`}>
      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] ${isUser ? 'bg-emerald-500/20' : 'bg-brand/20'}`}>
        <Icon name={isUser ? 'user' : 'hat'} />
      </span>
      <div className={`min-w-0 ${draft === null ? 'max-w-[85%]' : 'flex-1'} ${isUser ? 'items-end text-right' : ''}`}>
        {!!m.images?.length && (
          <div className="mb-1 flex flex-wrap gap-1">
            {m.images.map((src, i) => <img key={i} src={src} alt={tr('attached image')} className="h-16 w-16 rounded-lg border border-ink-700 object-cover" />)}
          </div>
        )}
        {!!tools?.length && (
          <div className="mb-1.5 space-y-0.5 text-left">
            {tools.map((t, i) => {
              const does = MUTATING.has(t.name);
              return (
                <div key={i} className="flex items-start gap-1.5 font-mono text-[10px]">
                  <span className={does ? 'text-amber-500' : 'text-slate-600'}>{does ? <Icon name="bolt" /> : '·'}</span>
                  <span className={does ? 'text-amber-400' : 'text-slate-600'}>{t.name}</span>
                  <span className="min-w-0 truncate text-slate-600">{Object.entries(t.args ?? {}).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')}</span>
                </div>
              );
            })}
          </div>
        )}

        {draft !== null ? (
          <div className="space-y-1.5 text-left">
            <textarea autoFocus className="input text-[12px]" rows={3} value={draft} aria-label={tr('Correct the message')} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <p className="text-[11px] text-slate-500">{tr('What was said after it goes away.')}</p>
            <div className="flex justify-end gap-1.5">
              <button type="button" className="btn-ghost" onClick={() => setDraft(null)}>{tr('Cancel')}</button>
              <button type="button" className="btn-primary" onClick={send} disabled={!draft.trim()}>{tr('Send')}</button>
            </div>
          </div>
        ) : (m.content || !tools?.length) && (
          <div className={`inline-block max-w-full whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-left text-[12px] leading-relaxed ${isUser ? 'bg-emerald-500/15 text-emerald-300' : 'bg-ink-800/60 text-slate-300'}`}>
            {m.content}
            {streaming && !m.content && <Spinner className="text-slate-500" />}
            {streaming && m.content && <span className="ml-0.5 inline-block h-3 w-1 animate-pulse bg-emerald-400 align-middle" />}
          </div>
        )}
        {!!m.cards?.length && <div className="mt-2 space-y-1.5">{m.cards.map((c) => <Card key={`${c.kind}${c.id}`} card={c} onOpen={onOpen} onChanged={onChanged} />)}</div>}
        {draft === null && (onCorrect || onRetry) && (
          <div className={`mt-1 flex gap-1 ${isUser ? 'justify-end' : ''}`}>
            {onCorrect && <button type="button" className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] text-slate-500 hover:text-slate-200" onClick={() => setDraft(m.content)}><Icon name="edit" /> {tr('Correct')}</button>}
            {onRetry && <button type="button" className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] text-slate-500 hover:text-slate-200" onClick={onRetry}><Icon name="refresh" /> {tr('Try again')}</button>}
          </div>
        )}
      </div>
    </div>
  );
}

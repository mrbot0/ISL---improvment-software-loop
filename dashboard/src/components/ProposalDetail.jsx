import { useEffect, useState } from 'react';
import { useFocusTrap } from '../useFocusTrap.js';
import { useResource } from '../hooks.js';
import { api } from '../api.js';
import { AGENT_META, Churn, Spinner, ago } from './ui.jsx';
import DiffViewer from './DiffViewer.jsx';
import { asEntry, asInstructions, useLineComments } from './lineComments.js';
import { accentRgb } from './charts.jsx';
import Icon from './Icon.jsx';
import { Resource } from './Resource.jsx';
import { PROPOSAL_STATUS, SEVERITY, Tag } from './runs/pills.jsx';
import Sureness from './fleet/Sureness.jsx';
import { t as tr } from '../i18n.js';

const OPEN = ['verifying', 'verified', 'failed'];
const confidenceTone = (c) => (c >= 70 ? 'emerald' : c >= 40 ? 'amber' : 'rose');

/** One proposal, over the page. A new one starts from scratch: a note written for the last must not travel with it. */
export default function ProposalDetail({ id, onClose, onChanged }) {
  return <Panel onClose={onClose}><Proposal key={id} id={id} onChanged={onChanged} /></Panel>;
}

function Proposal({ id, onChanged }) {
  const [checking, setChecking] = useState(false);
  // Its checks take a while and end without an event: ask again only while they are going.
  const res = useResource(`proposal:${id}`, () => api.proposal(id), { interval: checking ? 5000 : 0 });
  const p = res.data;
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');
  const comments = useLineComments(`proposal:${id}`);
  useEffect(() => setChecking(p?.status === 'verifying'), [p?.status]);

  const act = async (what, fn) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
      onChanged?.();
    } catch (e) {
      setError(e.message);
    } finally {
      res.refetch();
      setBusy(null);
    }
  };

  if (!p) return <div className="p-5"><Resource {...res} rows={6} emptyTitle={tr('This proposal was not found')} /></div>;
  const isIdea = p.status === 'idea';
  const reject = () => act('reject', async () => {
    await api.reject(p.id, [note.trim(), asInstructions(comments.list)].filter(Boolean).join('\n'));
    comments.clear();
  });
  const approve = () => act('approve', async () => {
    await api.approve(p.id, note);
    if (!comments.list.length) return;
    await api.addFeature(asEntry(comments.list, p.title));
    comments.clear();
  });
  const decided = !OPEN.includes(p.status);

  return (
    <>
      <div className="border-b border-ink-800 px-5 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base"><Icon name={AGENT_META[p.agentId]?.icon || 'agents'} label={p.agentId} /></span>
          <span className="font-mono text-[11px] text-slate-500">#{p.id}</span>
          <Tag of={PROPOSAL_STATUS} is={p.status} />
          <Tag of={SEVERITY} is={p.severity} />
          {p.confidence != null && (
            <span className="pill" style={{ background: accentRgb(confidenceTone(p.confidence), 0.13), color: accentRgb(confidenceTone(p.confidence)) }} title={tr('How sure the agent is of its own work')}>
              {tr('{n}% sure', { n: p.confidence })}
            </span>
          )}
          <span className="ml-auto flex items-center gap-2 text-[11px] text-slate-500">{!isIdea && <Churn additions={p.additions ?? 0} deletions={p.deletions ?? 0} />} {ago(p.createdAt)}</span>
        </div>
        <h2 className="mt-2 text-base font-semibold text-white">{p.title}</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-slate-400">{p.rationale}</p>
        {!isIdea && !decided && <div className="mt-1"><Sureness agentId={p.agentId} /></div>}
        {p.paths?.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {p.paths.map((f) => <code key={f} className="break-all rounded bg-ink-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-400">{f}</code>)}
          </div>
        )}
        {p.appliedRef && (
          <p className="mt-2 text-[12px] text-emerald-300">
            {p.appliedRef === 'working-tree' ? tr('Written straight into your working copy') : <>{tr('Landed on')} <code className="font-mono">{p.appliedRef}</code></>}
          </p>
        )}
      </div>

      {p.verification && <Checks result={p.verification} />}

      <div className="min-h-0 flex-1 overflow-auto bg-ink-950/60">
        {isIdea ? (
          <p className="mx-auto max-w-md p-6 text-center text-[12px] leading-relaxed text-slate-400">
            {tr('This is an idea found online, not code yet. It is in the backlog, and the fleet will work on it when the loop runs.')}
          </p>
        ) : <DiffViewer diff={p.diff} comments={decided ? null : comments} />}
      </div>

      <div className="space-y-2 border-t border-ink-800 bg-ink-900/70 px-5 py-3">
        {error && <p role="alert" className="text-[12px] text-rose-300">{error}</p>}
        {p.status === 'failed' && (
          <p className="rounded-lg border border-amber-900/50 bg-amber-950/30 px-2.5 py-1.5 text-[12px] text-amber-300">{tr('The checks failed. If you approve it, the code lands anyway.')}</p>
        )}
        {!decided && comments.list.length > 0 && (
          <p role="status" className="text-[12px] text-sky-300">
            {comments.list.length === 1 ? tr('1 comment on the lines.') : tr('{n} comments on the lines.', { n: comments.list.length })} {tr('If you reject the change, the agent reads them as the reason. If you approve it, they become an entry of the backlog.')}
          </p>
        )}
        {isIdea ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-slate-500">{tr('If it is of no use, take it off the list.')}</span>
            <button type="button" className="btn-danger" disabled={!!busy} data-review="reject" onClick={() => act('reject', () => api.reject(p.id, 'dismissed research idea'))}>{busy === 'reject' && <Spinner />} {tr('Discard the idea')}</button>
          </div>
        ) : decided ? (
          p.status !== 'applied' && <div className="flex justify-end"><Recheck busy={busy} onClick={() => act('reverify', () => api.reverify(p.id))} /></div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr('Note (optional)')} aria-label={tr('Note (optional)')} className="input min-w-0 flex-1 basis-48" />
            <Recheck busy={busy} onClick={() => act('reverify', () => api.reverify(p.id))} />
            <button type="button" className="btn-danger" disabled={!!busy} data-review="reject" onClick={reject}>{busy === 'reject' ? <Spinner /> : <Icon name="x" />} {tr('Reject')}</button>
            <button type="button" className="btn-primary" disabled={!!busy} data-review="approve" onClick={approve}>
              {busy === 'approve' ? <Spinner /> : <Icon name="check" />} {p.verification?.ok ? tr('Approve') : tr('Approve anyway')}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

const Recheck = ({ busy, onClick }) => (
  <button type="button" className="btn-ghost" disabled={!!busy} onClick={onClick}>{busy === 'reverify' ? <Spinner /> : <Icon name="restart" />} {tr('Check again')}</button>
);

const CHECK = {
  skipped: { icon: 'minus', tint: 'text-slate-500', label: 'skipped' },
  ok: { icon: 'check', tint: 'text-emerald-400', label: 'passed' },
  failed: { icon: 'x', tint: 'text-rose-400', label: 'did not pass' },
};

function Checks({ result }) {
  return (
    <section className="border-b border-ink-800 bg-ink-900/40 px-5 py-3">
      <h3 className={`text-[12px] font-medium ${result.skipped ? 'text-slate-400' : result.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
        {result.skipped ? tr('No automatic check covers these files') : result.ok ? tr('The checks passed') : tr('The checks failed')}
      </h3>
      {result.checks?.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {result.checks.map((c) => {
            const look = CHECK[c.skipped ? 'skipped' : c.ok ? 'ok' : 'failed'];
            return (
              <details key={c.name} className="group">
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-[12px]">
                  <span className={look.tint}><Icon name={look.icon} label={tr(look.label)} /></span>
                  <code className="font-mono text-slate-300">{c.name}</code>
                  {!c.skipped && c.ms != null && <span className="tabular-nums text-slate-500">{c.ms < 1000 ? `${c.ms} ms` : `${(c.ms / 1000).toFixed(1)} s`}</span>}
                  {!c.ok && !c.skipped && c.exitCode != null && <span className="text-rose-300">{tr('exit code {code}', { code: c.exitCode })}</span>}
                  <span className="text-slate-500 group-open:hidden">{tr('show the output')}</span>
                </summary>
                <pre className="mt-1.5 max-h-56 overflow-auto rounded-lg bg-ink-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-400">{c.output || tr('no output')}</pre>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Panel({ children, onClose }) {
  const trapRef = useFocusTrap(true, onClose);
  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        ref={trapRef}
        data-review=""
        role="dialog"
        aria-modal="true"
        aria-label={tr('Proposal')}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-4xl flex-col border-l border-ink-700 bg-ink-900 shadow-2xl"
      >
        <div className="flex justify-end px-3 pt-3"><button type="button" onClick={onClose} className="btn-ghost" aria-label={tr('Close')}><Icon name="x" /></button></div>
        {children}
      </div>
    </div>
  );
}

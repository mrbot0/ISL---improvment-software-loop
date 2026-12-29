import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { Resource } from '../components/Resource.jsx';
import { ago, CardHead, Empty, PageHeader, Pill, Spinner } from '../components/ui.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import DiffViewer from '../components/DiffViewer.jsx';
import Icon from '../components/Icon.jsx';
import { CHECKS, CHECK_STATE, word } from '../components/ship/words.js';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/**
 * Is the app working now, and can it be made to work?
 *
 * Checking and repairing both happen in a throwaway copy that includes the files being edited, so the
 * answer is about the code as it really is and nothing here writes to it. A repair is a proposal to read.
 */
export default function Repair({ toast }) {
  const [busy, setBusy] = useState(null); // 'diagnose' or 'repair'
  const [result, setResult] = useState(null); // the last repair attempt
  const [confirm, confirmUI] = useConfirm();
  const res = useResource('repair', () => api.repairState(), { interval: 0 });
  const { data, refetch } = res;
  if (!data) return <Resource {...res} rows={3} emptyTitle={tr('Nothing to show')} />;

  const last = result?.findings ? result : data.last;
  const findings = last?.findings || [];
  const broken = findings.some((f) => !f.ok && !f.skipped);

  const run = async (kind) => {
    setBusy(kind);
    try {
      const r = kind === 'diagnose' ? await api.repairDiagnose() : await api.repairRun();
      if (r?.error) { toast?.(r.error, { type: 'error' }); return; }
      setResult(kind === 'repair' ? r : null);
      await refetch();
      toast?.(r.summary || tr('Done'), { type: r.ok === false || r.repaired === false ? 'info' : 'success' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const repair = async () => {
    if (await confirm({
      title: tr('Try to repair the app?'),
      message: tr('An agent works on a throwaway copy and gives you a change to read. Your files are not touched. It can take a few minutes.'),
      confirmLabel: tr('Repair'),
      tone: 'primary',
    })) run('repair');
  };

  return (
    <div className="page-narrow">
      {confirmUI}
      <PageHeader title={tr('Does the app work now?')} subtitle={tr('It is started in a throwaway copy, with the changes you have not committed. Your files are never touched.')}>
        <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => run('diagnose')}>
          {busy === 'diagnose' ? <><Spinner /> {tr('Checking…')}</> : <><Icon name="refresh" /> {tr('Check now')}</>}
        </button>
        <button type="button" className="btn-primary" disabled={!!busy} onClick={repair}>
          {busy === 'repair' ? <><Spinner /> {tr('Repairing…')}</> : <><Icon name="wrench" /> {tr('Repair')}</>}
        </button>
      </PageHeader>

      {last && (
        <section className="card p-4" role="status">
          <p className={`text-lead font-medium ${last.error || broken ? 'text-bad' : findings.some((f) => f.ok && !f.skipped) ? 'text-good' : 'text-slate-300'}`}>{last.error || last.summary}</p>
          {last.checkedAt && (
            <p className="mt-0.5 text-note text-slate-500">
              {[
                tr('checked {time}', { time: ago(last.checkedAt) }),
                last.commit && tr('at commit {sha}', { sha: String(last.commit).slice(0, 8) }),
                last.dirty && (last.uncommittedFiles === 1 ? tr('with 1 file not committed') : tr('with {n} files not committed', { n: last.uncommittedFiles })),
              ].filter(Boolean).join(' · ')}
            </p>
          )}
        </section>
      )}

      {result && (
        <section className={`card p-4 ${result.repaired ? 'border-good' : ''}`}>
          <h3 className="text-lead font-semibold text-white">{tr('The repair')}</h3>
          <p className={`mt-1 text-body ${result.repaired ? 'text-good' : result.nothingToDo ? 'text-slate-300' : 'text-warn'}`}>{result.summary}</p>
          {result.fixes?.length > 0 && (
            <ul className="mt-2 space-y-1 text-note">
              {result.fixes.map((f, i) => (
                <li key={`${f.file}-${i}`}><code className="break-all font-mono text-slate-300">{f.file || '—'}</code>{f.why && <span className="block text-slate-500">{say(f.why)}</span>}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {result?.diff && (
        <section className="card flex h-[60vh] flex-col">
          <CardHead title={result.files?.length === 1 ? tr('The change that repairs it: 1 file') : tr('The change that repairs it: {n} files', { n: result.files?.length || 0 })} level={3} />
          <div className="min-h-0 flex-1 overflow-hidden"><DiffViewer diff={result.diff} /></div>
        </section>
      )}

      {findings.length === 0
        ? !last?.error && <Empty icon="wrench" title={tr('Not checked yet')} hint={tr('Press "Check now": the app is started in a throwaway copy and you see what does not work.')} />
        : (
          <section className="card">
            <CardHead title={tr('What is checked')} level={3} />
            <ul className="divide-y divide-ink-800/60">{findings.map((f) => <Finding key={f.area} finding={f} />)}</ul>
          </section>
        )}
    </div>
  );
}

function Finding({ finding: f }) {
  const [open, setOpen] = useState(false);
  // A part the project does not have was never tested: it must not look like one that works.
  const state = f.skipped ? 'skipped' : f.ok ? 'ok' : 'fail';
  return (
    <li className="px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-body font-medium text-slate-200">{word(CHECKS, f.area)}</span>
        <Pill tone={CHECK_STATE[state].tone}>{word(CHECK_STATE, state)}</Pill>
      </div>
      <p className={`mt-0.5 text-note ${state === 'fail' ? 'text-bad' : 'text-slate-500'}`}>{f.reason}</p>
      {f.output && (
        <>
          <button type="button" aria-expanded={open} className="mt-1 inline-flex items-center gap-1 text-note text-slate-400 hover:text-slate-200" onClick={() => setOpen((v) => !v)}>
            <Icon name={open ? 'chevron-down' : 'chevron-right'} /> {open ? tr('Hide what it printed') : tr('Show what it printed')}
          </button>
          {open && <pre className="mt-1 max-h-64 overflow-auto rounded border border-ink-800 bg-ink-950/60 p-2 text-note leading-relaxed text-slate-400">{f.output}</pre>}
        </>
      )}
    </li>
  );
}

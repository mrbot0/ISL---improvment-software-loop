import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Resource } from '../components/Resource.jsx';
import { Empty, PageHeader, SeverityPill, Spinner, ago } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { useAction, useRights } from '../components/rules/hooks.js';
import { Note, Panel } from '../components/rules/parts.jsx';
import TeamRules from '../components/rules/TeamRules.jsx';
import { cutShort } from '../components/project/contextJob.js';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const TABS = [['report', 'Where the code breaks them'], ['rules', 'The rules'], ['interface', 'Interface']];

/** The rules good code follows, for every language ISL recognises, and the places where this project does not. */
export default function Compliance({ codeStats, events, toast }) {
  const [tab, setTab] = useFilter('show', 'report');
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Best practices')} subtitle={tr('The rules good code follows, and where this project breaks them.')} />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('Section')}>
        {TABS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={`rounded-lg px-2.5 py-1 text-[12px] transition-colors ${tab === id ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}>{tr(label)}</button>
        ))}
      </div>
      {tab === 'report' && <Report codeStats={codeStats} events={events} toast={toast} />}
      {tab === 'rules' && <TeamRules codeStats={codeStats} toast={toast} />}
      {tab === 'interface' && <Interface toast={toast} />}
    </div>
  );
}

/** The end of a check is announced. This is for when the announcement is lost. */
const GIVE_UP_MS = 5 * 60_000;

function Report({ codeStats, events, toast }) {
  const [waiting, setWaiting] = useState(null); // the last run when the check was started
  const res = useResource('compliance', () => api.compliance(), { interval: waiting ? 5000 : SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const { can } = useRights();
  const { data } = res;
  const last = data?.lastRun;

  const checks = (events || []).filter((e) => e.type === 'compliance.checked').length;
  const cut = waiting ? null : cutShort(events, 'compliance.checked');

  useEffect(() => { if (waiting && ((last?.id ?? null) !== waiting.id || checks > waiting.checks)) setWaiting(null); }, [waiting, last?.id, checks]);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setWaiting(null), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const run = async () => {
    const answer = await act(() => api.complianceCheck());
    if (!answer) return;
    setWaiting({ id: last?.id ?? null, checks });
    toast?.(answer.busy ? tr('A check is already running') : tr('Check started. It takes a minute or two.'), { type: 'info' });
  };
  const resolve = async (f) => { if (await act(() => api.resolveCompliance(f.id))) res.refetch(); };

  const languages = (codeStats?.byLanguage || []).filter((l) => l.pct != null);
  const score = last?.score;

  return (
    <Resource {...res} rows={5} isEmpty={(d) => !d?.findings} emptyTitle={tr('No figures yet')}>
      {(d) => (
        <div className="space-y-3">
          <Panel
            title={tr('Result of the last check')}
            subtitle={tr('A model reads a few files for each language and compares them with the rules. It is a sample, not the whole project.')}
            action={can('loop.run') && <button type="button" className="btn-primary" disabled={busy || !!waiting} onClick={run}>{waiting ? <><Spinner /> {tr('Checking…')}</> : <><Icon name="play" /> {tr('Check now')}</>}</button>}
          >
            {cut && <Note tone="warn">{tr('The check did not finish: {why}. What was found before is still listed.', { why: say(cut) })}</Note>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Figure label={tr('Score')} value={score ?? '—'} tone={score == null ? '' : score >= 80 ? 'text-emerald-400' : score >= 60 ? 'text-amber-400' : 'text-rose-400'} />
              <Figure label={tr('Rules broken')} value={d.openViolations ?? d.findings.length} tone={d.openViolations ? 'text-amber-400' : ''} />
              <Figure label={tr('Files read')} value={last?.filesChecked ?? '—'} />
              <Figure label={tr('Last check')} value={last?.ts ? ago(last.ts) : tr('never')} />
            </div>
            {languages.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5">
                {languages.map((l) => {
                  const found = d.byLanguage?.find((b) => b.language === l.key);
                  const checked = !!last?.languages?.includes?.(l.key);
                  return (
                    <li key={l.key} className={`rounded-lg px-2 py-1 text-[11px] ${found ? (found.severe ? 'bg-rose-500/15 text-rose-300' : 'bg-amber-500/15 text-amber-300') : checked ? 'bg-emerald-500/15 text-emerald-300' : 'bg-ink-800/60 text-slate-400'}`}>
                      {l.lang}: {found ? (found.violations === 1 ? tr('1 problem') : tr('{n} problems', { n: found.violations })) : checked ? tr('no problems') : tr('not checked')}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-[12px] text-slate-500">{tr('No programming language was recognised yet. Build the context of the project first.')}</p>}
          </Panel>

          <Panel title={tr('Where the code breaks the rules')}>
            {!d.findings.length && (last
              ? <Empty icon="check" title={tr('No problems found')} hint={tr('In the files read by the last check.')} />
              : <Empty icon="clipboard" title={tr('Never checked')} hint={tr('Start a check to see where the code breaks the rules.')} />)}
            <ul className="divide-y divide-ink-800">
              {d.findings.map((f) => (
                <li key={f.id} className="flex items-start gap-3 py-2.5">
                  <SeverityPill severity={f.severity} />
                  <div className="min-w-0 flex-1">
                    {f.title && <div className="break-words text-[12px] font-medium text-slate-200">{f.title}</div>}
                    <div className="break-words text-[12px] text-slate-400">{f.message}</div>
                    {f.relPath && <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{f.relPath}{f.line ? `:${f.line}` : ''}</div>}
                  </div>
                  {can('backlog.write') && <button type="button" className="btn-ghost" disabled={busy} onClick={() => resolve(f)} aria-label={tr('Mark as solved: {title}', { title: f.title || f.message })}>{tr('Solved')}</button>}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </Resource>
  );
}

const Figure = ({ label, value, tone }) => (
  <div className="rounded-lg bg-ink-800/40 px-3 py-2">
    <div className="stat-label">{label}</div>
    <div className={`mt-0.5 text-lg font-semibold tabular-nums ${tone || 'text-white'}`}>{value}</div>
  </div>
);

const KINDS = [
  ['click-non-interactive', 'Clickable things a keyboard cannot reach'],
  ['img-no-alt', 'Images without a description'],
  ['anchor-no-href', 'Links that lead nowhere'],
  ['hardcoded-string', 'Text that is not translated'],
];

/** What makes the interface of the project hard to use for somebody. Reading the source only, so it takes a moment. */
function Interface({ toast }) {
  const res = useResource('frontend-audit', () => api.frontendAudit());
  const [busy, act] = useAction(toast);
  const { can } = useRights();
  const files = res.data?.files || [];
  const seed = async () => {
    const answer = await act(() => api.seedFrontendAudit(5));
    if (answer) toast?.(!answer.added ? tr('These files were already in the backlog') : answer.added === 1 ? tr('1 task added to the backlog') : tr('{n} tasks added to the backlog', { n: answer.added }), { type: answer.added ? 'success' : 'info' });
  };
  return (
    <Panel
      title={tr('Can everybody use it?')}
      subtitle={tr('Looks for what stops a person who uses a keyboard, a screen reader or another language. It reads JSX, TSX, Vue and Svelte files.')}
      action={files.length > 0 && can('backlog.write') && <button type="button" className="btn-primary" disabled={busy} onClick={seed}>{busy ? <Spinner /> : <Icon name="plus" />} {files.length === 1 ? tr('Add the file to the backlog') : tr('Add the worst {n} files to the backlog', { n: Math.min(5, files.length) })}</button>}
    >
      <Resource {...res} rows={4} isEmpty={(d) => d?.scanned == null} emptyTitle={tr('No figures yet')}>
        {(d) => (!d.scanned ? <Note>{tr('No interface file of these kinds was found in the project, so there is nothing to check here.')}</Note> : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {KINDS.map(([k, label]) => <Figure key={k} label={tr(label)} value={d.totals?.[k] || 0} tone={d.totals?.[k] ? 'text-amber-400' : 'text-slate-500'} />)}
            </div>
            {!files.length && <Empty icon="check" title={tr('No problems found')} hint={d.scanned === 1 ? tr('1 file read.') : tr('{n} files read.', { n: d.scanned })} />}
            {files.length > 0 && (
              <ul className="max-h-96 divide-y divide-ink-800 overflow-y-auto">
                {files.map((f) => (
                  <li key={f.file} className="flex items-baseline gap-3 py-1.5 text-[12px]">
                    <span className="w-24 shrink-0 tabular-nums text-slate-400">{f.count === 1 ? tr('1 problem') : tr('{n} problems', { n: f.count })}</span>
                    <span className="min-w-0 flex-1 break-all font-mono text-slate-300">{f.file}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ))}
      </Resource>
    </Panel>
  );
}

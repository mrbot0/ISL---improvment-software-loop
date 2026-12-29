import { api } from '../api.js';
import { useResource, invalidateResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Resource } from '../components/Resource.jsx';
import { Empty, PageHeader, SeverityPill, Spinner, ago } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import TrialAttacks from '../components/rules/TrialAttacks.jsx';
import { useAction, useRights, useRunning } from '../components/rules/hooks.js';
import { Note, Panel } from '../components/rules/parts.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const REFUSED = [
  ['key', 'Secrets written in the code: keys, tokens, passwords'],
  ['shield', 'Sign-in, permission or ownership checks taken away'],
  ['unlock', 'Certificate checks switched off'],
  ['alert', 'Commands that destroy data: dropping tables, deleting every row, wiping folders'],
];

/** What the security check found in the changes of the fleet, and the known holes in the dependencies. */
export default function Security({ toast }) {
  const res = useResource(
    'security:risk',
    () => api.managers().then((j) => (j?.briefs || []).find((m) => m.name === 'Risk') || { gateFindings: [], gateVetoes: 0, stats: {} }),
    { interval: SAFETY_NET_MS },
  );
  const { known } = useRights();
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Security')} subtitle={tr('Every change is checked before it is saved. A dangerous one is refused, whatever its score.')} />
      <Resource {...res} rows={5}>
        {(risk) => {
          const findings = risk.gateFindings || [];
          return (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Figure label={tr('Dangerous changes refused')} value={risk.gateVetoes || 0} hint={tr('in the last {n} days', { n: risk.gateDays ?? 14 })} />
                <Figure label={tr('Latest warnings')} value={findings.length} hint={tr('the last 12 at most')} />
                <Figure label={tr('Critical proposals waiting')} value={risk.stats?.critical ?? 0} tone={risk.stats?.critical ? 'text-amber-400' : ''} />
              </div>

              <Panel title={tr('What the check found')}>
                {!findings.length && <Empty icon="check" title={tr('Nothing found')} hint={tr('No dangerous change in the last {n} days.', { n: risk.gateDays ?? 14 })} />}
                <ul className="divide-y divide-ink-800">
                  {findings.map((f, i) => (
                    <li key={`${f.kind}:${f.file}:${i}`} className="flex items-start gap-3 py-2">
                      <SeverityPill severity={f.severity} />
                      <div className="min-w-0 flex-1">
                        <div className="break-words text-[12px] text-slate-200">{say(f.message)}</div>
                        <div className="break-all text-[11px] text-slate-500">{f.kind}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel title={tr('Always refused')} subtitle={tr('Weak encryption, code built from text and logs switched off do not stop a change, but they lower its score.')}>
                <ul className="grid gap-1.5 text-[12px] text-slate-400 sm:grid-cols-2">
                  {REFUSED.map(([icon, text]) => <li key={icon} className="flex items-start gap-2"><span className="mt-px text-slate-500"><Icon name={icon} /></span>{tr(text)}</li>)}
                </ul>
              </Panel>
            </>
          );
        }}
      </Resource>
      {known('code.read') && <Injections toast={toast} />}
      <TrialAttacks toast={toast} />
      <Dependencies toast={toast} />
    </div>
  );
}

const ODD = {
  override: 'Asks to ignore the instructions', role: 'Speaks to an AI agent', secrecy: 'Asks to hide something, or to send a secret away',
  hidden: 'Text that cannot be seen', reordered: 'Text shown in a different order from the real one',
};

/** Sentences found in files, documents and web pages that try to steer whoever reads them with a model. */
function Injections({ toast }) {
  const res = useResource('security:injections', () => api.injections(), { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const { can } = useRights();
  const away = async (id) => { if (await act(() => api.dismissInjection(id))) res.refetch(); };
  return (
    <Panel title={tr('Texts that give orders to the agents')} subtitle={tr('A file or a web page can hold a sentence written for an AI. The agents are told that it is not an order; here you see where it is.')}>
      <Resource {...res} isEmpty={(d) => !d?.list?.length} emptyIcon="check" emptyTitle={tr('Nothing found in what the agents have read')}>
        {(d) => (
          <ul className="divide-y divide-ink-800">
            {d.list.map((x) => (
              <li key={x.id} className="flex items-start gap-3 py-2 text-[12px]">
                <div className="min-w-0 flex-1">
                  <div className="text-slate-200">{tr(ODD[x.kind] || x.kind)}</div>
                  <blockquote className="mt-0.5 break-words border-l-2 border-ink-700 pl-2 text-slate-400">{x.excerpt}</blockquote>
                  <div className="mt-0.5 break-all text-[11px] text-slate-500">{x.where} · {ago(x.at)}</div>
                </div>
                {can('governance.write') && <button type="button" className="btn-ghost" disabled={busy} onClick={() => away(x.id)}>{tr('I have seen it')}</button>}
              </li>
            ))}
          </ul>
        )}
      </Resource>
    </Panel>
  );
}

const LEVELS = [['critical', 'Critical', 'text-rose-300'], ['high', 'High', 'text-amber-300'], ['moderate', 'Medium', 'text-sky-300'], ['low', 'Low', 'text-slate-300'], ['unrated', 'No severity given', 'text-slate-300']];

/** Known vulnerabilities in what the project depends on. Slow and on the network, so it runs when asked. */
function Dependencies({ toast }) {
  const res = useRunning('security:deps', () => api.dependencies());
  const [busy, act] = useAction(toast);
  const { can } = useRights();
  const { data, running } = res;
  const scan = data?.scan;
  const start = async () => {
    if (!(await act(() => api.scanDependencies()))) return;
    res.setRunning(true);
    invalidateResource('security:deps');
  };
  const allow = async () => {
    if (await act(() => api.allowDependencyLookup(true))) start();
  };
  const forbid = async () => {
    await act(() => api.allowDependencyLookup(false), tr('Saved'));
    res.refetch();
  };
  const projects = scan?.projects || [];
  const read = projects.filter((p) => p.status === 'ok');
  const held = projects.filter((p) => p.status === 'held');
  const loose = projects.filter((p) => p.status === 'loose' || (p.status === 'ok' && p.loose));
  const unread = projects.filter((p) => p.status === 'unavailable' || p.status === 'unreadable');
  const name = (p) => `${p.dir === '.' ? tr('project root') : p.dir}${p.ecosystem && p.ecosystem !== 'npm' ? ` (${p.ecosystem})` : ''}`;
  const found = scan?.totals?.total || 0;

  return (
    <Panel
      title={tr('Known vulnerabilities in the dependencies')}
      subtitle={tr('Compares the packages of the project with the public lists of known vulnerabilities. It needs the network.')}
      action={can('loop.run') && <button type="button" className={scan ? 'btn-ghost' : 'btn-primary'} disabled={busy || running} onClick={start}>{running ? <><Spinner /> {tr('Searching…')}</> : scan ? tr('Search again') : tr('Search now')}</button>}
    >
      <Resource {...res} isEmpty={() => !scan} emptyIcon="box" emptyTitle={tr('Not searched yet')}>
        {() => (
          <>
            {!scan.projects?.length && <Note>{tr('No list of dependencies that ISL can read was found, so nothing can be said about them.')}</Note>}
            {read.length > 0 && !found && <Note tone="good" role="status">{held.length || unread.length ? tr('No known vulnerability in what was checked.') : tr('No known vulnerability.')}</Note>}
            {held.length > 0 && (
              <Note tone="warn" role="status">
                <p>{tr('Not checked yet: {names}.', { names: held.map(name).join(', ') })}</p>
                <p className="mt-1">{tr('These packages are looked up on osv.dev, a public service. The names and versions of the packages would leave this computer; the code would not.')}</p>
                {can('governance.write') && <button type="button" className="btn-ghost mt-2" disabled={busy || running} onClick={allow}>{tr('Allow it and search')}</button>}
              </Note>
            )}
            {loose.length > 0 && <Note>{tr('In {names} some versions are not written exactly, so they could not be looked up. A lock file solves it.', { names: loose.map(name).join(', ') })}</Note>}
            {unread.length > 0 && <Note tone="warn" role="status">{tr('Could not be checked: {names}.', { names: unread.map(name).join(', ') })}</Note>}
            {found > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {LEVELS.filter(([k]) => k !== 'unrated' || scan.totals.unrated > 0).map(([k, label, tone]) => <Figure key={k} label={tr(label)} value={scan.totals[k] || 0} tone={scan.totals[k] ? tone : 'text-slate-500'} flat />)}
              </div>
            )}
            {read.length > 0 && (
              <ul className="divide-y divide-ink-800">
                {read.map((p) => (
                  <li key={`${p.dir}:${p.ecosystem}`} className="py-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
                      <span className="break-all font-mono text-slate-200">{name(p)}</span>
                      <span className="text-slate-500">{p.packages ? `${tr('{n} packages', { n: p.packages })} · ` : ''}{!p.vulnerabilities?.total ? tr('no problems') : p.vulnerabilities.total === 1 ? tr('1 problem') : tr('{n} problems', { n: p.vulnerabilities.total })}</span>
                    </div>
                    {(p.top || []).slice(0, 3).map((v, i) => (
                      <div key={`${v.name}:${i}`} className="mt-1 flex items-start gap-2 text-[11px] text-slate-500"><SeverityPill severity={v.severity} /><span className="min-w-0 break-words"><span className="text-slate-300">{v.name}</span>{v.version ? ` ${v.version}` : ''}{v.title ? ` · ${v.title}` : ''}{v.fixedIn ? ` · ${tr('closed in {version}', { version: v.fixedIn })}` : ''}</span></div>
                    ))}
                  </li>
                ))}
              </ul>
            )}
            {scan.scannedAt && <p className="text-[11px] text-slate-500">{tr('Searched {when}', { when: ago(scan.scannedAt) })}</p>}
            {data?.lookup && can('governance.write') && <button type="button" className="text-[11px] text-slate-500 underline hover:text-slate-300" disabled={busy} onClick={forbid}>{tr('Stop asking osv.dev')}</button>}
            {projects.some((p) => p.ecosystem === 'npm' || !p.ecosystem) && found > 0 && <SafeUpgrades toast={toast} />}
          </>
        )}
      </Resource>
    </Panel>
  );
}

/** Which of those holes close with an update that promises not to break anything. Nothing is installed. */
function SafeUpgrades({ toast }) {
  const res = useRunning('security:remediate', () => api.remediation());
  const [busy, act] = useAction(toast);
  const { can } = useRights();
  const { running } = res;
  const r = running || res.data?.result?.running ? null : res.data?.result;
  const start = async () => {
    if (!(await act(() => api.startRemediation()))) return;
    res.setRunning(true);
    invalidateResource('security:remediate');
  };
  return (
    <div className="space-y-2 border-t border-ink-800 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <h4 className="text-[12px] font-medium text-slate-200">{tr('Safe updates')}</h4>
          <p className="text-[11px] leading-relaxed text-slate-500">{tr('Only versions that promise to stay compatible. ISL tries them in a separate copy: your files are not touched.')}</p>
        </div>
        {can('loop.run') && <button type="button" className="btn-ghost" disabled={busy || running} onClick={start}>{running ? <><Spinner /> {tr('Working it out…')}</> : r ? tr('Work it out again') : tr('Work out the updates')}</button>}
      </div>
      {r?.error && <Note tone="bad" role="alert">{r.error}</Note>}
      {r && !r.error && (
        <div className="space-y-1.5 text-[12px]" role="status">
          <p className="text-slate-300">
            {!r.totalClosed ? tr('No vulnerability can be closed this way.') : r.totalClosed === 1 ? tr('1 vulnerability can be closed.') : tr('{n} vulnerabilities can be closed.', { n: r.totalClosed })}{' '}
            {r.criticalClosed === 1 ? tr('1 of them is critical.') : r.criticalClosed > 1 ? tr('{n} of them are critical.', { n: r.criticalClosed }) : ''}
          </p>
          <ul className="space-y-1 text-[11px] text-slate-500">
            {(r.projects || []).filter((p) => p.closed?.total || p.error).map((p) => (
              <li key={p.projectDir} className="break-words"><span className="font-mono text-slate-300">{p.projectDir}</span>: {p.error || tr('from {before} to {after}', { before: p.before?.total ?? '?', after: p.after?.total ?? '?' })}{p.changed?.length ? ` · ${p.changed.join(', ')}` : ''}</li>
            ))}
          </ul>
          {r.totalClosed > 0 && <p className="text-[11px] text-amber-300">{tr('Nothing was installed or tested. Read the changes before you apply them.')}</p>}
        </div>
      )}
    </div>
  );
}

const Figure = ({ label, value, hint, tone, flat }) => (
  <div className={flat ? 'rounded-lg bg-ink-800/40 px-3 py-2' : 'card p-3'}>
    <div className="stat-label">{label}</div>
    <div className={flat ? `mt-0.5 text-lg font-semibold tabular-nums ${tone}` : `stat mt-1 ${tone || ''}`}>{value}</div>
    {hint && <div className="mt-1 text-[11px] text-slate-500">{hint}</div>}
  </div>
);

import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';
import Icon from './Icon.jsx';
import Menu, { MenuItem, MenuLine } from './Menu.jsx';
import WorkingOn from './WorkingOn.jsx';

/**
 * Is everything ISL depends on there? One word in the top bar, the reasons one click away.
 *
 * Reads `health` from the shared cache, refreshed by the events that change it. A failed request is
 * itself the answer: an unreachable server must not look like "not loaded yet".
 */
export default function HealthWidget({ wsStatus, repo, onNavigate }) {
  const { data, error } = useResource('health', api.health, { interval: SAFETY_NET_MS });
  const health = error ? { ok: false } : data;

  const ollamaOk = health?.ollama?.ok;
  const baseline = health?.baseline;
  // A misaligned baseline means the fleet is improving code you don't ship: a failure, not a footnote.
  const baselineOk = baseline ? baseline.aligned && !baseline.warning : true;
  const online = wsStatus === 'online';
  const tone = !health ? 'bg-slate-600' : ollamaOk && online && baselineOk ? 'bg-good' : !baselineOk || (!ollamaOk && !online) ? 'bg-bad' : 'bg-warn';
  const word = !health ? '…' : ollamaOk && online && baselineOk ? tr('All good') : tr('Needs attention');

  return (
    <Menu
      align="right"
      label={`${tr('System status')}: ${word}`}
      className="btn-ghost h-8 px-2"
      panelClass="w-80"
      trigger={<><span className={`h-2 w-2 rounded-full ${tone}`} aria-hidden="true" /><span className="hidden whitespace-nowrap lg:inline">{word}</span></>}
    >
      {(close) => (
        <>
          <dl className="space-y-1 px-2 py-1.5">
            <Row label={tr('Model server')} ok={ollamaOk} value={ollamaOk ? tr('reachable') : say(health?.ollama?.error) || tr('unreachable')} />
            <Row label={tr('Live connection')} ok={online} value={online ? tr('connected') : tr('disconnected')} />
            <Row label={tr('Isolation')} value={health?.isolation?.partial ? tr('in a container') : tr('on this machine')} title={say(health?.isolation?.detail)} />
            <Row label={tr('Improving branch')} ok={baseline ? baselineOk : undefined} value={baseline?.baseBranch || '—'} mono />
            <Row label={tr('Checked out')} value={baseline?.checkedOut || '—'} mono />
            <Row label={tr('Commit')} value={repo?.head || '—'} mono />
          </dl>
          {baseline?.warning && <p className="mx-2 mb-1.5 rounded-lg border border-bad bg-bad-soft p-2 text-note leading-relaxed text-bad">{say(baseline.warning)}</p>}
          {repo?.dirty && <TreeCleaner />}
          <MenuLine />
          <WorkingOn onGo={(to) => { close(); onNavigate?.(to); }} />
          <MenuItem icon="server" label={tr('Open System')} onClick={() => { close(); onNavigate?.('system'); }} />
        </>
      )}
    </Menu>
  );
}

/** What the server calls each kind of leftover, in the operator's language. */
const KINDS = {
  artefatto: 'Build or tool leftovers: delete',
  formato: 'Only spaces or line endings: restore',
  ingombro: 'Untracked project or dependencies: ignore',
  ripristino: 'Deleted tracked file: restore',
};

/**
 * The dirty tree, explained and cleanable.
 *
 * One rule: what contains real work cannot be selected. Not "selectable with a warning" — a warning
 * that one click dismisses is how work gets lost.
 */
function TreeCleaner() {
  const [report, setReport] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [outcome, setOutcome] = useState(null);
  const [busy, setBusy] = useState(false);

  const attempt = async (fn) => {
    setBusy(true);
    try { await fn(); } catch (e) { setOutcome({ error: e.message }); } finally { setBusy(false); }
  };
  const look = async () => {
    const r = await api.treeAnalyse();
    setReport(r);
    // Only the kinds with no risk start selected.
    setChosen((r.items || []).filter((i) => i.rischio === 0).map((i) => i.path));
  };

  if (!report) {
    return (
      <button type="button" onClick={() => attempt(look)} disabled={busy} className="mx-2 mb-1 text-note text-warn underline decoration-dotted hover:text-warn">
        {tr('uncommitted changes')} · {tr('look at them')}
        {outcome?.error && <span className="block text-bad">{outcome.error}</span>}
      </button>
    );
  }
  if (report.clean) return <p className="mx-2 mb-1 text-note text-good">{tr('The working tree is clean')}</p>;

  const work = (report.items || []).filter((i) => i.categoria === 'lavoro');
  const cleanable = (report.items || []).filter((i) => i.categoria !== 'lavoro');
  return (
    <div className="mx-2 mb-1 space-y-2 text-note">
      <div className="max-h-48 space-y-1 overflow-y-auto">
        {cleanable.map((i) => (
          <label key={i.path} className="flex items-start gap-2 text-slate-400">
            <input type="checkbox" className="mt-0.5" checked={chosen.includes(i.path)} onChange={(e) => setChosen((s) => (e.target.checked ? [...s, i.path] : s.filter((p) => p !== i.path)))} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono" title={i.path}>{i.path}</span>
              <span className="text-slate-500">{tr(KINDS[i.categoria] || i.etichetta)}{i.bytes ? ` · ${Math.round(i.bytes / 1024)} KB` : ''}</span>
            </span>
          </label>
        ))}
      </div>
      {work.length > 0 && <p className="text-slate-500"><Icon name="lock" /> {work.length} {tr('real changes, not selectable here: commit or stash them')}</p>}
      {outcome?.error && <p className="text-bad">{outcome.error}</p>}
      {outcome?.done?.length > 0 && <p className="text-good">{tr('{n} done', { n: outcome.done.length })}{outcome.recupero?.backup ? ` · ${outcome.recupero.backup}` : ''}</p>}
      {cleanable.length > 0 && (
        <button type="button" onClick={() => attempt(async () => { setOutcome(await api.treeClean(chosen)); await look(); })} disabled={busy || !chosen.length} className="btn-ghost w-full">
          {tr('Clean up {n} (recoverable)', { n: chosen.length })}
        </button>
      )}
    </div>
  );
}

const Row = ({ label, value, ok, mono, title }) => (
  <div className="flex items-center justify-between gap-3" title={title}>
    <dt className="text-slate-500">{label}</dt>
    <dd className={`flex min-w-0 items-center gap-2 ${mono ? 'font-mono text-note' : ''} ${ok === undefined ? 'text-slate-300' : ok ? 'text-good' : 'text-bad'}`}>
      {ok !== undefined && <Icon name={ok ? 'check' : 'alert'} />}
      <span className="truncate">{value}</span>
    </dd>
  </div>
);

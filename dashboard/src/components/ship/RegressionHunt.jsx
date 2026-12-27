import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { CardHead, Spinner, ago } from '../ui.jsx';
import { useAction } from './useAction.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const plain = (title) => String(title || '').replace(/^\[ai-iter#\d+\]\s*/, '');
const TONES = { info: 'border-sky-500/30 bg-sky-500/5 text-sky-300', bad: 'border-rose-500/30 bg-rose-500/5 text-rose-300', warn: 'border-amber-500/30 bg-amber-500/5 text-amber-300', good: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300' };

/** Finds which commit of the fleet broke the tests, and undoes one commit without touching the others. */
export default function RegressionHunt() {
  const commits = useResource('regression:commits', api.regressionCommits, { interval: SAFETY_NET_MS });
  const [hunting, setHunting] = useState(false);
  // It runs the tests once per step and no event says it moved on: ask often, but only while it runs.
  const hunt = useResource('regression:bisect', api.bisectResult, { interval: hunting ? 5000 : 0 });
  useEffect(() => { setHunting(!!hunt.data?.running); }, [hunt.data]);
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();

  const find = async () => { await run('find', () => api.startBisect({})); hunt.refetch(); };
  const undo = async (c) => {
    if (!(await confirm({
      title: tr('Undo this commit?'),
      message: tr('"{title}" is undone by a new commit on the work branch. The history stays as it is.', { title: plain(c.title) }),
      confirmLabel: tr('Undo'),
    }))) return;
    const r = await run(c.sha, async () => {
      try { return await api.revertCommit(c.sha); } catch (e) {
        if (e.status === 409) throw new Error(tr('This commit cannot be undone by itself: later work changed the same lines, or it was already undone.'));
        throw e;
      }
    });
    if (r) toast(tr('Undone by commit {sha}', { sha: String(r.sha).slice(0, 8) }), { type: 'success' });
    commits.refetch();
  };

  return (
    <section className="card">
      {confirmUI}
      <CardHead title={tr('Find what broke the tests')}>
        <button type="button" disabled={hunting || !!busy} onClick={find} className="btn-ghost">{hunting ? <><Spinner /> {tr('Searching…')}</> : <><Icon name="search" /> {tr('Search')}</>}</button>
      </CardHead>
      <p className="px-3 pt-2 text-[11px] text-slate-500">{tr('Runs the tests of the project on the latest commits of the fleet, in a separate copy, until it finds the first one that fails.')}</p>
      {hunt.data?.result && <Outcome result={hunt.data.result} busy={busy} onUndo={undo} />}
      <div className="mt-2">
        <Resource {...commits} isEmpty={(d) => !d?.commits?.length} emptyTitle={tr('No commits by the fleet yet')} emptyHint={tr('They show up here as they land, and each one can be undone.')}>
          {(d) => (
            <ul className="max-h-72 divide-y divide-ink-800 overflow-y-auto">
              {d.commits.map((c) => (
                <li key={c.sha} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[12px] sm:flex-nowrap">
                  <code className="font-mono text-[11px] text-slate-500">{c.shortSha}</code>
                  <span className="min-w-0 flex-1 truncate text-slate-300" title={plain(c.title)}>{plain(c.title)}</span>
                  <span className="text-[11px] text-slate-500">{ago(c.ts, '')}</span>
                  <button type="button" disabled={!!busy} onClick={() => undo(c)} aria-label={tr('Undo {sha}', { sha: c.shortSha })} className="btn-ghost shrink-0">{busy === c.sha ? <Spinner /> : <Icon name="undo" />} {tr('Undo')}</button>
                </li>
              ))}
            </ul>
          )}
        </Resource>
      </div>
    </section>
  );
}

function Outcome({ result: r, busy, onUndo }) {
  const box = (tone, children) => <div role="status" className={`mx-3 mt-2 rounded-lg border px-3 py-2 text-[12px] ${TONES[tone]}`}>{children}</div>;
  if (r.running) return box('info', r.current ? tr('Step {n}: testing {sha}…', { n: r.steps, sha: r.current.sha }) : tr('Starting…'));
  if (r.error) return box('bad', tr('The search stopped: {reason}', { reason: r.error }));
  if (r.culprit) {
    return box('bad', (
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 basis-56">{tr('The tests fail since {sha}: {title}', { sha: r.culprit.shortSha, title: plain(r.culprit.title) })}</span>
        <button type="button" disabled={!!busy} onClick={() => onUndo(r.culprit)} className="btn-primary"><Icon name="undo" /> {tr('Undo it')}</button>
      </div>
    ));
  }
  if (r.reason) return box('warn', tr('Nothing found: {reason}', { reason: say(r.reason) }));
  return box('good', r.checked?.length === 1 ? tr('The tests pass on the commit that was checked.') : tr('The tests pass on all the {n} commits that were checked.', { n: r.checked?.length || 0 }));
}

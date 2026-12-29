import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Note } from '../rules/parts.jsx';
import { useToast } from '../Toast.jsx';
import { useAction } from './useAction.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { Pill } from '../ui.jsx';

/**
 * Commits that may be promoted without a person pressing the button: approved by someone, or low risk and
 * made by an agent with a proven record. It stops at the first one that does not qualify, and it is off
 * until somebody turns it on.
 */
export default function AutoPromote({ base, onPromoted }) {
  const res = useResource('auto-promote', api.autoPromote, { interval: SAFETY_NET_MS });
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const s = res.data;

  const toggle = async () => {
    if (!s.enabled && !(await confirm({
      title: tr('Turn on automatic promotion?'),
      message: tr('Commits that qualify will move to {base} on their own, without asking you. It stops at the first one that does not qualify.', { base }),
      confirmLabel: tr('Turn on'),
      tone: 'primary',
    }))) return;
    await run('toggle', () => api.setAutoPromote(!s.enabled));
    res.refetch();
  };

  const now = async () => {
    if (!(await confirm({
      title: s.promotable === 1 ? tr('Promote 1 commit?') : tr('Promote {n} commits?', { n: s.promotable }),
      message: tr('{base} moves forward to {sha}.', { base, sha: s.upToShort }),
      confirmLabel: tr('Promote'),
      tone: 'primary',
    }))) return;
    const r = await run('now', api.runAutoPromote);
    if (r) toast(r.promoted ? (r.count === 1 ? tr('1 commit promoted') : tr('{n} commits promoted', { n: r.count })) : tr('Nothing was promoted: {reason}', { reason: say(r.reason) }), { type: r.promoted ? 'success' : 'warn' });
    res.refetch();
    if (r?.promoted) onPromoted?.();
  };

  return (
    <section className="card p-4 sm:p-5">
      {confirmUI}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lead font-semibold text-white">{tr('Automatic promotion')}</h2>
        {s && <Pill tone={s.enabled ? 'good' : 'quiet'}>{s.enabled ? tr('turned on') : tr('turned off')}</Pill>}
        <div className="flex-1" />
        {s && !s.companyWantsAPerson && <button type="button" onClick={toggle} disabled={!!busy} className="btn-ghost">{s.enabled ? tr('Turn off') : tr('Turn on')}</button>}
        {s?.upTo && <button type="button" onClick={now} disabled={!!busy} className="btn-ghost"><Icon name="up" /> {s.promotable === 1 ? tr('Promote 1 now') : tr('Promote {n} now', { n: s.promotable })}</button>}
      </div>
      <p className="mt-1 text-body text-slate-500">{tr('Only for commits somebody approved, or low-risk ones made by an agent with a proven record.')}</p>
      {s?.companyWantsAPerson && <div className="mt-3"><Note role="note">{tr('The company wants a person to make every release, so nothing is promoted by itself.')}</Note></div>}
      <div className="mt-3">
        <Resource {...res} isEmpty={(d) => !d?.ahead} emptyTitle={tr('No commit is waiting')} emptyHint={tr('What was kept so far has been released.')} rows={2}>
          {(d) => (
            <>
              <p className="text-body text-slate-400">
                {tr('{n} of {m} qualify', { n: d.promotable, m: d.ahead })}{d.upToShort ? <>, {tr('up to')} <code className="font-mono">{d.upToShort}</code></> : null}
              </p>
              {d.blockedBy && (
                <p className="mt-1 text-note text-warn">
                  {d.blockedBy.sha ? tr('Stops at {sha}: {reason}', { sha: d.blockedBy.sha, reason: say(d.blockedBy.reason) }) : tr('Stopped: {reason}', { reason: say(d.blockedBy.reason) })}
                </p>
              )}
              <ul className="mt-3 max-h-52 divide-y divide-ink-800 overflow-y-auto">
                {(d.commits || []).map((c) => (
                  <li key={c.sha} className="flex items-start gap-2 py-1.5 text-note">
                    <span className={c.ok ? 'text-good' : 'text-slate-600'}><Icon name={c.ok ? 'check' : 'x'} label={c.ok ? tr('qualifies') : tr('does not qualify')} /></span>
                    <code className="font-mono text-slate-500">{c.shortSha}</code>
                    <span className="min-w-0 flex-1"><span className="block truncate text-slate-300">{c.title.replace(/^\[ai-iter#\d+\]\s*/, '')}</span><span className="block text-slate-500">{say(c.reason)}</span></span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Resource>
      </div>
    </section>
  );
}

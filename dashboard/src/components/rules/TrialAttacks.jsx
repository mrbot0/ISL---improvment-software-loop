import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { SeverityPill, Spinner, ago } from '../ui.jsx';
import { useAction, useRights } from './hooks.js';
import { Check, Note, Panel } from './parts.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

/** What gives way when somebody tries, on a copy of the application that is running. */
export default function TrialAttacks({ toast }) {
  const res = useResource('attacks', api.attacks, { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const { can } = useRights();
  const d = res.data, last = d?.last;
  const kinds = last ? [...new Set(last.findings.map((f) => f.kind))].map((kind) => ({ ...last.findings.find((f) => f.kind === kind), places: last.findings.filter((f) => f.kind === kind) })) : [];

  const run = async () => { if (await act(api.runAttacks)) res.refetch(); };
  const set = async (mode) => { if (await act(() => api.setAttacksMode(mode), tr('Saved'))) res.refetch(); };
  const writes = async (on) => {
    if (on && !(await confirm({
      title: tr('Try what writes too?'),
      message: tr('ISL will also send requests that add and change data. If the application is given a database that is not of the copy, those changes stay there. It never sends requests that delete.'),
      confirmLabel: tr('Try them too'), tone: 'primary',
    }))) return;
    await set({ writes: on });
  };
  const work = async (list) => {
    const got = await act(() => api.attacksToWork(list));
    if (got) toast?.(got.added === 1 ? tr('1 entry added to the backlog') : tr('{n} entries added to the backlog', { n: got.added }), { type: 'success' });
  };

  return (
    <Panel
      title={tr('Trial attacks')}
      subtitle={tr('ISL starts a copy of the application and tries on it what an attacker would try first. It lists only what it has seen happen.')}
      action={can('loop.run') && d && (
        <button type="button" className={last ? 'btn-ghost' : 'btn-primary'} disabled={busy || d.going} onClick={run}>
          {d.going ? <><Spinner /> {tr('Trying…')}</> : last ? tr('Try again') : tr('Try now')}
        </button>
      )}
    >
      {confirmUI}
      <Resource {...res} rows={3}>
        {() => (
          <>
            {!last && !d.going && <p className="text-[12px] text-slate-500">{tr('Not tried yet.')}</p>}
            {last?.why && <Note tone="warn" role="status">{tr('Nothing could be tried: {reason}', { reason: say(last.why) })}</Note>}
            {last && !last.why && (
              <Note tone={!last.live ? 'warn' : last.findings.length ? 'warn' : 'good'} role="status">
                <p>
                  {!last.live ? tr('It started, but no address answered, so nothing can be said about it.')
                    : !last.findings.length ? tr('{tried} attacks on {live} addresses, and nothing gave way.', { tried: last.tried, live: last.live })
                      : tr('{tried} attacks on {live} addresses. What gave way is below.', { tried: last.tried, live: last.live })}
                  <span className="ml-2 text-[11px] text-slate-500">{ago(last.at)} · {last.isolated ? tr('in a container') : tr('on this computer')}</span>
                </p>
                {last.left > 0 && <p>{tr('Time ran out before {n} addresses.', { n: last.left })}</p>}
                {!last.current && <p>{tr('The agents have changed the project since then.')}</p>}
              </Note>
            )}
            {kinds.length > 0 && (
              <>
                <ul className="divide-y divide-ink-800">
                  {kinds.map((k) => (
                    <li key={k.kind} className="flex items-start gap-3 py-2.5 text-[12px]">
                      <SeverityPill severity={k.severity} />
                      <div className="min-w-0 flex-1">
                        <p className="text-slate-200">{say(k.what)}</p>
                        <p className="text-slate-400">{say(k.how)}</p>
                        <ul className="mt-1 space-y-0.5 text-[11px] text-slate-500">
                          {k.places.slice(0, 5).map((f) => <li key={f.where} className="break-all"><code className="font-mono text-slate-300">{f.where}</code> · <span className="font-mono">{f.seen}</span></li>)}
                          {k.places.length > 5 && <li>{tr('and {n} more', { n: k.places.length - 5 })}</li>}
                        </ul>
                      </div>
                      {can('backlog.write') && <button type="button" className="btn-ghost" disabled={busy} onClick={() => work([k.kind])} aria-label={tr('Add to the backlog: {what}', { what: say(k.what) })}><Icon name="plus" /> {tr('Have it fixed')}</button>}
                    </li>
                  ))}
                </ul>
                {can('backlog.write') && kinds.length > 1 && <button type="button" className="btn-ghost" disabled={busy} onClick={() => work(null)}>{tr('Have them all fixed')}</button>}
              </>
            )}
            <div className="space-y-2 border-t border-ink-800 pt-3">
              <Check
                label={tr('Try them in every run that touches the server')} checked={d.mode.runs} disabled={busy || !can('governance.write')} onChange={(on) => set({ runs: on })}
                hint={tr('A run is stopped only by something serious that was not there before it. It adds a minute or two to each run.')}
              />
              <Check
                label={tr('Try the requests that write too')} checked={d.mode.writes} disabled={busy || !can('governance.write')} onChange={writes}
                hint={tr('Without this, only the addresses that read are tried. The ones that delete are never tried.')}
              />
            </div>
          </>
        )}
      </Resource>
    </Panel>
  );
}

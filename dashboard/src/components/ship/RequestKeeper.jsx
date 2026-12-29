import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Choices, Note } from '../rules/parts.jsx';
import { useToast } from '../Toast.jsx';
import { Spinner, ago } from '../ui.jsx';
import { useAction } from './useAction.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const STATE = { open: ['waiting to be merged', 'bg-emerald-500/15 text-emerald-300'], merged: ['merged', 'bg-indigo-500/15 text-indigo-300'], closed: ['closed without merging', 'bg-ink-800 text-slate-400'] };
const CHECK = { green: ['check', 'text-emerald-400', 'passed'], red: ['x', 'text-rose-400', 'failed'], running: ['clock', 'text-amber-300', 'still running'] };

const Out = ({ href, children }) => (/^https?:/.test(href || '') ? <a className="underline decoration-ink-600 hover:text-white" href={href} target="_blank" rel="noopener noreferrer">{children}</a> : children);

function Checks({ checks }) {
  if (!checks.length) return <p className="text-[12px] text-slate-500">{tr('Nothing checks it there.')}</p>;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]" aria-label={tr('Checks')}>
      {checks.map((c, i) => (
        <li key={i} className="flex items-center gap-1.5 text-slate-300"><span className={CHECK[c.is][1]}><Icon name={CHECK[c.is][0]} label={tr(CHECK[c.is][2])} /></span><Out href={c.url}>{c.name}</Out></li>
      ))}
    </ul>
  );
}

/** Another open request that has something in common with this one. */
function Other({ other: o }) {
  return (
    <li className="py-2 text-[12px]">
      <p className="text-slate-300"><Out href={o.url}>{o.number} {o.title}</Out>{o.by && <span className="text-slate-500"> · {o.by}</span>}{o.draft && <span className="text-slate-500"> · {tr('draft')}</span>}</p>
      {o.inside ? <p className="text-amber-300">{tr('Its commits are in this one too: merge it first.')}</p>
        : o.clash.length > 0 ? <p className="text-amber-300">{tr('Changes the same lines: {files}. Whoever is merged second has to settle them.', { files: o.clash.join(', ') })}</p>
          : <p className="text-slate-500">{o.shared === 1 ? tr('Touches one file in common, in other lines: {files}', { files: o.files.join(', ') }) : tr('Touches {n} files in common, in other lines: {files}', { n: o.shared, files: o.files.join(', ') })}</p>}
      {o.libraries.map((l) => <p key={l.name} className="text-amber-300">{tr('{name}: {theirs} there, {ours} here', l)}</p>)}
    </li>
  );
}

/**
 * The pull request that holds the work of the agents: how it is there, what is in its way, and what ISL may do with it by
 * itself. Without a service connected that opens them there is nothing to show.
 */
export default function RequestKeeper({ base, onChanged }) {
  const res = useResource('request', api.request, { interval: SAFETY_NET_MS });
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const d = res.data;
  if (!res.error && (!d || (!d.connected && !d.error))) return null;
  if (d && !d.connected) return <section className="card p-4 sm:p-5"><h2 className="text-sm font-semibold text-white">{tr('Pull request')}</h2><p role="alert" className="mt-2 text-[12px] text-rose-300">{say(d.error)}</p></section>;

  const r = d?.request;
  const open = r?.is === 'open';
  const arrives = r?.is === 'merged' && !r.arrived;
  const reasons = d ? [...d.against, ...(d.hold ? [d.hold] : [])] : [];

  const act = async (name, fn, done) => {
    const got = await run(name, fn);
    if (got?.going) toast(tr('It is taking a while. This page says how it ends.'), { type: 'info' });
    else if (got?.ok === false) toast(say(got.why), { type: 'warn' });
    else if (got && done) toast(done(got), { type: 'success' });
    res.refetch();
    if (got) onChanged?.();
  };
  const look = () => act('look', api.lookAtRequest);
  const bring = () => act('bring', api.bringIn, (got) => {
    const said = got.number ? tr('Number {n} is here too now', { n: got.number }) : got.brought ? (got.brought === 1 ? tr('1 commit brought in') : tr('{n} commits brought in', { n: got.brought })) : got.nothing ? tr('There was nothing new to bring in') : tr('{base} is up to date here too', { base });
    return got.note ? `${said}. ${tr('Here {base} did not move: {reason}', { base, reason: say(got.note) })}` : said;
  });
  const make = () => act('open', api.openRequest, (got) => tr('Pull request {n} is open', { n: got.number }));
  const merge = async () => {
    if (!(await confirm({
      title: tr('Merge pull request {n}?', { n: r.number }),
      message: r.checks.length ? tr('{n} commits go to {base}, on {service} and here.', { n: d.ahead, base, service: d.connected.name }) : tr('{n} commits go to {base}, on {service} and here. Nothing has checked them there.', { n: d.ahead, base, service: d.connected.name }),
      confirmLabel: tr('Merge'), tone: 'primary',
    }))) return;
    await act('merge', api.mergeRequest, (got) => tr('Pull request {n} is merged', { n: got.merged }));
  };
  const keep = async (mode) => {
    if (mode === 'merge' && !(await confirm({
      title: tr('Let ISL merge by itself?'),
      message: tr('It merges only what somebody approved or carries little risk, with every check passed and nothing in the way. What an agent chose between two sides always waits for a person.'),
      confirmLabel: tr('Turn on'), tone: 'primary',
    }))) return;
    await act('keep', () => api.keepRequest(mode));
  };
  const button = (name, label, onClick, icon, primary, disabled) => (
    <button type="button" className={primary ? 'btn-primary' : 'btn-ghost'} disabled={!!busy || disabled} onClick={onClick}>{busy === name ? <Spinner /> : <Icon name={icon} />} {label}</button>
  );

  return (
    <section className="card p-4 sm:p-5" aria-label={tr('Pull request')}>
      {confirmUI}
      <Resource {...res} rows={3}>
        {() => (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-white">{tr('Pull request')}</h2>
              {r && <span className={`pill ${STATE[r.is][1]}`}>{r.draft ? tr('draft') : tr(STATE[r.is][0])}</span>}
              <div className="flex-1" />
              {button('look', tr('Look again'), look, 'refresh')}
              {!open && !arrives && d.ahead > 0 && button('open', tr('Open one'), make, 'plus', true)}
              {(d.behind > 0 || d.late || arrives) && button('bring', arrives ? tr('Bring it here') : tr('Bring in what is new'), bring, 'download', true)}
              {open && !d.behind && button('merge', tr('Merge'), merge, 'check', true, reasons.length > 0)}
            </div>

            <p className="mt-1 break-words text-[12px] text-slate-400">
              {r ? <><Out href={r.url}>{r.number} {r.title}</Out> · {d.connected.name}, {d.connected.place}</> : <>{d.connected.name}, {d.connected.place} · {d.lookedAt ? tr('no pull request is open') : tr('not looked at yet')}</>}
              {d.lookedAt && <span className="text-slate-500"> · {tr('seen {when}', { when: ago(d.lookedAt) })}</span>}
            </p>
            {d.error && <p role="alert" className="mt-2 text-[12px] text-rose-300">{tr('The last look did not work: {reason}', { reason: say(d.error) })}</p>}

            <div className="mt-3 space-y-3">
              {arrives && <Note tone="warn">{tr('It was merged there. Bring it here, and the agents go on from it.')}</Note>}
              {d.tried && (
                <Note tone="warn" role="status">
                  <p>{tr('The last attempt stopped: {reason}', { reason: say(d.tried.why) })}</p>
                  {d.tried.left.map((l) => <p key={l.file}><code className="font-mono">{l.file}</code>: {say(l.why)}</p>)}
                </Note>
              )}
              {d.behind > 0 && (
                <p className="text-[12px] text-slate-300">
                  {d.behind === 1 ? tr('{base} has 1 new commit there.', { base }) : tr('{base} has {n} new commits there.', { base, n: d.behind })}{' '}
                  {d.clash === null ? null : d.clash.length ? tr('The same lines changed in {files}.', { files: d.clash.join(', ') }) : tr('They do not touch the lines of the agents.')}
                </p>
              )}
              {!d.behind && d.late && !arrives && <p className="text-[12px] text-slate-300">{tr('Here {base} is older than the one there.', { base })}</p>}
              {open && <Checks checks={r.checks} />}
              {open && reasons.length > 0 && (
                <div>
                  <h3 className="text-[12px] font-medium text-slate-300">{tr('What is in the way')}</h3>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12px] text-slate-400">{reasons.map((x) => <li key={x}>{say(x)}</li>)}</ul>
                </div>
              )}
              {open && !reasons.length && !d.stale && <p className="text-[12px] text-emerald-300">{tr('Nothing found in the way: conflicts, checks, other requests and your rules were looked at.')}</p>}
              {d.others.length > 0 && (
                <div>
                  <h3 className="text-[12px] font-medium text-slate-300">{tr('Other open requests that touch the same files')}</h3>
                  <ul className="divide-y divide-ink-800">{d.others.map((o) => <Other key={o.number} other={o} />)}</ul>
                </div>
              )}
              {d.last?.solved.length > 0 && (
                <details className="text-[12px] text-slate-400">
                  <summary className="cursor-pointer">{tr('What was settled the last time, {when}', { when: ago(d.last.at) })}</summary>
                  <ul className="mt-1 space-y-0.5 pl-4">{d.last.solved.map((x) => <li key={x.file}><code className="font-mono text-slate-300">{x.file}</code>: {say(x.how)}{x.by === 'model' && <span className="text-indigo-300"> · {tr('chosen by the agent')}</span>}</li>)}</ul>
                </details>
              )}
              {d.connected.chosen && (
                <details className="text-[12px] text-slate-400" open={d.keep !== 'look' || undefined}>
                  <summary className="cursor-pointer">{tr('What ISL does by itself')}</summary>
                  <div className="mt-2">
                    <Choices
                      legend={tr('What ISL does by itself')} value={d.keep} disabled={!!busy} onChange={keep}
                      options={[
                        { value: 'look', label: tr('Only looks'), hint: tr('Every ten minutes. It changes nothing.') },
                        { value: 'bring', label: tr('Keeps it ready'), hint: tr('Between one run and the next it brings in what is new on {base}, settles the conflicts and takes here what was merged there. The tests run before anything moves.', { base }) },
                        { value: 'merge', label: tr('Keeps it ready and merges it'), hint: tr('When every check passed, nothing is in the way and each commit was approved or carries little risk.') },
                      ]}
                    />
                    {d.keep === 'merge' && d.companyWantsAPerson && <div className="mt-2"><Note>{tr('The company wants a person to make every release, so it does not merge.')}</Note></div>}
                    {!d.agent && <div className="mt-2"><Note>{tr('The agent “Pull request keeper” is switched off: only the conflicts that have a rule are settled.')}</Note></div>}
                    {!d.connected.push && <div className="mt-2"><Note>{tr('This connection does not send the branch, so what is brought in stays here until somebody sends it.')}</Note></div>}
                  </div>
                </details>
              )}
            </div>
          </>
        )}
      </Resource>
    </section>
  );
}

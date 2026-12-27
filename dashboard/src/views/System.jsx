import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { PageHeader } from '../components/ui.jsx';
import { getLocale, t as tr } from '../i18n.js';
import { say } from '../serverText.js';
import { hasRight } from '../rights.js';

/** Seconds as the two largest units: "3d 4h" says more than 273600. */
export function duration(sec) {
  if (sec == null) return '—';
  const units = [['d', 86400], ['h', 3600], ['min', 60]];
  const parts = [];
  let left = sec;
  for (const [name, size] of units) {
    const n = Math.floor(left / size);
    left -= n * size;
    if (n) parts.push(`${n}${name === 'min' ? ' min' : name}`);
  }
  return parts.slice(0, 2).join(' ') || `${Math.round(sec)}s`;
}

/**
 * What ISL runs on, and whether it is all there.
 *
 * The answer was split between a small panel in the top bar, the Admin page and the log, and none of
 * them said where the tests of the project actually run — which decides how much can go wrong.
 */
export default function System({ user, wsStatus, toast, onNavigate }) {
  const res = useResource('health', api.health, { interval: SAFETY_NET_MS });
  const seesServer = hasRight(user, 'audit.view');
  const { data: server } = useResource('system', api.adminSystem, { interval: SAFETY_NET_MS, enabled: seesServer });
  const { data: tools } = useResource('toolchain', api.toolchain);
  const online = wsStatus === 'online';

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Status')} subtitle={tr('What ISL runs on, and whether it is all there.')} />
      <Resource {...res} rows={5}>
        {(h) => {
          const base = h.baseline;
          const baseOk = !!base?.aligned && !base?.warning;
          return (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <Block title={tr('Server')} icon="server" ok={online} state={online ? tr('connected') : tr('disconnected')}>
                  <Fact label={tr('Version')} value={server?.version} />
                  <Fact label={tr('Up for')} value={server && duration(server.uptimeSec)} />
                  <Fact label={tr('Memory in use')} value={server && `${server.memoryMB} MB`} />
                  <Fact label="Node" value={server?.node} />
                  <Fact label={tr('Open sessions')} value={server?.activeSessions} />
                  {!seesServer && <p className="text-[11px] text-slate-500">{tr('The details of the server are for who looks after ISL.')}</p>}
                </Block>

                <Block title={tr('Model server')} icon="model" ok={h.ollama?.ok} state={h.ollama?.ok ? tr('reachable') : tr('unreachable')} action={<button type="button" className="btn-ghost" onClick={() => onNavigate('model-shelf')}>{tr('Models')}</button>}>
                  <Fact label={tr('Model')} value={h.ollama?.model} />
                  {h.ollama?.error && <p className="text-[12px] text-rose-300">{h.ollama.error}</p>}
                  {!h.ollama?.ok && <p className="text-[12px] text-slate-400">{tr('Without it no agent can work. Start Ollama, or choose another provider in Settings.')}</p>}
                </Block>

                <Block title={tr('Code baseline')} icon="branch" ok={baseOk} state={baseOk ? tr('aligned') : tr('Needs attention')}>
                  <Fact label={tr('Improving branch')} value={base?.baseBranch} />
                  <Fact label={tr('Checked out')} value={base?.checkedOut} />
                  <Fact label={tr('Commit')} value={h.repo?.head} />
                  {base?.warning && <p className="text-[12px] text-rose-300">{say(base.warning)}</p>}
                </Block>

                <Block title={tr('Tools found')} icon="wrench" ok={tools ? tools.detected.length > 0 : undefined} state={tools ? tools.detected.length === 1 ? tr('1 folder') : tr('{n} folders', { n: tools.detected.length }) : '…'}>
                  {tools?.detected.slice(0, 8).map((d) => (
                    <Fact key={d.dir} label={d.dir === '.' ? tr('project root') : d.dir} value={[d.test?.id, d.build?.id, d.lint?.id].filter(Boolean).join(' · ')} />
                  ))}
                  {tools && !tools.detected.length && <p className="text-[12px] text-slate-400">{tr('No test, build or lint command was recognised: changes can only be judged by reading them.')}</p>}
                </Block>
              </div>
              <Isolation status={h.isolation} toast={toast} />
              {seesServer && <SlowRequests />}
            </>
          );
        }}
      </Resource>
    </div>
  );
}

/** Where the code under improvement is executed: the setting with the most to lose on this page. */
function Isolation({ status, toast }) {
  const [image, setImage] = useState(status?.image || '');
  const [busy, setBusy] = useState(false);
  const [confirm, confirmUI] = useConfirm();
  useEffect(() => { setImage(status?.image || ''); }, [status?.image]);
  if (!status) return null;

  const save = async (patch, message) => {
    setBusy(true);
    try {
      await api.setIsolation(patch);
      invalidateResource('health');
      toast?.(message, { type: 'success' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const toggle = async () => {
    const required = !status.required;
    const sure = await confirm(required
      ? { title: tr('Allow only isolated runs?'), message: tr('A suite that cannot run in a container will not run at all, and its changes will not land. Choose this when you do not trust the code being improved.'), confirmLabel: tr('Allow only isolated runs'), tone: 'primary' }
      : { title: tr('Allow runs on this machine?'), message: tr('Suites that cannot run in a container will run here, with your permissions: they can read and change your files.'), confirmLabel: tr('Allow runs on this machine') });
    if (sure) await save({ required }, tr('Saved'));
  };

  return (
    <Block
      title={tr('Isolation')}
      icon="lock"
      ok={status.isolated}
      state={status.isolated ? tr('always in a container') : status.partial ? tr('partly in a container') : tr('on this machine')}
    >
      {confirmUI}
      <p className="text-[12px] leading-relaxed text-slate-400">{say(status.detail)}</p>
      <Fact label={tr('Container engine')} value={status.engineAvailable ? status.runtime : tr('not running')} />
      <form className="flex flex-wrap items-end gap-2 pt-1" onSubmit={(e) => { e.preventDefault(); save({ image: image.trim() }, tr('Saved')); }}>
        <label className="min-w-0 flex-1 basis-64">
          <span className="stat-label">{tr('Image for the tests')}</span>
          <input className="input mt-1 w-full font-mono" value={image} onChange={(e) => setImage(e.target.value)} placeholder={tr('chosen by ISL from the project')} spellCheck={false} />
        </label>
        <button type="submit" className="btn-ghost" disabled={busy || image.trim() === (status.image || '')}>{tr('Save')}</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={toggle} aria-pressed={status.required}>
          <Icon name={status.required ? 'lock' : 'unlock'} /> {status.required ? tr('Only isolated runs: on') : tr('Only isolated runs: off')}
        </button>
      </form>
      <p className="text-[11px] text-slate-500">{tr('The image must already be on this machine, with the dependencies of the project inside. ISL never downloads one by itself.')}</p>
    </Block>
  );
}

/** Which questions to the server take more than a second, so that a slow page has a name. */
function SlowRequests() {
  const { data } = useResource('slow-requests', api.slowRequests, { interval: SAFETY_NET_MS });
  if (!data) return null;
  return (
    <Block title={tr('Speed of the server')} icon="clock" ok={!data.slow} state={data.slow === 0 ? tr('no slow answer') : data.slow === 1 ? tr('1 slow answer') : tr('{n} slow answers', { n: data.slow })}>
      <Fact label={tr('Answers given since it started')} value={data.answered.toLocaleString(getLocale())} />
      <Fact label={tr('Longest time without answering anybody')} value={seconds(data.longestStallMs)} />
      {data.routes.length > 0 && (
        <div className="overflow-x-auto pt-2">
          <table className="w-full text-left text-[12px]">
            <caption className="pb-1 text-left text-[11px] text-slate-500">{tr('The last 100 answers that took more than a second. What was asked is not kept, only where.')}</caption>
            <thead className="text-slate-500">
              <tr>{[tr('Address'), tr('Times'), tr('On average'), tr('Slowest')].map((h, i) => <th key={h} scope="col" className={`py-1 pr-4 font-normal ${i ? 'text-right' : ''}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.routes.map((r) => (
                <tr key={`${r.method} ${r.route}`} className="border-t border-ink-700/60 text-slate-300">
                  <td className="py-1 pr-4 font-mono text-[11px]">{r.method} {r.route}</td>
                  <td className="py-1 pr-4 text-right tabular-nums">{r.times}</td>
                  <td className="py-1 pr-4 text-right tabular-nums">{seconds(r.averageMs)}</td>
                  <td className="py-1 pr-4 text-right tabular-nums">{seconds(r.slowestMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Block>
  );
}
const seconds = (ms) => `${(ms / 1000).toLocaleString(getLocale(), { maximumFractionDigits: 1 })} s`;

const Block = ({ title, icon, ok, state, action, children }) => (
  <section className="card p-4">
    <div className="mb-3 flex items-center gap-2">
      <span className="text-slate-500"><Icon name={icon} /></span>
      <h3 className="text-[13px] font-medium text-slate-200">{title}</h3>
      <span className={`flex items-center gap-1 text-[12px] ${ok === undefined ? 'text-slate-400' : ok ? 'text-emerald-300' : 'text-amber-300'}`}>
        {ok !== undefined && <Icon name={ok ? 'check' : 'alert'} />}{state}
      </span>
      <div className="flex-1" />
      {action}
    </div>
    <div className="space-y-1.5">{children}</div>
  </section>
);

const Fact = ({ label, value }) => (value == null || value === '' ? null : (
  <div className="flex items-baseline justify-between gap-4 text-[12px]">
    <span className="min-w-0 truncate text-slate-500">{label}</span>
    <span className="min-w-0 truncate text-right tabular-nums text-slate-300" title={String(value)}>{value}</span>
  </div>
));

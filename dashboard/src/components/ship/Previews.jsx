import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Icon from '../Icon.jsx';
import { useRights } from '../rules/hooks.js';
import { Note } from '../rules/parts.jsx';
import { Spinner, ago } from '../ui.jsx';
import { useAction } from './useAction.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const PART = { interface: 'the interface', server: 'its server' };
const usePreviews = () => useResource('previews', api.previews, { interval: SAFETY_NET_MS });
const HERE = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;

const OpenIt = ({ url, className = 'btn-ghost', children }) => (
  <a className={className} href={url} target="_blank" rel="noopener noreferrer"><Icon name="external" /> {children}</a>
);

/** Next to a change: start it and open it. The same change has one preview, whoever asked for it. */
export function Preview({ commit }) {
  const { known } = useRights();
  return known('code.read') ? <Start commit={commit} /> : null;
}

function Start({ commit }) {
  const res = usePreviews();
  const [busy, run] = useAction();
  const { can } = useRights();
  if (!res.data) return null;
  const p = res.data.previews.find((x) => x.commit.startsWith(commit) && x.state !== 'failed');
  if (p?.state === 'open') return <OpenIt url={p.url}>{tr('Open the preview')}</OpenIt>;
  if (!can('loop.run')) return null;
  const start = async () => {
    await run('open', () => api.openPreview(commit));
    res.refetch();
  };
  return (
    <button type="button" className="btn-ghost" disabled={!!busy || !!p || !!res.data.whyNot} onClick={start} title={res.data.whyNot ? say(res.data.whyNot) : tr('Starts the application with this change, in a copy of its own, and gives you a link')}>
      {busy || p ? <><Spinner /> {tr('Getting it ready…')}</> : <><Icon name="play" /> {tr('See it running')}</>}
    </button>
  );
}

/** The changes that are running now. Nothing to show, nothing on the page. */
export function OpenPreviews() {
  const { can, known } = useRights();
  return known('code.read') ? <Running mayClose={can('loop.run')} /> : null;
}

function Running({ mayClose }) {
  const res = usePreviews();
  const [busy, run] = useAction();
  const d = res.data;
  if (!d?.previews.length) return null;
  const close = async (id) => {
    await run(id, () => api.closePreview(id));
    res.refetch();
  };
  return (
    <section className="card p-4 sm:p-5" aria-label={tr('Previews')}>
      <h2 className="text-sm font-semibold text-white">{tr('Previews')}</h2>
      <p className="mt-0.5 text-[12px] text-slate-500">{tr('Each one is the application with one change, running in a copy of its own. It closes by itself half an hour after the last visit.')}</p>
      {!d.outside && !HERE.test(window.location.hostname) && <div className="mt-3"><Note tone="warn">{tr('These links open only on the computer where ISL runs. The guide says how to give them an address for the others (ISL_PREVIEW_ADDRESS).')}</Note></div>}
      <ul className="mt-2 divide-y divide-ink-800">
        {d.previews.map((p) => (
          <li key={p.id} className="py-2.5 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-56">
                <p className="break-words text-slate-200">{p.title}</p>
                <p className="text-[11px] text-slate-500">
                  <code className="font-mono">{p.commit.slice(0, 8)}</code> · {p.by} · {ago(p.openedAt)}{p.parts.length > 0 && <> · {p.parts.map((x) => tr(PART[x])).join(', ')}</>}
                </p>
              </div>
              {p.state === 'starting' && <span role="status" className="flex items-center gap-1.5 text-slate-400"><Spinner /> {tr('Getting it ready…')}</span>}
              {p.state === 'open' && <OpenIt url={p.url} className="btn-primary">{tr('Open')}</OpenIt>}
              {mayClose && <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => close(p.id)}>{busy === p.id ? <Spinner /> : <Icon name="x" />} {p.state === 'failed' ? tr('Take it away') : tr('Close the preview')}</button>}
            </div>
            {p.why && <p role="alert" className="mt-1 break-words text-rose-300">{say(p.why)}</p>}
            {p.note && <p className="mt-1 break-words text-amber-300">{p.parts.includes('server') ? say(p.note) : tr('Only the interface is running: {reason}', { reason: say(p.note) })}</p>}
            {p.output && (
              <details className="mt-1 text-slate-400">
                <summary className="cursor-pointer">{tr('What it wrote')}</summary>
                <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-ink-950/60 p-2 font-mono text-[11px]">{p.output}</pre>
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

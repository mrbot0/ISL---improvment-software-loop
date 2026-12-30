import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { compact } from '../metrics/parts.jsx';
import { Ago, Empty, Spinner } from '../ui.jsx';
import { sameModel } from './modelWords.js';
import UseModel, { WORK } from './UseModel.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round((n || 0) / 1e6)} MB`);
const refreshModels = () => ['models-installed', 'models', 'model-pulls', 'model-assignments'].forEach(invalidateResource);

/**
 * The models on this machine, what each one is used for, and how to get another.
 *
 * A model is never handed to the agents untested: one that does not answer would make every one of them
 * fail at the next run.
 */
export default function ModelLibrary({ events, toast }) {
  const [downloading, setDownloading] = useState(false);
  const pulls = useResource('model-pulls', () => api.modelPulls(), { interval: downloading ? 5000 : SAFETY_NET_MS });
  const installed = useResource('models-installed', () => api.models(), { interval: SAFETY_NET_MS });
  const [asking, setAsking] = useState(null); // { model, download }
  const [busy, setBusy] = useState(null);

  useEffect(() => { setDownloading(!!pulls.data?.active?.length); }, [pulls.data]);
  const last = events?.[events.length - 1];
  const { refetch } = pulls;
  useEffect(() => { if (last?.type === 'model.pull') refetch(); }, [last, refetch]);

  const attempt = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
      refreshModels();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const refuse = (why) => { throw new Error(why); };

  const download = (model) => attempt('download', async () => {
    const r = await api.pullModel(model);
    if (!r.started && !r.already) refuse(r.error);
    toast?.(tr('{model} is downloading', { model }), { type: 'info' });
  });

  // The answer to a download comes when it is over, maybe in an hour: nothing is blocked meanwhile, above
  // all not the button that stops it.
  const use = ({ model, download: get }, chosen) => attempt(get ? null : model, async () => {
    const roles = chosen.filter((id) => id !== 'chat');
    const chat = chosen.includes('chat');
    const r = get ? await api.pullModel(model, { adopt: true, roles, chat }) : await api.adoptModel(model, { roles, chat });
    const answer = get ? r.adoption : r;
    if (!answer?.adopted) refuse(answer?.error || r.error || tr('The download did not finish'));
    toast?.(tr('{model} works and is now used for: {what}', { model, what: chosen.map((id) => (WORK[id] ? tr(WORK[id].label) : id)).join(', ') }), { type: 'success' });
  });

  const effective = installed.data?.effective;
  const work = [...(pulls.data?.roles || []), 'chat'];
  const now = Object.fromEntries(work.map((id) => [id, (id === 'chat' ? effective?.chat : effective?.roles?.[id])?.model]));
  const provider = installed.data?.detected?.providers?.ollama;

  return (
    <>
      {asking && <UseModel {...asking} work={work} now={now} onClose={() => setAsking(null)} onConfirm={(chosen) => { setAsking(null); use(asking, chosen); }} />}

      <section className="card">
        <div className="flex flex-wrap items-start gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 basis-72">
            <h3 className="text-lead font-medium text-slate-200">{tr('Models on this machine')}</h3>
            <p className="mt-0.5 text-body leading-relaxed text-slate-500">{tr('Largest first. Larger is not always better: the results of the agents say which one works here.')}</p>
          </div>
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => attempt('detect', () => api.detectModels())}>{busy === 'detect' ? <Spinner /> : <Icon name="refresh" />} {tr('Look again')}</button>
        </div>
        <Resource {...installed} rows={3}>
          {(d) => {
            const models = (d.detected?.models || []).filter((m) => m.chat !== false && !m.embedding).sort((a, b) => (b.paramsB ?? 0) - (a.paramsB ?? 0));
            if (!models.length) return <Empty icon="model" title={tr('No model to talk to')} hint={provider?.ok === false ? say(provider.error) : tr('Download one below, or check that Ollama is running.')} />;
            return (
              <ul className="divide-y divide-ink-800 border-t border-ink-800">
                {models.map((m) => {
                  const usedFor = work.filter((id) => sameModel(now[id], m.id));
                  return (
                    <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-body">
                      <div className="min-w-0 flex-1 basis-56">
                        <span className="block break-all font-mono text-slate-200">{m.id}</span>
                        <span className="text-note text-slate-500">
                          {[m.approved === false && tr('not approved by the company'), m.remote && tr('runs elsewhere'), m.paramsB && tr('{n} billion parameters', { n: m.paramsB }), m.sizeGB && `${m.sizeGB} GB`].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                      {usedFor.length > 0 && <span className="text-note text-good">{tr('used for: {what}', { what: usedFor.map((id) => (WORK[id] ? tr(WORK[id].label) : id)).join(', ') })}</span>}
                      {m.context && <Reads model={m} disabled={!!busy} onChange={(n) => attempt(m.id, () => api.setModelConfig({ contexts: { [m.id]: n } }))} />}
                      <button type="button" className="btn-ghost" disabled={!!busy || !pulls.data || m.approved === false} onClick={() => setAsking({ model: m.id })} aria-label={tr('Use {model}', { model: m.id })}>
                        {busy === m.id ? <Spinner /> : null} {tr('Use it for…')}
                      </button>
                    </li>
                  );
                })}
              </ul>
            );
          }}
        </Resource>
      </section>

      <section className="card p-4">
        <h3 className="text-lead font-medium text-slate-200">{tr('Download a model')}</h3>
        <Download busy={!!busy} onDownload={download} onUse={(model) => setAsking({ model, download: true })} />
        <Resource {...pulls} rows={2}>
          {(d) => <Pulls active={d.active} recent={d.recent} onStop={(model) => attempt(null, () => api.cancelPull(model))} />}
        </Resource>
      </section>
    </>
  );
}

const SIZES = [4096, 8192, 16384, 32768, 49152, 65536, 98304, 131072, 262144];

/**
 * How much a model reads at once. Left to itself ISL starts from the usual size and grows when a prompt needs it, as
 * far as the model was made for and the memory of the machine allows.
 */
function Reads({ model, disabled, onChange }) {
  const { uses, max, chosen } = model.context;
  const sizes = [...new Set([...SIZES.filter((n) => !max || n <= max), chosen].filter(Boolean))].sort((a, b) => a - b);
  return (
    <label className="flex items-center gap-2 text-note text-slate-500" title={tr('How many tokens it reads at once. More takes more memory, and longer to start.')}>
      {tr('Reads')}
      <select className="input w-auto py-1 text-note" value={chosen ?? ''} disabled={disabled} aria-label={tr('Tokens {model} reads at once', { model: model.id })} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">{tr('{n}, automatic', { n: compact(uses) })}</option>
        {sizes.map((n) => <option key={n} value={n}>{compact(n)}</option>)}
      </select>
    </label>
  );
}

function Download({ busy, onDownload, onUse }) {
  const [name, setName] = useState('');
  const model = name.trim();
  return (
    <form className="mt-2 flex flex-wrap items-end gap-2" data-not-lost onSubmit={(e) => { e.preventDefault(); if (model) { onDownload(model); setName(''); } }}>
      <label className="min-w-0 flex-1 basis-60 text-body text-slate-500">
        {tr('Its exact name in the Ollama library, for example qwen3:14b')}
        <input className="input mt-1 py-1.5 font-mono text-body" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} autoComplete="off" />
      </label>
      <button type="submit" className="btn-ghost" disabled={busy || !model}><Icon name="download" /> {tr('Download only')}</button>
      <button type="button" className="btn-primary" disabled={busy || !model} onClick={() => onUse(model)}>{tr('Download and use…')}</button>
    </form>
  );
}

function Pulls({ active = [], recent = [], onStop }) {
  if (!active.length && !recent.length) return null;
  return (
    <ul className="mt-4 space-y-3 border-t border-ink-800 pt-3 text-body">
      {active.map((p) => (
        <li key={p.model}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="break-all font-mono text-slate-200">{p.model}</span>
            {/* The bytes too: on a slow line the percentage can stand still while all is well. */}
            <span className="ml-auto tabular-nums text-slate-400">{p.pct != null ? `${p.pct}%` : p.status}{p.total ? ` · ${size(p.completed)} / ${size(p.total)}` : ''}</span>
            <button type="button" className="btn-ghost" onClick={() => onStop(p.model)} aria-label={tr('Stop downloading {model}', { model: p.model })}>{tr('Stop')}</button>
          </div>
          <div role="progressbar" aria-label={p.model} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.pct ?? undefined} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-800">
            <div className="h-full rounded-full bg-info transition-[width] duration-slow" style={{ width: `${p.pct ?? 2}%` }} />
          </div>
        </li>
      ))}
      {recent.map((p) => (
        <li key={`${p.model}-${p.finishedAt}`} className="flex flex-wrap items-baseline gap-x-2 text-slate-400">
          <span className={p.ok ? 'text-good' : 'text-bad'}><Icon name={p.ok ? 'check' : 'x'} /></span>
          <span className="break-all font-mono text-slate-300">{p.model}</span>
          <span>{p.ok ? tr('downloaded') : say(p.error)}</span>
          <span className="text-slate-500"><Ago ts={p.finishedAt} /></span>
        </li>
      ))}
    </ul>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { Resource } from '../Resource.jsx';
import { Ago, filled } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import Edits from '../Edits.jsx';

/**
 * What an agent is told to be. Every change is a version, with what became of the work done under it: that is how a
 * person sees whether a rewrite made the agent better, and goes back when it did not.
 */
export default function Instructions({ agent, onUpdate, toast }) {
  const res = useResource(`prompts:${agent.id}`, () => api.agentPrompts(agent.id), { interval: SAFETY_NET_MS });
  const [text, setText] = useState(null); // null: not being written
  const [read, setRead] = useState(null);
  const [busy, setBusy] = useState(false);
  const during = async (fn) => {
    setBusy(true);
    try { await fn(); res.refetch(); } catch (e) { toast?.(e.message, { type: 'error' }); } finally { setBusy(false); }
  };
  const save = (e) => {
    e.preventDefault();
    during(async () => { if (await onUpdate({ systemPrompt: text }, tr('Saved as a new version'))) setText(null); });
  };
  const tryIt = () => during(async () => { await api.tryAgentPrompt(agent.id, text); setText(null); toast?.(tr('Half of the runs follow the new instructions from now on'), { type: 'success' }); });
  const end = (keep) => during(async () => { await api.endAgentTrial(agent.id, keep); toast?.(keep === 'new' ? tr('The new instructions are in use') : tr('The old instructions stay'), { type: 'success' }); });
  const restore = (v) => during(async () => { await api.restoreAgentPrompt(agent.id, v.version); toast?.(tr('Version {n} is in use again', { n: v.version }), { type: 'success' }); });

  return (
    <Resource {...res} rows={2} isEmpty={(d) => !d.versions.length} emptyTitle={tr('No version yet')} emptyHint={tr('When the instructions change, the ones before are kept here.')}>
      {({ versions, trial }) => {
        const active = versions.find((v) => v.active) ?? versions[0];
        return (
          <div className="space-y-3">
            {trial && <Trial trial={trial} busy={busy} onEnd={end} />}
            {text === null ? (
              <button type="button" className="btn-ghost" onClick={() => setText(active.systemPrompt)}>{tr('Rewrite the instructions')}</button>
            ) : (
              <form onSubmit={save} className="space-y-2">
                <label className="block">
                  <span className="mb-1 block text-body text-slate-400">{tr('Instructions of {name}', { name: agent.name })}</span>
                  <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} className="input resize-y font-mono text-note leading-relaxed" spellCheck={false} />
                </label>
                <p className="text-note text-slate-500">{tr('The rules every agent follows, and the names of its tools, are added by ISL. The version in use now stays in the list.')}</p>
                {!trial && <p className="text-note text-slate-500">{tr('To know whether they are better, try them on half of the runs: the ones with more accepted proposals stay.')}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="btn-primary" disabled={busy || !text.trim() || text === active.systemPrompt}>{tr('Save')}</button>
                  <Edits dirty={text !== active.systemPrompt} about={`agent:${agent.id}`} parts={['instructions']} />
                  {!trial && <button type="button" className="btn-ghost" disabled={busy || !text.trim() || text === active.systemPrompt} onClick={tryIt}>{tr('Try them on half of the runs')}</button>}
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => setText(null)}>{tr('Discard')}</button>
                </div>
              </form>
            )}
            <ul className="space-y-2">
              {versions.map((v) => (
                <li key={v.version} className="rounded-lg border border-ink-800 px-3 py-2 text-body">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-slate-200">{tr('Version {n}', { n: v.version })}</span>
                    {v.active && <span className="text-good">{tr('in use')}</span>}
                    {trial?.after.version === v.version && <span className="text-info">{tr('being tried')}</span>}
                    <span className="text-slate-500">{v.by === 'isl' ? tr('comes with ISL') : v.from ? tr('from {name}', { name: v.from }) : tr('written here')} · <Ago ts={v.createdAt} /></span>
                    <span className="ml-auto flex gap-2">
                      <button type="button" className="btn-ghost" aria-expanded={read === v.version} onClick={() => setRead((r) => (r === v.version ? null : v.version))} aria-label={tr('Read version {n}', { n: v.version })}>{tr('Read')}</button>
                      {!v.active && <button type="button" className="btn-ghost" disabled={busy} onClick={() => restore(v)} aria-label={tr('Use version {n}', { n: v.version })}>{tr('Use this version')}</button>}
                    </span>
                  </div>
                  <p className="mt-0.5 text-note text-slate-500">{v.runs ? tr('Runs: {runs}. Proposals accepted: {accepted}, refused: {rejected}.', { runs: v.runs, accepted: v.accepted, rejected: v.rejected }) : tr('No run has used it yet.')}</p>
                  {read === v.version && <pre tabIndex={0} className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words border-t border-ink-800 pt-2 font-mono text-note leading-relaxed text-slate-400">{v.systemPrompt}{v.objective ? `\n\n${tr('Objective')}: ${v.objective}` : ''}</pre>}
                </li>
              ))}
            </ul>
          </div>
        );
      }}
    </Resource>
  );
}

/** Two texts at work at the same time, and what people decided on each. */
function Trial({ trial, busy, onEnd }) {
  const side = (name, s) => (
    <div className="min-w-0 flex-1 basis-40">
      <dt className="text-slate-400">{name}</dt>
      <dd className="tabular-nums text-slate-200">{tr('Accepted {accepted}, refused {rejected}, in {runs} runs', s)}</dd>
    </div>
  );
  return (
    <section className="space-y-2 rounded-lg border border-info px-3 py-2 text-body" aria-label={tr('Instructions being tried')}>
      <p className="text-slate-300">{filled(tr('New instructions are being tried since {when}: half of the runs follow them.'), { when: <Ago ts={trial.since} /> })}</p>
      <dl className="flex flex-wrap gap-3">{side(tr('New ones'), trial.after)}{side(tr('Those in use'), trial.before)}</dl>
      <p className="text-note text-slate-500">{tr('With {n} decisions on each side, the ones with more accepted proposals stay by themselves.', { n: trial.needed })}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => onEnd('new')}>{tr('Keep the new ones')}</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => onEnd('old')}>{tr('Go back to the old ones')}</button>
      </div>
    </section>
  );
}

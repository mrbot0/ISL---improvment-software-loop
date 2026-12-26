import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { Resource } from '../Resource.jsx';
import { ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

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
  const restore = (v) => during(async () => { await api.restoreAgentPrompt(agent.id, v.version); toast?.(tr('Version {n} is in use again', { n: v.version }), { type: 'success' }); });

  return (
    <Resource {...res} rows={2} isEmpty={(d) => !d.versions.length} emptyTitle={tr('No version yet')}>
      {({ versions }) => {
        const active = versions.find((v) => v.active) ?? versions[0];
        return (
          <div className="space-y-3">
            {text === null ? (
              <button type="button" className="btn-ghost" onClick={() => setText(active.systemPrompt)}>{tr('Rewrite the instructions')}</button>
            ) : (
              <form onSubmit={save} className="space-y-2">
                <label className="block">
                  <span className="mb-1 block text-[12px] text-slate-400">{tr('Instructions of {name}', { name: agent.name })}</span>
                  <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} className="input resize-y font-mono text-[11px] leading-relaxed" spellCheck={false} />
                </label>
                <p className="text-[11px] text-slate-500">{tr('The rules every agent follows, and the names of its tools, are added by ISL. The version in use now stays in the list.')}</p>
                <div className="flex gap-2">
                  <button type="submit" className="btn-primary" disabled={busy || !text.trim() || text === active.systemPrompt}>{tr('Save')}</button>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => setText(null)}>{tr('Discard')}</button>
                </div>
              </form>
            )}
            <ul className="space-y-2">
              {versions.map((v) => (
                <li key={v.version} className="rounded-lg border border-ink-800 px-3 py-2 text-[12px]">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-slate-200">{tr('Version {n}', { n: v.version })}</span>
                    {v.active && <span className="text-emerald-300">{tr('in use')}</span>}
                    <span className="text-slate-500">{v.by === 'isl' ? tr('comes with ISL') : tr('written here')} · {ago(v.createdAt)}</span>
                    <span className="ml-auto flex gap-1.5">
                      <button type="button" className="btn-ghost" aria-expanded={read === v.version} onClick={() => setRead((r) => (r === v.version ? null : v.version))} aria-label={tr('Read version {n}', { n: v.version })}>{tr('Read')}</button>
                      {!v.active && <button type="button" className="btn-ghost" disabled={busy} onClick={() => restore(v)} aria-label={tr('Use version {n}', { n: v.version })}>{tr('Use this version')}</button>}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">{v.runs ? tr('Runs: {runs}. Proposals accepted: {accepted}, refused: {rejected}.', { runs: v.runs, accepted: v.accepted, rejected: v.rejected }) : tr('No run has used it yet.')}</p>
                  {read === v.version && <pre tabIndex={0} className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words border-t border-ink-800 pt-2 font-mono text-[11px] leading-relaxed text-slate-400">{v.systemPrompt}{v.objective ? `\n\n${tr('Objective')}: ${v.objective}` : ''}</pre>}
                </li>
              ))}
            </ul>
          </div>
        );
      }}
    </Resource>
  );
}

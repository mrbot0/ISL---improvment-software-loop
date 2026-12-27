import { useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import CrossProject from '../components/fleet/CrossProject.jsx';
import { useAgents } from '../components/fleet/useAgents.js';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import { Empty, PageHeader, ago } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const KIND = {
  lesson: { label: 'lesson', cls: 'bg-sky-500/15 text-sky-300' },
  pitfall: { label: 'mistake to avoid', cls: 'bg-rose-500/15 text-rose-300' },
  fix: { label: 'fix', cls: 'bg-emerald-500/15 text-emerald-300' },
  pattern: { label: 'good pattern', cls: 'bg-violet-500/15 text-violet-300' },
  insight: { label: 'observation', cls: 'bg-amber-500/15 text-amber-300' },
};

/** Who reads a memory, in words. */
function readers(scope, nameOf) {
  const [kind, ...rest] = String(scope).split(':');
  const name = rest.join(':');
  if (scope === 'global') return tr('every agent');
  if (kind === 'agent') return nameOf(name);
  if (kind === 'manager') return tr('the {name} manager', { name });
  return kind === 'area' ? tr('whoever works on {area}', { area: name }) : scope;
}

/** What the fleet has learned. The agents read it before every run. */
export default function Memory({ toast }) {
  const res = useResource('memory', () => api.memory(), { interval: SAFETY_NET_MS });
  const { agents, nameOf } = useAgents();
  const [scope, setScope] = useFilter('for');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);

  const change = async (fn, done) => {
    try {
      const answer = await fn();
      invalidateResource('memory');
      if (done) toast?.(done, { type: 'success', undo: answer?.undo ? () => api.undo(answer.undo).then(() => invalidateResource('memory')) : null });
      return true;
    } catch (e) {
      toast?.(e.message, { type: 'error' });
      return false;
    }
  };
  const remove = (m) => change(() => api.deleteMemory(m.id), tr('Forgotten: "{title}"', { title: m.title }));
  const scopes = [...new Set((res.data?.list || []).map((m) => m.scope))].sort();
  // The last memory of a reader can go while it is the one on screen.
  const chosen = scopes.includes(scope) ? scope : '';

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Memory')} subtitle={tr('What the fleet has learned from its mistakes and successes. The agents read it before every run.')}>
        <button type="button" className="btn-primary" aria-expanded={adding} onClick={() => setAdding((v) => !v)}><Icon name="plus" /> {tr('Teach something')}</button>
      </PageHeader>

      {adding && <Teach agents={agents} scopes={scopes} nameOf={nameOf} onClose={() => setAdding(false)} onAdd={(m) => change(() => api.addMemory(m), tr('Saved: the agents read it from the next run'))} />}

      <Resource {...res} rows={5}>
        {(d) => {
          const rows = d.list.filter((m) => !chosen || m.scope === chosen);
          const effect = new Map((d.impact || []).map((i) => [`lesson:${i.code}`, i]));
          return (
            <section className="card">
              {scopes.length > 1 && (
                <div className="border-b border-ink-800 px-4 py-3">
                  <label className="flex items-center gap-2 text-[12px] text-slate-400">
                    {tr('Read by')}
                    <select value={chosen} onChange={(e) => setScope(e.target.value)} className="input w-auto max-w-full py-1 text-[12px]">
                      <option value="">{tr('anyone')} ({d.list.length})</option>
                      {scopes.map((s) => <option key={s} value={s}>{readers(s, nameOf)} ({d.list.filter((m) => m.scope === s).length})</option>)}
                    </select>
                  </label>
                </div>
              )}
              {!rows.length && <Empty icon="memory" title={tr('Nothing learned yet')} hint={tr('When a run fails or a change is rejected, the agents write down why, so that it does not happen again.')} />}
              <ul className="divide-y divide-ink-800">
                {rows.map((m) => (editing === m.id ? (
                  <li key={m.id}><Teach memory={m} agents={agents} scopes={scopes} nameOf={nameOf} onClose={() => setEditing(null)} onAdd={(next) => change(() => api.editMemory(m.id, next), tr('Saved: the agents read it from the next run'))} /></li>
                ) : <Row key={m.id} memory={m} effect={effect.get(m.source)} who={readers(m.scope, nameOf)} onEdit={() => setEditing(m.id)} onPin={() => change(() => api.pinMemory(m.id, !m.pinned))} onDelete={() => remove(m)} />))}
              </ul>
            </section>
          );
        }}
      </Resource>

      <CrossProject toast={toast} />
    </div>
  );
}

function Row({ memory: m, effect, who, onEdit, onPin, onDelete }) {
  const kind = KIND[m.kind] || KIND.lesson;
  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-3 sm:flex-nowrap">
      <div className="min-w-0 flex-1 basis-60">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          <span className={`pill ${kind.cls}`}>{tr(kind.label)}</span>
          <span>{tr('read by {who}', { who })}</span>
          <span>{m.source === 'operator' ? tr('added by a person') : tr('learned by itself')}</span>
          {m.uses > 1 && <span>{tr('confirmed {n} times', { n: m.uses })}</span>}
          <span>{ago(m.updatedAt)}</span>
        </div>
        <h3 className="mt-1 break-words text-[13px] font-medium text-slate-200">{say(m.title)}</h3>
        {m.content && <p className="mt-0.5 break-words text-[12px] leading-relaxed text-slate-400">{say(m.content)}</p>}
        {effect && <Effect effect={effect} />}
      </div>
      <div className="flex gap-1.5">
        <button type="button" onClick={onEdit} className="btn-ghost" aria-label={tr('Correct: {title}', { title: m.title })} title={tr('Correct')}><Icon name="edit" /></button>
        <button type="button" onClick={onPin} className={`btn-ghost ${m.pinned ? 'text-amber-300' : ''}`} aria-pressed={!!m.pinned} aria-label={tr('Always show it to the agents: {title}', { title: m.title })} title={tr('Always show it to the agents')}><Icon name="pin" /></button>
        <button type="button" onClick={onDelete} className="btn-ghost" aria-label={tr('Forget: {title}', { title: m.title })} title={tr('Forget')}><Icon name="trash" /></button>
      </div>
    </li>
  );
}

/** Whether the mistake a lesson is about has become rarer since it was taught. */
function Effect({ effect: { verdict, before, after } }) {
  const pct = (side) => Math.round((side?.rate ?? 0) * 100);
  if (verdict === 'learned') return <p className="mt-1 text-[12px] text-emerald-300">{tr('It worked: the mistake has not come back.')}</p>;
  if (verdict === 'working') return <p className="mt-1 text-[12px] text-emerald-300">{tr('It is working: the mistake went from {before}% to {after}% of the runs.', { before: pct(before), after: pct(after) })}</p>;
  if (verdict === 'too-early') return <p className="mt-1 text-[12px] text-slate-500">{tr('Too early to say whether it helps.')}</p>;
  return <p className="mt-1 text-[12px] text-amber-300">{tr('It is not helping: the mistake is still in {after}% of the runs. Try to explain it better.', { after: pct(after) })}</p>;
}

/** Writing a memory, or correcting one that is there. */
function Teach({ agents, scopes, nameOf, memory = null, onAdd, onClose }) {
  const [form, setForm] = useState({ title: memory?.title ?? '', content: memory?.content ?? '', scope: memory?.scope ?? 'global', kind: memory?.kind ?? 'lesson' });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const choices = [...new Set(['global', ...agents.map((a) => `agent:${a.id}`), ...scopes])];
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const done = await onAdd({ ...form, title: form.title.trim(), content: form.content.trim() });
    setBusy(false);
    if (done) onClose();
  };
  return (
    <form onSubmit={submit} className={`space-y-3 p-4 text-[12px] text-slate-400 ${memory ? '' : 'card'}`}>
      <h3 className="text-[13px] font-medium text-slate-200">{memory ? tr('Correct this memory') : tr('Teach something')}</h3>
      {memory && memory.source !== 'operator' && <p>{tr('From now on these are your words: if the same thing happens again, the agents count it and do not rewrite it.')}</p>}
      <label className="block">
        {tr('What should they know?')}
        <input autoFocus required maxLength={200} className="input mt-1" value={form.title} onChange={set('title')} placeholder={tr('For example: dates are always saved in UTC')} />
      </label>
      <label className="block">
        {tr('Details (optional)')}
        <textarea rows={3} maxLength={2000} className="input mt-1 resize-y" value={form.content} onChange={set('content')} />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label>
          {tr('Who reads it')}
          <select className="input mt-1 w-auto max-w-full" value={form.scope} onChange={set('scope')}>{choices.map((s) => <option key={s} value={s}>{readers(s, nameOf)}</option>)}</select>
        </label>
        <label>
          {tr('What it is')}
          <select className="input mt-1 w-auto" value={form.kind} onChange={set('kind')}>{Object.entries(KIND).map(([id, k]) => <option key={id} value={id}>{tr(k.label)}</option>)}</select>
        </label>
        <div className="flex-1" />
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || !form.title.trim()}>{tr('Save')}</button>
      </div>
    </form>
  );
}

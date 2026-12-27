import { useState } from 'react';
import { t as tr } from '../../i18n.js';
import { useLive } from '../../live.js';
import Icon from '../Icon.jsx';
import { AGENT_META } from '../ui.jsx';
import { ConversationDialog } from './Conversation.jsx';
import { elapsed } from './words.js';

const Part = ({ title, children }) => (
  <div className="min-w-0">
    <h4 className="mb-1 text-[11px] font-medium text-slate-500">{title}</h4>
    {children}
  </div>
);
const Nothing = () => <p className="text-[12px] text-slate-500">{tr('Nothing yet')}</p>;

/** One agent or one task, live: what it reads, what it thinks, what it changes. */
function Worker({ w, onRead }) {
  const look = AGENT_META[w.agent] || {};
  const thinks = (w.says.trim() || w.thinks.trim()).split('\n').filter(Boolean).slice(-4).join('\n');
  return (
    <li className="space-y-2.5 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className={look.tint}><Icon name={look.icon || 'agents'} /></span>
        <h3 className="font-medium text-slate-200">{w.agent || tr('An agent')}</h3>
        {w.n && <span className="text-[11px] text-slate-500">{tr('Task {n} of {m}', { n: w.n, m: w.of })}</span>}
        <span className="font-mono text-[11px] tabular-nums text-slate-500">{elapsed(Date.now() - w.since)}</span>
        <button type="button" className="btn-ghost ml-auto" onClick={onRead} aria-label={tr('Read everything about: {title}', { title: w.title || w.agent })}>{tr('Read everything')}</button>
      </div>
      {w.title && <p className="break-words text-[12px] text-slate-400">{w.title}</p>}
      <div className="grid gap-3 md:grid-cols-3">
        <Part title={tr('What it is doing')}>
          {!w.did.length ? <Nothing /> : (
            <ul className="space-y-0.5">
              {w.did.slice(-5).map((d, i, all) => (
                <li key={`${d.ts}-${i}`} className={`truncate font-mono text-[11px] ${i === all.length - 1 ? 'text-slate-200' : 'text-slate-500'}`} title={d.on || undefined}>{d.tool} {d.on}</li>
              ))}
            </ul>
          )}
        </Part>
        <Part title={tr('What it is thinking')}>
          {thinks ? <p className="max-h-24 overflow-hidden whitespace-pre-wrap break-words border-l-2 border-emerald-700/60 pl-2 text-[12px] leading-relaxed text-slate-400">{thinks}</p> : <Nothing />}
        </Part>
        <Part title={tr('What it has changed')}>
          {!w.touched.length ? <Nothing /> : <ul className="space-y-0.5">{w.touched.map((f) => <li key={f} className="truncate font-mono text-[11px] text-slate-300" title={f}>{f}</li>)}</ul>}
        </Part>
      </div>
    </li>
  );
}

export default function Working() {
  const workers = Object.values(useLive());
  const [reading, setReading] = useState(null);
  const which = reading && (reading.iteration != null ? { iteration: reading.iteration, task: reading.task } : { run: reading.run });
  return (
    <>
      {workers.length > 0 && (
        <section className="card">
          <h2 className="border-b border-ink-800 px-4 py-2.5 text-[13px] font-medium text-slate-200">{tr('Who is working now')}</h2>
          <ul className="divide-y divide-ink-800/60">{workers.map((w) => <Worker key={w.key} w={w} onRead={() => setReading(w)} />)}</ul>
        </section>
      )}
      {/* It stays open when the work ends: what is being read is kept. */}
      {reading && <ConversationDialog {...which} title={reading.title || reading.agent} onClose={() => setReading(null)} />}
    </>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Overlay from '../fleet/Overlay.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

const STATUS = { running: 'in progress', done: 'finished', error: 'stopped with an error', cancelled: 'stopped by a person', left: 'left behind: the code had changed' };
const LONG = 900;
const LIVE_MS = 4000; // each step of who is at work, a moment after it is over
const args = (call) => { const a = call.function?.arguments; if (a && typeof a === 'object') return a; try { return JSON.parse(a); } catch { return a ? { '': a } : {}; } };
const pretty = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')
  .map(([k, v]) => `${k ? `${k}: ` : ''}${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n');

/** What an agent was told, what it asked for, what it got and what it decided, in order and word for word. */
export default function Conversation({ run = null, iteration = null, task = null }) {
  const [chosen, setChosen] = useState(null);
  const list = useResource(`conversations:${run ?? `loop-${iteration}`}`, () => api.conversations(run != null ? { run } : { iteration }), { interval: SAFETY_NET_MS });
  return (
    <Resource {...list} rows={6} isEmpty={(d) => !d.conversations.length} emptyIcon="chat" emptyTitle={tr('This conversation is not kept')} emptyHint={tr('ISL keeps the last 150. Older ones are thrown away, and the work done before this was added has none.')}>
      {(d) => {
        const c = d.conversations.find((x) => x.id === chosen) ?? d.conversations.findLast((x) => task != null && x.taskId === task) ?? d.conversations.at(-1);
        return (
          <div className="space-y-3">
            {d.conversations.length > 1 && (
              <label className="block text-[12px] text-slate-400">
                <span className="mb-1 block">{tr('Which one')}</span>
                <select className="input py-1.5 text-[12px]" value={c.id} onChange={(e) => setChosen(Number(e.target.value))}>
                  {d.conversations.map((x) => <option key={x.id} value={x.id}>{x.agentId}{x.title ? ` · ${x.title}` : ''}</option>)}
                </select>
              </label>
            )}
            <Messages key={c.id} about={c} />
          </div>
        );
      }}
    </Resource>
  );
}

function Messages({ about }) {
  const res = useResource(`conversation:${about.id}`, () => api.conversation(about.id), { interval: about.status === 'running' ? LIVE_MS : SAFETY_NET_MS });
  return (
    <Resource {...res} rows={6}>
      {(c) => (
        <>
          <p className="flex flex-wrap gap-x-3 text-[11px] text-slate-500">
            <span>{tr(STATUS[c.status] || c.status)}</span>
            {c.model && <span className="font-mono">{c.model}</span>}
            <span>{ago(c.startedAt)}</span>
          </p>
          <ol className="space-y-2.5">
            {c.messages.map((m, i) => <Message key={m.seq} m={m} newStep={m.step > 0 && m.step !== c.messages[i - 1]?.step} />)}
          </ol>
        </>
      )}
    </Resource>
  );
}

function Message({ m, newStep }) {
  const calls = m.tool_calls || [];
  const asked = m.role === 'tool' && m.args ? pretty(m.args) : '';
  return (
    <li>
      {newStep && <h4 className="mb-1.5 mt-3 text-[11px] font-medium text-slate-500">{tr('Step {n}', { n: m.step })}</h4>}
      {m.role === 'system' && <Folded title={tr('Its instructions')} text={m.content} />}
      {m.role === 'user' && (m.step === 0 ? <Folded title={tr('What it was asked')} text={m.content} open /> : <Said who={tr('ISL')} text={m.content} tint="border-sky-800" />)}
      {m.role === 'assistant' && (
        <div className="space-y-1.5">
          {m.content?.trim() && <Said who={tr('The agent')} text={m.content} tint="border-emerald-700" />}
          {!m.content?.trim() && !calls.length && <p className="text-[12px] italic text-slate-500">{tr('It answered nothing.')}</p>}
          {calls.length > 0 && <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-400"><Icon name="play" className="text-violet-300" /> {tr('It asks for')} {calls.map((c, i) => <code key={i} className="rounded bg-ink-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300" title={pretty(args(c)).slice(0, 400)}>{c.function?.name}</code>)}</p>}
        </div>
      )}
      {m.role === 'tool' && <Edits args={m.args} />}
      {m.role === 'tool' && <Folded title={<><code className="font-mono">{m.tool}</code>{asked && <span className="ml-2 font-normal text-slate-500">{asked.split('\n')[0].slice(0, 90)}</span>}</>} text={`${asked ? `${asked}\n\n` : ''}${m.content ?? ''}`} />}
    </li>
  );
}

/** What an edit takes away and puts in, as one reads a change. */
function Edits({ args: a }) {
  const edits = (Array.isArray(a?.edits) ? a.edits : [a]).filter((e) => typeof e?.new_string === 'string');
  if (!edits.length) return null;
  const lines = (text, mark, tint) => String(text ?? '').split('\n').filter((l, i, all) => l || i < all.length - 1).map((l, i) => <span key={`${mark}${i}`} className={`block ${tint}`}>{mark} {l}</span>);
  return edits.map((e, i) => (
    <figure key={i} className="mb-1.5 rounded-lg border border-ink-800 bg-ink-950/40">
      <figcaption className="px-3 py-1.5 font-mono text-[11px] text-slate-400">{e.path || a.path}</figcaption>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words border-t border-ink-800 px-3 py-2 font-mono text-[11px] leading-relaxed" tabIndex={0}>
        {lines(e.old_string, '-', 'text-rose-300')}{lines(e.new_string, '+', 'text-emerald-300')}
      </pre>
    </figure>
  ));
}

const Said = ({ who, text, tint }) => (
  <div className={`border-l-2 pl-3 ${tint}`}>
    <p className="text-[11px] text-slate-500">{who}</p>
    <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-slate-300">{text}</p>
  </div>
);

/** Closed by default: the instructions and the files it read are nine tenths of the text, and rarely what is looked for. */
function Folded({ title, text = '', open = false }) {
  const [shown, setShown] = useState(open);
  return (
    <details open={open} onToggle={(e) => setShown(e.currentTarget.open)} className="rounded-lg border border-ink-800 bg-ink-950/40">
      <summary className="cursor-pointer px-3 py-1.5 text-[12px] text-slate-300">{title}</summary>
      {shown && <pre className={`overflow-auto whitespace-pre-wrap break-words border-t border-ink-800 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-400 ${text.length > LONG ? 'max-h-96' : ''}`} tabIndex={text.length > LONG ? 0 : undefined}>{text}</pre>}
    </details>
  );
}

export function ConversationDialog({ title, onClose, ...which }) {
  return (
    <Overlay side wide label={tr('How it was done')} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold text-white">{tr('How it was done')}</h2>
          {title && <p className="break-words text-[12px] text-slate-500">{title}</p>}
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4"><Conversation {...which} /></div>
    </Overlay>
  );
}

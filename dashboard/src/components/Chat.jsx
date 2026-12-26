import { useEffect, useRef, useState } from 'react';
import { api, chatStream } from '../api.js';
import { Spinner } from './ui.jsx';
import Icon from './Icon.jsx';
import Menu, { MenuItem, MenuTitle } from './Menu.jsx';
import { t as tr } from '../i18n.js';

/** Good first questions for any project. They are sent in the language of the person. */
export const SUGGESTIONS = [
  'What does this project do, and where is it weakest?',
  'What is waiting for my decision?',
  'What has changed in the last few days?',
];

/** Tool calls that mutate state get a louder colour than read-only lookups. */
const MUTATING = new Set([
  'approve_proposal', 'reject_proposal', 'configure_agent', 'run_agent', 'control_loop',
  'run_research', 'run_compliance_check', 'build_context', 'switch_project',
]);

/** Downloadable exports Alfred can produce — logs and data from agents, managers, the DB. */
export const EXPORTS = [
  ['Full report', () => api.report()],
  ['Logs', () => api.logs({ limit: 1000 })],
  ['Agents', () => api.agentsList()],
  ['Managers', () => api.managers()],
  ['Reliability', () => api.reliability()],
  ['Best practices', () => api.compliance()],
  ['Backlog', () => api.backlog()],
  ['Proposals', () => api.proposalsAll()],
  ['Cloud', () => api.cloudReport()],
];

async function downloadJson(name, dataPromise) {
  const data = await dataPromise;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `isl-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

const readAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });

export default function Chat({ onStateChange, onClose }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [live, setLive] = useState(null); // { content, tools }
  const [error, setError] = useState(null);
  const [attachments, setAttachments] = useState([]); // {name, dataUrl}
  const scroller = useRef(null);
  const abortRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    api.messages().then(setMessages).catch(() => {});
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, live]);

  const addFiles = async (files) => {
    const imgs = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 4 - attachments.length);
    const read = await Promise.all(imgs.map(async (f) => ({ name: f.name, dataUrl: await readAsDataUrl(f) })));
    setAttachments((a) => [...a, ...read].slice(0, 4));
  };

  const submit = async (text) => {
    const message = (text ?? draft).trim();
    if ((!message && !attachments.length) || streaming) return;

    const imgs = attachments.map((a) => a.dataUrl);
    const shownImgs = attachments.map((a) => a.dataUrl);
    setDraft('');
    setAttachments([]);
    setError(null);
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: 'user', content: message, images: shownImgs, ts: Date.now() }]);
    setStreaming(true);
    setLive({ content: '', tools: [] });

    const ac = new AbortController();
    abortRef.current = ac;
    let touchedState = false;

    try {
      for await (const evt of chatStream(message || '(image)', ac.signal, imgs)) {
        if (evt.type === 'token') setLive((l) => ({ ...l, content: l.content + evt.text }));
        else if (evt.type === 'tool') {
          if (MUTATING.has(evt.name)) touchedState = true;
          setLive((l) => ({ ...l, tools: [...l.tools, evt] }));
        } else if (evt.type === 'done') {
          setMessages((m) => [...m, { id: `a-${Date.now()}`, role: 'assistant', content: evt.content, meta: { tools: evt.tools }, ts: Date.now() }]);
        } else if (evt.type === 'error') setError(evt.error);
      }
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      setStreaming(false);
      setLive(null);
      abortRef.current = null;
      if (touchedState) onStateChange?.();
    }
  };

  const clear = async () => {
    try {
      await api.clearMessages();
      setMessages([]);
    } catch (e) {
      setError(e.message);
    }
  };
  const download = async (label, fn) => {
    try {
      await downloadJson(label, fn());
    } catch (e) {
      setError(tr('The export did not work: {reason}', { reason: e.message }));
    }
  };

  return (
    <section className="flex h-full min-h-0 flex-col bg-ink-950">
      {/* header */}
      <div className="flex items-center gap-2 border-b border-ink-800 px-3 py-2">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-brand/20 text-[13px]"><Icon name="hat" /></span>
        <div className="leading-tight">
          <div className="text-xs font-semibold text-slate-200">Alfred</div>
          <div className="text-[11px] text-slate-500">{tr('your assistant')}</div>
        </div>
        <div className="flex-1" />
        <Menu align="right" label={tr('Export the data')} className="btn-ghost h-7 px-2" panelClass="w-56" trigger={<Icon name="download" />}>
          {(close) => (
            <>
              <MenuTitle>{tr('Download as JSON')}</MenuTitle>
              {EXPORTS.map(([label, fn]) => <MenuItem key={label} label={tr(label)} onClick={() => { close(); download(label, fn); }} />)}
            </>
          )}
        </Menu>
        {messages.length > 0 && (
          <button type="button" onClick={clear} disabled={streaming} className="btn-ghost h-7 px-2">{tr('Clear')}</button>
        )}
        {onClose && <button type="button" onClick={onClose} className="btn-ghost h-7 px-1.5" aria-label={tr('Close the chat')} title={tr('Close the chat')}><Icon name="x" /></button>}
      </div>

      {/* messages — scrollable */}
      <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {!messages.length && !live && (
          <div className="space-y-2 pt-2">
            <p className="text-center text-[12px] leading-relaxed text-slate-500">
              {tr('Ask about the project, or say what to do: Alfred can start agents and research, handle proposals and steer the work.')}
            </p>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => submit(tr(s))}
                className="block w-full rounded-lg border border-ink-800 px-2.5 py-2 text-left text-[12px] text-slate-400 transition-colors hover:border-ink-600 hover:text-slate-200"
              >
                {tr(s)}
              </button>
            ))}
          </div>
        )}

        {messages.map((m) => (
          <Bubble key={m.id} role={m.role} content={m.content} tools={m.meta?.tools} images={m.images} />
        ))}

        {live && <Bubble role="assistant" content={live.content} tools={live.tools} streaming />}
        {error && <p role="alert" className="rounded-lg bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-300">{error}</p>}
      </div>

      {/* attachment thumbnails */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-ink-800 px-3 py-2">
          {attachments.map((a, i) => (
            <div key={i} className="relative">
              <img src={a.dataUrl} alt={a.name} className="h-12 w-12 rounded-lg border border-ink-700 object-cover" />
              <button
                type="button"
                aria-label={tr('Remove {name}', { name: a.name })}
                onClick={() => setAttachments((list) => list.filter((_, j) => j !== i))}
                className="absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-ink-800 text-[10px] text-slate-300 hover:bg-rose-900 hover:text-white"
              >
                <Icon name="x" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="border-t border-ink-800 p-2.5"
      >
        <div className="flex items-end gap-2">
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={streaming || attachments.length >= 4}
            className="btn-ghost h-9 w-9 shrink-0 justify-center px-0"
            aria-label={tr('Attach images')}
            title={tr('Attach images')}
          >
            <Icon name="attach" />
          </button>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            placeholder={streaming ? tr('Alfred is thinking…') : tr('Write to Alfred. Enter sends.')}
            disabled={streaming}
            className="input max-h-28 min-h-[36px] flex-1 resize-none py-2"
            aria-label={tr('Message for Alfred')}
          />
          {streaming ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className="btn-danger h-9 shrink-0">{tr('Stop')}</button>
          ) : (
            <button type="submit" disabled={!draft.trim() && !attachments.length} className="btn-primary h-9 shrink-0">{tr('Send')}</button>
          )}
        </div>
      </form>
    </section>
  );
}

function Bubble({ role, content, tools, images, streaming }) {
  const isUser = role === 'user';
  return (
    <div className={`flex gap-2 ${isUser ? 'flex-row-reverse' : ''}`}>
      <span
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] ${
          isUser ? 'bg-emerald-500/20' : 'bg-brand/20'
        }`}
      >
        {isUser ? <Icon name="user" /> : <Icon name="hat" />}
      </span>
      <div className={`min-w-0 max-w-[85%] ${isUser ? 'items-end text-right' : ''}`}>
        {!!images?.length && (
          <div className="mb-1 flex flex-wrap gap-1">
            {images.map((src, i) => (
              <img key={i} src={src} alt={tr('attached image')} className="h-16 w-16 rounded-lg border border-ink-700 object-cover" />
            ))}
          </div>
        )}
        {!!tools?.length && (
          <div className="mb-1.5 space-y-0.5 text-left">
            {tools.map((t, i) => (
              <div key={i} className="flex items-start gap-1.5 font-mono text-[10px]">
                <span className={MUTATING.has(t.name) ? 'text-amber-500' : 'text-slate-600'}>{MUTATING.has(t.name) ? <Icon name="bolt" /> : '·'}</span>
                <span className={MUTATING.has(t.name) ? 'text-amber-400' : 'text-slate-600'}>{t.name}</span>
                <span className="min-w-0 truncate text-slate-600">
                  {Object.entries(t.args ?? {}).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')}
                </span>
              </div>
            ))}
          </div>
        )}

        {(content || !tools?.length) && (
          <div
            className={`inline-block whitespace-pre-wrap rounded-xl px-3 py-2 text-left text-[12px] leading-relaxed ${
              isUser ? 'bg-emerald-500/15 text-emerald-100' : 'bg-ink-800/60 text-slate-300'
            }`}
          >
            {content}
            {streaming && !content && <Spinner className="text-slate-500" />}
            {streaming && content && <span className="ml-0.5 inline-block h-3 w-1 animate-pulse bg-emerald-400 align-middle" />}
          </div>
        )}
      </div>
    </div>
  );
}

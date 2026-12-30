import { useEffect, useRef, useState } from 'react';
import { api, chatStream } from '../api.js';
import { invalidateResource } from '../hooks.js';
import Bubble, { MUTATING } from './chat/Bubble.jsx';
import Threads, { threadTitle } from './chat/Threads.jsx';
import Icon from './Icon.jsx';
import Menu, { MenuItem, MenuTitle } from './Menu.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/** Good first questions for any project. They are sent in the language of the person. */
export const SUGGESTIONS = [
  'What does this project do, and where is it weakest?',
  'What is waiting for my decision?',
  'What has changed in the last few days?',
];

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

/** What is open on the page, as the person would call it. */
const openNow = (view) => (view?.proposal ? tr('Proposal #{id}', { id: view.proposal }) : view?.run ? tr('Run #{id}', { id: view.run }) : null);

/** `view` is what the person has open: `{ page, run, proposal }`. `onOpen` opens a proposal or a run an answer names. */
export default function Chat({ onStateChange, onClose, view = null, onOpen }) {
  const [thread, setThread] = useState(null); // { id, title, shared }, or null for a new one
  const [listed, setListed] = useState(false);
  const [leftOut, setLeftOut] = useState(null); // what is open and was told not to matter
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [live, setLive] = useState(null); // { content, tools }
  const [error, setError] = useState(null);
  const [attachments, setAttachments] = useState([]); // {name, dataUrl}
  const scroller = useRef(null);
  const abortRef = useRef(null);
  const fileRef = useRef(null);

  const open = async (id) => {
    setListed(false);
    setError(null);
    try {
      const t = await api.chatThread(id);
      setThread(t);
      setMessages(t.messages);
    } catch (e) { setError(e.message); }
  };
  const startNew = () => { setListed(false); setThread(null); setMessages([]); setError(null); };

  // One goes on from where one was: the last conversation, whichever computer it was on.
  useEffect(() => {
    api.chatThreads().then((list) => { const last = list.find((t) => !t.shared); if (last) open(last.id); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const subject = openNow(view);
  const watching = subject && subject !== leftOut;

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, live]);

  const addFiles = async (files) => {
    const imgs = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 4 - attachments.length);
    const read = await Promise.all(imgs.map(async (f) => ({ name: f.name, dataUrl: await readAsDataUrl(f) })));
    setAttachments((a) => [...a, ...read].slice(0, 4));
  };

  /** `instead` is the message this one takes the place of: that one, and what came after, go away. */
  const submit = async (text, instead) => {
    const message = (text ?? draft).trim();
    if ((!message && !attachments.length) || streaming) return;

    const imgs = attachments.map((a) => a.dataUrl);
    const local = `local-${Date.now()}`;
    if (text === undefined) setDraft('');
    setAttachments([]);
    setError(null);
    setMessages((m) => { const at = m.findIndex((x) => x.id === instead); return [...(thread?.shared ? [] : at < 0 ? m : m.slice(0, at)), { id: local, role: 'user', content: message, images: imgs, ts: Date.now() }]; });
    setStreaming(true);
    setLive({ content: '', tools: [] });

    const ac = new AbortController();
    abortRef.current = ac;
    let touchedState = false;

    try {
      for await (const evt of chatStream(message || '(image)', { signal: ac.signal, images: imgs, thread: thread?.shared ? undefined : thread?.id, instead, view: watching ? view : view && { page: view.page } })) {
        if (evt.type === 'start') {
          setMessages((m) => m.map((x) => (x.id === local ? { ...x, id: evt.message } : x)));
          if (evt.thread !== thread?.id) setThread({ id: evt.thread, title: message });
        } else if (evt.type === 'token') setLive((l) => ({ ...l, content: l.content + evt.text }));
        else if (evt.type === 'tool') {
          if (MUTATING.has(evt.name)) touchedState = true;
          setLive((l) => ({ ...l, tools: [...l.tools, evt] }));
        } else if (evt.type === 'done') {
          setMessages((m) => [...m, { id: evt.id, role: 'assistant', content: evt.content, cards: evt.cards, meta: { tools: evt.tools }, ts: Date.now() }]);
        } else if (evt.type === 'error') setError(evt.error);
      }
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      setStreaming(false);
      setLive(null);
      abortRef.current = null;
      invalidateResource('chat-threads:*');
      if (touchedState) onStateChange?.();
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
        <span className="grid h-6 w-6 place-items-center rounded-full bg-brand/20 text-lead"><Icon name="hat" /></span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-body font-semibold text-slate-200">Alfred</div>
          <div className="truncate text-note text-slate-500" title={thread ? threadTitle(thread) : undefined}>{thread ? threadTitle(thread) : tr('your assistant')}</div>
        </div>
        <button type="button" onClick={startNew} disabled={streaming || (!thread && !messages.length && !listed)} className="btn-ghost h-7 px-2" aria-label={tr('New conversation')} title={tr('New conversation')}><Icon name="plus" /></button>
        <button type="button" onClick={() => setListed((v) => !v)} disabled={streaming} aria-pressed={listed} className="btn-ghost h-7 px-2" aria-label={tr('Your conversations')} title={tr('Your conversations')}><Icon name="list" /></button>
        <Menu align="right" label={tr('Export the data')} className="btn-ghost h-7 px-2" panelClass="w-56" trigger={<Icon name="download" />}>
          {(close) => (
            <>
              <MenuTitle>{tr('Download as JSON')}</MenuTitle>
              {EXPORTS.map(([label, fn]) => <MenuItem key={label} label={tr(label)} onClick={() => { close(); download(label, fn); }} />)}
            </>
          )}
        </Menu>
        {onClose && <button type="button" onClick={onClose} className="btn-ghost h-7 px-1.5" aria-label={tr('Close the chat')} title={tr('Close the chat')}><Icon name="x" /></button>}
      </div>

      {listed && <Threads current={thread?.id} onOpen={open} onGone={(id) => { if (id === thread?.id) { setThread(null); setMessages([]); } }} />}

      {/* messages — scrollable */}
      <div ref={scroller} hidden={listed} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {!messages.length && !live && (
          <div className="space-y-2 pt-2">
            <p className="text-center text-body leading-relaxed text-slate-500">
              {tr('Ask about the project, or say what to do: Alfred can start agents and research, handle proposals and steer the work.')}
            </p>
            {[...(watching ? [view.proposal ? 'Explain this proposal to me: is it worth approving?' : 'Explain this run to me: what did it do, and how did it go?'] : []), ...SUGGESTIONS].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => submit(tr(s))}
                className="block w-full rounded-lg border border-ink-800 px-2.5 py-2 text-left text-body text-slate-400 transition-colors hover:border-ink-600 hover:text-slate-200"
              >
                {tr(s)}
              </button>
            ))}
          </div>
        )}

        {messages.map((m, i) => {
          const canChange = !streaming && !thread?.shared && m.role === 'user' && typeof m.id === 'number';
          // Said again from where the last answer is, or from what was said when no answer came.
          const asked = !streaming && !thread?.shared && i === messages.length - 1 ? messages.findLast((x) => x.role === 'user' && typeof x.id === 'number') : null;
          return (
            <Bubble
              key={m.id} message={m} onOpen={onOpen} onChanged={onStateChange}
              onCorrect={canChange ? (text) => submit(text, m.id) : null}
              onRetry={asked ? () => submit(asked.content, asked.id) : null}
            />
          );
        })}

        {live && <Bubble message={{ role: 'assistant', content: live.content, meta: { tools: live.tools } }} streaming />}
        {error && <p role="alert" className="rounded-lg bg-bad-soft px-2.5 py-1.5 text-note text-bad">{say(error)}</p>}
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
                className="absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-ink-800 text-note text-slate-300 hover:bg-bad-soft hover:text-white"
              >
                <Icon name="x" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* input */}
      <form
        data-not-lost // the panel only closes: what is being written is there when it opens again
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="border-t border-ink-800 p-2.5"
        hidden={listed}
      >
        {thread?.shared && <p className="mb-2 text-note text-slate-500">{tr('This one is from when everybody shared the same conversation: it can be read, and what you write starts one of yours.')}</p>}
        {subject && (
          <p className="mb-2 flex items-center gap-2 text-note text-slate-500">
            {watching ? <><Icon name="link" /> {tr('Alfred sees that you have this open: {what}', { what: subject })}</> : tr('Alfred does not look at what you have open.')}
            <button type="button" className="rounded px-1 text-slate-400 underline hover:text-slate-200" onClick={() => setLeftOut(watching ? subject : null)}>{watching ? tr('Leave it out') : tr('Show it')}</button>
          </p>
        )}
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

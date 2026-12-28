import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_LIVE_MS } from '../liveKeys.js';
import AskOnline from '../components/fleet/AskOnline.jsx';
import Switch from '../components/fleet/Switch.jsx';
import { metaOf } from '../components/fleet/trades.js';
import Icon from '../components/Icon.jsx';
import { TONE_PILL } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import { useAction, useRights } from '../components/rules/hooks.js';
import { CardHead, Empty, PageHeader, Spinner, ago } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const STATE = {
  waiting: ['slate', 'waits its turn'], working: ['sky', 'being looked for'], done: ['emerald', 'answered'],
  nothing: ['amber', 'not found'], failed: ['rose', 'did not succeed'], stopped: ['slate', 'stopped'],
};
const DOING = { waiting: 'waits its turn', searching: 'searching', reading: 'reading the pages', answering: 'writing the answer' };
const GOING = ['waiting', 'working'];
const TONES = { ...TONE_PILL, sky: 'bg-sky-500/15 text-sky-300' };

/** The agents that look online: what each one is doing, a question for them, and what they found with its pages. */
export default function Research({ agents = [], toast, onNavigate }) {
  const res = useResource('research', api.researchDesk, { interval: SAFETY_NET_LIVE_MS });
  const { can } = useRights();
  const [asking, setAsking] = useState(null); // {} for a new question, or the note it starts from
  const [busy, act] = useAction(toast);
  const change = (request, done, undo) => act(request, done, undo).then((a) => { invalidateResource('research'); return a; });
  const mayAsk = can('research.run');
  const d = res.data;

  const ask = (body) => change(() => api.askOnline(body)).then((a) => {
    if (a) toast?.(a.asked.every((q) => q.known) ? tr('This was already asked: the answer is in the list') : a.asked.length > 1 ? tr('The question went to {n} agents', { n: a.asked.length }) : tr('The question was taken: the answer arrives here'), { type: 'success' });
    return a;
  });
  const remove = (n) => change(() => api.deleteResearch(n.id), tr('Deleted: "{title}"', { title: n.question }), (a) => (a.undo ? () => api.undo(a.undo).then(() => invalidateResource('research')) : null));
  const toBacklog = (n) => change(
    () => api.addFeature({ title: n.question.slice(0, 160), description: [n.answer, ...n.findings.map((f) => `${f.says} (${f.url ?? f.title})`)].filter(Boolean).join('\n'), area: null, priority: 60 }),
    tr('Added to the backlog, with what was found'),
  ).then((a) => { invalidateResource('backlog'); return a; });

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Online research')} subtitle={tr('Four agents look online for the others and for you: what they answer always has the pages it comes from.')}>
        {d && !d.closed && mayAsk && !asking && <button type="button" className="btn-primary" onClick={() => setAsking({})}><Icon name="search" /> {tr('Ask a question')}</button>}
      </PageHeader>
      <Resource {...res} rows={4}>
        {(desk) => (
          <>
            {desk.closed && (
              <p role="status" className="card border-amber-900/50 px-4 py-3 text-[12px] text-amber-300">
                {tr('Nobody can look online: {why}.', { why: say(desk.closed) })}{' '}
                <button type="button" className="underline underline-offset-2" onClick={() => onNavigate?.(desk.researchers.some((r) => r.enabled) ? 'governance' : 'fleet')}>{desk.researchers.some((r) => r.enabled) ? tr('Open the rules') : tr('Open the agents')}</button>
              </p>
            )}
            {asking && <AskOnline key={asking.id ?? 'new'} researchers={desk.researchers} start={asking.id ? asking : null} busy={busy} onAsk={ask} onClose={() => setAsking(null)} />}
            <ul className="grid gap-3 sm:grid-cols-2" aria-label={tr('Who looks online')}>{desk.researchers.map((r) => <Researcher key={r.id} r={r} meta={metaOf(agents.find((a) => a.id === r.id) ?? r)} />)}</ul>
            {can('agents.write') && (
              <div className="flex items-start gap-3 text-[12px] leading-relaxed text-slate-400">
                <Switch checked={desk.agentsMayAsk} disabled={busy} label={tr('The other agents can ask them')} onChange={(on) => change(() => api.setResearchDesk({ agentsMayAsk: on }), tr('Saved'))} />
                <span>{tr('The other agents can ask them')}. <span className="text-slate-500">{tr('When one has a doubt while it plans or writes, it leaves the question to one of these that is free, and waits for the answer.')}</span></span>
              </div>
            )}
            <section className="card">
              <CardHead title={tr('Questions and answers')} />
              {!desk.notes.length && <Empty icon="search" title={tr('Nobody has asked anything yet')} hint={tr('Ask about a library, a rule to respect, how others solved it, or what users expect. The answers stay here, and the agents find them when they work on the same thing.')} />}
              <ul className="divide-y divide-ink-800">
                {desk.notes.map((n, i) => (
                  <Note
                    key={n.id} n={n} first={i === 0} busy={busy}
                    who={desk.researchers.find((r) => r.id === n.agent)}
                    by={agents.find((a) => a.id === n.askedBy)?.name ?? n.askedBy}
                    onStop={mayAsk ? () => change(() => api.stopResearch(n.id), tr('Stopped')) : null}
                    onDelete={mayAsk ? () => remove(n) : null}
                    onAgain={mayAsk && !desk.closed ? () => { setAsking(n); window.scrollTo?.(0, 0); } : null}
                    onBacklog={can('backlog.write') ? () => toBacklog(n) : null}
                  />
                ))}
              </ul>
            </section>
          </>
        )}
      </Resource>
    </div>
  );
}

function Researcher({ r, meta }) {
  return (
    <li className={`card flex items-start gap-3 p-4 ${r.now ? 'border-sky-800/60' : ''}`}>
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink-800 ${meta.tint}`}><Icon name={meta.icon} /></span>
      <div className="min-w-0 flex-1 text-[12px] leading-relaxed">
        <h2 className="text-[13px] font-medium text-slate-200">{r.name}</h2>
        <p className="text-slate-500">{say(r.description)}</p>
        {r.now ? (
          <p className="mt-1.5 text-slate-300"><span className="mr-1.5 inline-flex items-center gap-1.5 text-sky-300"><Spinner /> {tr(DOING[r.now.doing] ?? DOING.searching)}</span><span className="break-words">{r.now.question}</span></p>
        ) : <p className="mt-1.5 text-[11px] text-slate-500">{!r.enabled ? tr('switched off') : r.called?.times ? tr('free · questions answered {n}', { n: r.called.times }) : tr('free')}</p>}
      </div>
    </li>
  );
}

/** A question of a person or of an agent, with its answer. Each thing found stands next to the words of the page that say it. */
function Note({ n, who, by, first, busy, onStop, onDelete, onAgain, onBacklog }) {
  const [open, setOpen] = useState(first);
  const [tone, word] = STATE[n.state] ?? STATE.stopped;
  const going = GOING.includes(n.state);
  const more = n.findings.length > 0 || n.open.some((o) => o !== n.question) || n.pages.length > 0;
  return (
    <li className="space-y-2 px-4 py-3 text-[12px] leading-relaxed">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <span className={`pill ${TONES[tone]}`}>{tr(word)}</span>
            {who && <span>{who.name}</span>}
            <span>{n.iterationId ? tr('asked by {name} in run {id}', { name: by, id: n.iterationId }) : tr('asked by {name}', { name: by })}</span>
            <span>{ago(n.doneAt ?? n.askedAt)}</span>
            {n.depth === 'deep' && <span>{tr('A thorough study')}</span>}
            {n.used > 0 && <span>{n.used === 1 ? tr('used again once') : tr('used again {n} times', { n: n.used })}</span>}
          </div>
          <h3 className="mt-1 break-words text-[13px] font-medium text-slate-200">{n.question}</h3>
          {n.answer && <p className="mt-1 whitespace-pre-wrap break-words text-slate-300">{n.answer}</p>}
          {n.note && <p className="mt-1 break-words text-amber-300">{say(n.note)}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-1.5">
          {going && onStop && <button type="button" disabled={busy} className="btn-ghost" onClick={onStop} aria-label={tr('Stop looking for: {title}', { title: n.question })}>{tr('Stop')}</button>}
          {n.state === 'done' && onBacklog && <button type="button" disabled={busy} className="btn-ghost" onClick={onBacklog} aria-label={tr('Add to the backlog: {title}', { title: n.question })}><Icon name="plus" /> {tr('Backlog')}</button>}
          {!going && onAgain && <button type="button" className="btn-ghost" onClick={onAgain} aria-label={tr('Ask again: {title}', { title: n.question })} title={tr('Ask again')}><Icon name="refresh" /></button>}
          {!going && onDelete && <button type="button" disabled={busy} className="btn-ghost" onClick={onDelete} aria-label={tr('Delete: {title}', { title: n.question })} title={tr('Delete')}><Icon name="trash" /></button>}
        </div>
      </div>
      {more && <button type="button" className="text-[12px] text-sky-300 underline-offset-2 hover:underline" aria-expanded={open} aria-label={`${tr('Where it comes from')}: ${n.question}`} onClick={() => setOpen(!open)}>{tr('Where it comes from')}</button>}
      {more && open && <Proof n={n} />}
    </li>
  );
}

function Proof({ n }) {
  const quoted = new Set(n.findings.map((f) => f.url));
  const open = n.open.filter((o) => o !== n.question); // when nothing at all was found, it is the question itself
  const others = n.pages.filter((p) => !quoted.has(p.url));
  return (
    <div className="space-y-3 border-l-2 border-ink-700 pl-3">
      {n.findings.length > 0 && (
        <ul className="space-y-2.5">
          {n.findings.map((f) => (
            <li key={`${f.url}${f.quote}`}>
              <p className="break-words text-slate-300">{f.says}</p>
              <blockquote className="break-words text-slate-500">“{f.quote}” — <Page p={f} /></blockquote>
            </li>
          ))}
        </ul>
      )}
      {open.length > 0 && (
        <div>
          <h4 className="text-slate-200">{tr('What the pages do not say')}</h4>
          <ul className="list-disc pl-4 text-slate-400">{open.map((o) => <li key={o} className="break-words">{o}</li>)}</ul>
        </div>
      )}
      {others.length > 0 && <p className="break-words text-slate-500">{tr('Also read')}: {others.map((p, i) => <span key={p.url ?? p.title}>{i > 0 && ' · '}<Page p={p} /></span>)}</p>}
      {n.unproved > 0 && <p className="text-slate-500">{n.unproved === 1 ? tr('1 statement was left out: no page says it.') : tr('{n} statements were left out: no page says them.', { n: n.unproved })}</p>}
    </div>
  );
}

const Page = ({ p }) => (p.url ? <a className="text-slate-300 underline decoration-ink-600 hover:text-white" href={p.url} target="_blank" rel="noopener noreferrer">{p.title}</a> : <span>{p.title}</span>);

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Overlay from '../fleet/Overlay.jsx';
import { useAgents } from '../fleet/useAgents.js';
import { Resource } from '../Resource.jsx';
import CopyLink from '../CopyLink.jsx';
import Icon from '../Icon.jsx';
import { Ago, dotted, filled } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Blocks from './Blocks.jsx';
import Thresholds from './Thresholds.jsx';
import { FREEDOM, STATUS } from './words.js';

const DECIDED = { open: 'waiting for you', postponed: 'put off', closed: 'you said no', followed: 'done' };

/** Everything behind one manager: what it can be asked, its figures, how it got here, and what became of its advice. */
export default function ManagerDetail({ steps, name, onClose }) {
  const { nameOf } = useAgents();
  const res = useResource(`manager:${name}`, () => api.manager(name), { interval: SAFETY_NET_MS });
  return (
    <Overlay side wide label={name} onClose={onClose}>
      <header className="flex items-center gap-3 border-b border-ink-800 px-4 py-3">
        <h2 className="flex-1 text-lead font-semibold text-white">{name}</h2>
        <CopyLink to={`managers?manager=${encodeURIComponent(name)}`} />
        {steps}
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        <Resource {...res} rows={6}>
          {(d) => (
            <>
              <div className="text-body leading-relaxed">
                <p className="text-slate-300">{say(d.brief.headline)}</p>
                <p className="mt-1 text-slate-500">{tr(FREEDOM[d.freedom].text)}</p>
              </div>
              {d.enabled && <Questions name={name} questions={d.questions} />}
              <Blocks nameOf={nameOf} blocks={d.blocks} />
              {d.thresholds.length > 0 && <Part title={tr('When it raises its voice')}><Thresholds thresholds={d.thresholds} onSaved={res.refetch} /></Part>}
              <Part title={tr('What became of its advice')}>
                {d.advice.length ? (
                  <ul className="divide-y divide-ink-800 text-body">
                    {d.advice.map((a) => (
                      <li key={a.id} className="py-2">
                        <p className="text-slate-300">{say(a.text)}</p>
                        <p className="text-note text-slate-500">
                          {dotted([tr(DECIDED[a.status]), a.by && a.decidedAt && <>{a.by}, <Ago ts={a.decidedAt} /></>, a.reason && `“${a.reason}”`,
                            a.followed > 0 && (a.solved ? tr('it was enough {n} times out of {of}', { n: a.solved, of: a.followed }) : a.endedAt ? null : tr('done {n} times, and still true', { n: a.followed })),
                            a.endedAt ? filled(tr('no longer true since {time}'), { time: <Ago ts={a.endedAt} /> }) : filled(tr('first said {time}'), { time: <Ago ts={a.since} /> })])}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-body text-slate-500">{tr('It has not given any yet.')}</p>}
              </Part>
              <Part title={tr('What it decided')}>
                {d.decisions.length ? (
                  <ol className="max-h-80 space-y-2 overflow-y-auto text-body">
                    {d.decisions.map((x) => (
                      <li key={`${x.ts}${x.agent || ''}`} className="grid gap-x-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
                        <span className="text-note text-slate-500"><Ago ts={x.ts} /></span>
                        <span className="text-slate-300">
                          {x.what ? say(x.what) : x.model ? tr('{agent} now works with {model}', { agent: nameOf(x.agent), model: x.model }) : tr('{agent} is back on the model set in Settings', { agent: nameOf(x.agent) })}
                          {x.times > 1 && <span className="text-slate-500"> · {tr('{n} times', { n: x.times })}</span>}
                          {x.reason && <span className="block text-slate-500">{say(x.reason)}</span>}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-body text-slate-500">{tr('It has not decided anything by itself yet.')}</p>}
              </Part>
              <Part title={tr('How it got here')}>
                <ol className="space-y-2 text-body">
                  {d.history.map((h) => {
                    const s = STATUS[h.status] || STATUS.idle;
                    return <li key={h.id} className="grid gap-x-3 sm:grid-cols-[7rem_minmax(0,1fr)]"><span className="text-note text-slate-500"><Ago ts={h.ts} /><span className={`block ${s.cls}`}>{tr(s.label)}</span></span><span className="text-slate-300">{say(h.headline)}</span></li>;
                  })}
                </ol>
              </Part>
            </>
          )}
        </Resource>
      </div>
    </Overlay>
  );
}

const Part = ({ title, children }) => <section><h3 className="mb-2 text-lead font-medium text-slate-200">{title}</h3>{children}</section>;

/** The answers come from the figures, not from a model: the same question gives the same answer. */
function Questions({ name, questions }) {
  const [asked, setAsked] = useState(null);
  const [answer, setAnswer] = useState(null);
  const ask = async (key) => {
    setAsked(key);
    setAnswer(null);
    try { setAnswer((await api.askManager(name, key)).summary); } catch (e) { setAnswer(e.message); }
  };
  return (
    <Part title={tr('Ask it')}>
      <div className="flex flex-wrap gap-2">
        {questions.map((q) => <button key={q.key} type="button" aria-pressed={asked === q.key} className={`btn-ghost ${asked === q.key ? 'text-white' : ''}`} onClick={() => ask(q.key)}>{say(q.text)}</button>)}
      </div>
      <p role="status" className="mt-2 text-body leading-relaxed text-slate-300 empty:hidden">{asked && (answer === null ? '…' : say(answer))}</p>
    </Part>
  );
}

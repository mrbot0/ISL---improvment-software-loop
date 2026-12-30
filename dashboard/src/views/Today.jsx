import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Advice from '../components/managers/Advice.jsx';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import { Ago, CardHead, PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/** The page for the morning: what happened since yesterday, what is stuck, what comes next. */
export default function Today() {
  const res = useResource('today', api.today, { interval: SAFETY_NET_MS });
  return (
    <div className="page">
      <PageHeader title={tr('Today')} subtitle={tr('What happened since yesterday, what is stuck, and what comes next.')} />
      <Resource {...res} shape="page" rows={8}>
        {(d) => (
          <>
            <Happened h={d.happened} />
            <Stuck s={d.stuck} />
            <Next n={d.next} acting={d.acting} />
          </>
        )}
      </Resource>
    </div>
  );
}

function Happened({ h }) {
  const said = [
    h.landed === 1 ? tr('1 change landed') : h.landed > 1 && tr('{n} changes landed', { n: h.landed }),
    h.lost === 1 ? tr('1 run came to nothing') : h.lost > 1 && tr('{n} runs came to nothing', { n: h.lost }),
    h.done === 1 ? tr('1 entry of the backlog is done') : h.done > 1 && tr('{n} entries of the backlog are done', { n: h.done }),
    h.added === 1 ? tr('1 new entry') : h.added > 1 && tr('{n} new entries', { n: h.added }),
    h.proposals === 1 ? tr('1 new proposal') : h.proposals > 1 && tr('{n} new proposals', { n: h.proposals }),
  ].filter(Boolean);
  return (
    <section className="card">
      <CardHead title={tr('What happened')} level={3} />
      <div className="space-y-3 p-4 text-body leading-relaxed">
        <p className="text-lead text-slate-200">{said.length ? `${said.join(', ')}.` : tr('Nothing in the last 24 hours.')}</p>
        {h.changes.length > 0 && (
          <ul className="space-y-1">
            {h.changes.map((c) => <li key={c.id}><a href="#/iterations" className="text-slate-300 hover:underline">{c.title || tr('Run {id}', { id: c.id })}</a> <span className="text-slate-500"><Ago ts={c.at} /></span></li>)}
          </ul>
        )}
        {h.byManagers.length > 0 && (
          <div>
            <h4 className="stat-label">{tr('Done by the managers')}</h4>
            <ul className="mt-1 space-y-1">{h.byManagers.map((m, i) => <li key={i} className="text-slate-300">{m.by}: {say(m.what)} <span className="text-slate-500"><Ago ts={m.at} /></span></li>)}</ul>
          </div>
        )}
      </div>
    </section>
  );
}

const LEVEL = { urgent: 'text-bad', soon: 'text-warn' };

function Stuck({ s }) {
  const nothing = !s.items.length && !s.advice.length && !s.restartable;
  return (
    <section className={nothing ? 'card-quiet' : 'card-main'}>
      <CardHead title={tr('What is stuck')} level={3} />
      <div className="divide-y divide-ink-800 text-body leading-relaxed">
        {nothing && <p className="p-4 text-slate-500">{tr('Nothing waits for you.')}</p>}
        {s.items.map((i) => (
          <a key={i.id} href={`#/${i.to}`} className="flex items-start gap-2 px-4 py-2.5 hover:bg-ink-800/60">
            <span className={`mt-0.5 ${LEVEL[i.level] || 'text-slate-500'}`}><Icon name={i.level === 'urgent' ? 'alert' : 'clock'} /></span>
            <span className="min-w-0 flex-1 text-slate-300">{i.key ? tr(i.key, i.vars) : say(i.title)}{i.detail && <span className="block break-words text-slate-500">{say(i.detail)}</span>}</span>
            {i.at > 0 && <span className="text-note text-slate-500"><Ago ts={i.at} /></span>}
          </a>
        ))}
        {s.restartable > 0 && <a href="#/runs" className="block px-4 py-2.5 text-slate-300 hover:bg-ink-800/60">{s.restartable === 1 ? tr('1 run that failed can be restarted') : tr('{n} runs that failed can be restarted', { n: s.restartable })}</a>}
        {s.advice.map((a) => (
          <div key={a.id} className="grid gap-x-3 px-4 py-2.5 sm:grid-cols-[7rem_minmax(0,1fr)]"><span className="text-slate-500">{a.manager}</span><Advice advice={a} /></div>
        ))}
      </div>
    </section>
  );
}

function Next({ n, acting }) {
  return (
    <section className="card">
      <CardHead title={tr('What comes next')} level={3} />
      <div className="space-y-3 p-4 text-body leading-relaxed text-slate-300">
        <p>{n.running ? tr('A run is in progress.') : n.looping ? tr('The improvement cycle is on: the next run starts by itself.') : tr('The improvement cycle is off: nothing starts until you turn it on.')}</p>
        {n.first && <p><span className="text-slate-500">{tr('What the Director puts first')}: </span>{say(n.first.headline)}</p>}
        {n.goal.text && <p><span className="text-slate-500">{tr('Objective')}: </span>{n.goal.text}{n.goal.progress && <span className="text-slate-500"> · {tr('{n}% of the way', { n: n.goal.progress.pct })}</span>}</p>}
        {n.queue.length > 0 && (
          <div>
            <h4 className="stat-label">{tr('First in the backlog')}</h4>
            <ol className="mt-1 list-decimal space-y-1 pl-5">{n.queue.map((q) => <li key={q.id}>{q.title}{q.area && <span className="text-slate-500"> · {q.area}</span>}</li>)}</ol>
          </div>
        )}
        {acting.length > 0 && <p className="text-slate-500">{tr('They act by themselves: {names}', { names: acting.join(', ') })}</p>}
      </div>
    </section>
  );
}

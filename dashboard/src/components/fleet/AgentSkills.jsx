import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { say } from '../../serverText.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useAction, useRights } from '../rules/hooks.js';

/** The skills of one agent, in its panel: which it has, one more, one less. What is in each is in the page of the skills. */
export default function AgentSkills({ agent, toast }) {
  const res = useResource('skills', api.skills, { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const mayChange = useRights().can('agents.write');
  const [adding, setAdding] = useState('');
  const give = (skill, yes) => act(() => api.updateSkill(skill, { agents: { [agent.id]: yes } }), tr('Saved')).then(() => { setAdding(''); invalidateResource('skills'); });
  return (
    <Resource {...res} rows={2}>
      {(d) => {
        const of = (s) => s.agents.find((a) => a.id === agent.id);
        const mine = d.skills.filter(of);
        const others = d.skills.filter((s) => s.on && !of(s)).sort((a, b) => a.title.localeCompare(b.title));
        const full = (d.agents.find((a) => a.id === agent.id)?.skills ?? 0) >= d.most;
        return (
          <>
            {!mine.length && <p className="text-[12px] text-slate-500">{tr('It has no skill to open: it works with its instructions alone.')}</p>}
            <ul className="flex flex-wrap gap-1.5 text-[12px]" aria-label={tr('Skills')}>
              {mine.map((s) => (
                <li key={s.name} className="flex items-center gap-1 rounded-lg border border-ink-800 py-0.5 pl-2.5 pr-1" title={say(s.about)}>
                  <span className="text-slate-300">{s.title}</span>
                  {of(s).inside ? <span className="pr-1.5 text-[11px] text-slate-500">{tr('in its instructions')}</span>
                    : !mayChange ? <span className="pr-1.5" /> : <button type="button" disabled={busy} className="btn-ghost px-1.5 py-0.5" onClick={() => give(s.name, false)} aria-label={tr('Take away: {title}', { title: s.title })} title={tr('Take it away')}><Icon name="x" /></button>}
                </li>
              ))}
            </ul>
            {!mayChange ? null : full ? <p className="text-[11px] text-slate-500">{tr('It has {n} already: with more it would not choose well.', { n: d.most })}</p> : (
              <span className="flex gap-2">
                <select className="input py-1.5 text-[12px]" aria-label={tr('Give it a skill')} value={adding} onChange={(e) => setAdding(e.target.value)}>
                  <option value="">{tr('Give it a skill')}…</option>
                  {others.map((s) => <option key={s.name} value={s.name}>{s.title}</option>)}
                </select>
                <button type="button" className="btn-ghost shrink-0" disabled={busy || !adding} onClick={() => give(adding, true)}><Icon name="plus" /> {tr('Give')}</button>
              </span>
            )}
          </>
        );
      }}
    </Resource>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import CopyLink from '../CopyLink.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Ago, dotted, filled } from '../ui.jsx';
import Overlay from './Overlay.jsx';
import { fromWhere } from './skillWords.js';
import Switch from './Switch.jsx';
import { TRADES } from './trades.js';
import { plain } from '../../words.js';

/** One skill: what an agent reads when it opens it, and who has it. `onGive(agent, wanted)` and the rest are missing for who may only look. */
export default function SkillPanel({ steps, skill, agents, most, busy, onClose, onSwitch, onGive, onEdit, onDelete }) {
  const mine = skill.from === 'here' || skill.from === 'folder';
  return (
    <Overlay side wide label={skill.title} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <span className="mt-0.5 text-info"><Icon name="book" size="big" /></span>
        <div className="min-w-0 flex-1 text-body leading-relaxed text-slate-400">
          <h2 className="break-words text-lead font-semibold text-white">{skill.title}</h2>
          <p>{say(skill.about)}</p>
          <p className="mt-1 text-note text-slate-500">
            {dotted([fromWhere(skill), skill.by, skill.updatedAt && <Ago ts={skill.updatedAt} />, opened(skill)])}
          </p>
          {skill.from === 'folder' && <p className="break-all font-mono text-note text-slate-500">{skill.source}</p>}
        </div>
        <CopyLink to={`skills?skill=${encodeURIComponent(skill.name)}`} />
        {steps}
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 divide-y divide-ink-800 overflow-y-auto text-body text-slate-400">
        {onSwitch && (
          <section className="flex flex-wrap items-center gap-3 px-5 py-4">
            <Switch checked={skill.on} disabled={busy} label={tr('The agents can open it')} onChange={onSwitch} />
            <span className="flex-1">{skill.on ? tr('The agents can open it') : tr('Switched off: nobody can open it')}</span>
            {mine && <button type="button" className="btn-ghost" disabled={busy} onClick={onEdit}><Icon name="edit" /> {tr('Change it')}</button>}
            {mine && <button type="button" className="btn-ghost text-bad" disabled={busy} onClick={onDelete}><Icon name="trash" /> {tr('Delete the skill')}</button>}
          </section>
        )}
        <WhoHasIt skill={skill} agents={agents} most={most} busy={busy} onGive={skill.on ? onGive : null} />
        <Text skill={skill} />
      </div>
    </Overlay>
  );
}

export const opened = (s) => (!s.opened ? tr('never opened yet') : s.opened.times === 1 ? filled(tr('opened once, {when}'), { when: <Ago ts={s.opened.at} /> }) : filled(tr('opened {n} times, the last {when}'), { n: s.opened.times, when: <Ago ts={s.opened.at} /> }));

function WhoHasIt({ skill, agents, most, busy, onGive }) {
  const [text, setText] = useState('');
  const has = new Map(skill.agents.map((a) => [a.id, a]));
  const holders = agents.filter((a) => has.has(a.id));
  const words = plain(text).split(/\s+/).filter(Boolean);
  const others = words.length ? agents.filter((a) => !has.has(a.id) && words.every((w) => plain(`${a.name} ${a.id}`).includes(w))) : [];
  const inside = holders.filter((a) => has.get(a.id).inside);
  const reads = holders.some((a) => has.get(a.id).given && a.role !== 'writes');
  return (
    <section className="space-y-3 px-5 py-4">
      <h3 className="font-medium text-slate-200">{tr('Who has it')} <span className="tabular-nums text-slate-500">({holders.length})</span></h3>
      {!holders.length && <p className="text-slate-500">{tr('Nobody yet: until an agent has it, it is never read.')}</p>}
      {holders.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={tr('Who has it')}>
          {holders.map((a) => (
            <li key={a.id} className="flex items-center gap-1 rounded-lg border border-ink-800 py-0.5 pl-2.5 pr-1">
              <span className={a.enabled ? 'text-slate-200' : 'text-slate-500'}>{a.name}</span>
              {has.get(a.id).inside ? <span className="pr-1.5 text-note text-slate-500">{tr('in its instructions')}</span>
                : onGive ? <button type="button" disabled={busy} className="btn-ghost px-1.5 py-0.5" onClick={() => onGive(a, false)} aria-label={tr('Take it away from {name}', { name: a.name })} title={tr('Take it away')}><Icon name="x" /></button> : <span className="pr-1.5" />}
            </li>
          ))}
        </ul>
      )}
      {inside.length > 0 && <p className="text-note leading-relaxed text-slate-500">{tr('Where it is in the instructions, the agent always has it in front of it: to take it away, change the instructions of the agent.')}</p>}
      {reads && <p className="text-note leading-relaxed text-slate-500">{tr('Who judges, advises or looks online cannot open anything while it reads: it gets the beginning of the skills it was given, together with its instructions.')}</p>}
      {onGive && (
        <div className="space-y-2">
          <input type="search" className="input py-1.5" value={text} onChange={(e) => setText(e.target.value)} aria-label={tr('Give it to another agent')} placeholder={tr('Give it to another agent: write its name')} />
          {words.length > 0 && !others.length && <p role="status" className="text-slate-500">{tr('No other agent has this name.')}</p>}
          {others.length > 0 && (
            <ul className="max-h-56 divide-y divide-ink-800 overflow-y-auto rounded-lg border border-ink-800" aria-label={tr('Agents that do not have it')}>
              {others.slice(0, 30).map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-slate-300">{a.name} <span className="text-note text-slate-500">{tr((TRADES[a.role] ?? TRADES.writes).one)}</span></span>
                  {a.skills >= most ? <span className="text-note text-slate-500">{tr('it has {n} already', { n: a.skills })}</span>
                    : <button type="button" className="btn-ghost" disabled={busy} onClick={() => onGive(a, true)} aria-label={tr('Give it to {name}', { name: a.name })}><Icon name="plus" /> {tr('Give')}</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Text({ skill }) {
  const [page, setPage] = useState('');
  const name = page ? `${skill.name}/${page}` : skill.name;
  const res = useResource(`skill-text:${name}:${skill.updatedAt ?? ''}`, () => api.skillText(name));
  return (
    <section className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex-1 font-medium text-slate-200">{tr('What the agent reads')}</h3>
        {skill.pages.length > 0 && (
          <select className="input w-auto py-1" aria-label={tr('Page')} value={page} onChange={(e) => setPage(e.target.value)}>
            <option value="">{tr('The skill')}</option>
            {skill.pages.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
      </div>
      <Resource {...res} rows={6}>
        {(d) => <pre tabIndex={0} aria-label={tr('What the agent reads')} className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-ink-800 px-3 py-2 font-mono text-note leading-relaxed text-slate-300">{d.text}</pre>}
      </Resource>
    </section>
  );
}

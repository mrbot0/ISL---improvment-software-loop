import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import ImportSkills from '../components/fleet/ImportSkills.jsx';
import SkillForm from '../components/fleet/SkillForm.jsx';
import SkillPanel, { opened } from '../components/fleet/SkillPanel.jsx';
import Steps from '../components/Steps.jsx';
import { GROUPS, fromWhere, groupOf, pickSkills } from '../components/fleet/skillWords.js';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import { useAction, useRights } from '../components/rules/hooks.js';
import Chips from '../components/runs/Chips.jsx';
import { Empty, PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { useOpened } from '../opened.js';
import { say } from '../serverText.js';

/** What the agents can open while they work: all the skills there are, who has each one, and the ones written here. */
export default function Skills({ isAdmin, toast }) {
  const res = useResource('skills', api.skills, { interval: SAFETY_NET_MS });
  const { can } = useRights();
  const mayChange = can('agents.write');
  const [wanted, setWanted] = useState({ text: '', group: 'all', agent: '' });
  const [openName, setOpenName] = useOpened('skill');
  const [doing, setDoing] = useState(null); // 'write' | 'change' | 'import'
  const [busy, act] = useAction(toast);
  const want = (p) => setWanted((w) => ({ ...w, ...p }));
  const change = (request, done, undo) => act(request, done, undo).then((a) => { if (a) invalidateResource('skills'); return a; });

  const save = async (body) => {
    const made = doing === 'change' ? await change(() => api.updateSkill(openName, body), tr('Saved')) : await change(() => api.createSkill(body), tr('The skill is here: now give it to an agent'));
    if (!made) return;
    setDoing(null);
    setOpenName(made.name);
  };
  const remove = (s) => change(() => api.deleteSkill(s.name), tr('Deleted: "{title}"', { title: s.title }), (a) => (a.undo ? () => api.undo(a.undo).then(() => invalidateResource('skills')) : null))
    .then((a) => { if (a) setOpenName(null); });

  return (
    <div className="page">
      <PageHeader title={tr('Skills')} subtitle={tr('What an agent can open while it works, when what it already knows is not enough. Each one reads a line about its skills, and opens the one it needs.')}>
        {isAdmin && mayChange && <button type="button" className="btn-ghost" onClick={() => setDoing('import')}><Icon name="folder" /> {tr('Skills from a folder')}</button>}
        {mayChange && <button type="button" className="btn-primary" data-key="n" onClick={() => setDoing('write')}><Icon name="plus" /> {tr('New skill')}</button>}
      </PageHeader>
      <Resource {...res} shape="page" rows={6}>
        {(d) => {
          const shown = pickSkills(d.skills, wanted);
          const open = d.skills.find((s) => s.name === openName);
          const count = (g) => d.skills.filter((s) => groupOf(s) === g).length;
          return (
            <>
              <div className="flex flex-wrap items-center gap-3 text-body" role="search">
                <input type="search" value={wanted.text} onChange={(e) => want({ text: e.target.value })} aria-label={tr('Find a skill')} placeholder={tr('Find a skill')} className="input w-56 py-1 text-body" />
                <select className="input w-auto max-w-full py-1 text-body" aria-label={tr('Who has it')} value={wanted.agent} onChange={(e) => want({ agent: e.target.value })}>
                  <option value="">{tr('Of every agent')}</option>
                  {d.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <span role="status" className="text-slate-500">{shown.length < d.skills.length ? tr('{n} of {m} shown', { n: shown.length, m: d.skills.length }) : ''}</span>
              </div>
              <Chips
                label={tr('When they are useful')} value={wanted.group} onChange={(group) => want({ group })}
                options={[{ id: 'all', label: tr('All'), count: d.skills.length }, { id: 'mine', label: tr('Of this project'), count: count('mine') }, ...Object.entries(GROUPS).map(([id, label]) => ({ id, label: tr(label), count: count(id) }))]}
              />
              <section className="card">
                {!shown.length && (wanted.group === 'mine' && !count('mine')
                  ? <Empty icon="book" title={tr('No skill of this project yet')} hint={tr('Write how something is done here once, and give it to the agents that need it: they will open it when their work is about that.')} />
                  : <Empty icon="search" title={tr('No skill like this')} hint={tr('Try with fewer words, or with all the kinds.')} />)}
                <ul className="divide-y divide-ink-800" aria-label={tr('Skills')}>
                  {shown.map((s) => <Row key={s.name} s={s} agents={d.agents} onOpen={() => setOpenName(s.name)} />)}
                </ul>
              </section>
              {open && !doing && (
                <SkillPanel
                  key={open.name} steps={<Steps ids={shown.map((s) => s.name)} current={open.name} onGo={setOpenName} />} skill={open} agents={d.agents} most={d.most} busy={busy} onClose={() => setOpenName(null)}
                  onSwitch={mayChange ? (on) => change(() => api.updateSkill(open.name, { on }), on ? tr('The agents can open it') : tr('Switched off: nobody can open it')) : null}
                  onGive={mayChange ? (a, yes) => change(() => api.updateSkill(open.name, { agents: { [a.id]: yes } }), yes ? tr('{name} has it now', { name: a.name }) : tr('{name} does not have it any more', { name: a.name })) : null}
                  onEdit={() => setDoing('change')} onDelete={() => remove(open)}
                />
              )}
              {(doing === 'write' || (doing === 'change' && open)) && <SkillForm key={doing} skill={doing === 'change' ? open : null} longest={d.longest} busy={busy} onSave={save} onClose={() => setDoing(null)} />}
            </>
          );
        }}
      </Resource>
      {doing === 'import' && <ImportSkills toast={toast} onClose={() => setDoing(null)} onDone={() => { setDoing(null); want({ group: 'mine' }); invalidateResource('skills'); }} />}
    </div>
  );
}

const FEW = 4;
function Row({ s, agents, onOpen }) {
  const who = s.agents.map((h) => agents.find((a) => a.id === h.id)?.name).filter(Boolean);
  return (
    <li className="relative flex items-start gap-3 px-4 py-3 text-body leading-relaxed hover:bg-ink-800/30">
      <span className={`mt-0.5 ${s.on ? 'text-info' : 'text-slate-600'}`}><Icon name="book" /></span>
      <div className="min-w-0 flex-1">
        <h3 className="text-lead font-medium">
          <button type="button" className={`text-left after:absolute after:inset-0 after:content-[''] ${s.on ? 'text-slate-200' : 'text-slate-500'}`} onClick={onOpen}>{s.title}</button>
        </h3>
        <p className="break-words text-slate-400">{say(s.about)}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-note text-slate-500">
          {!s.on && <span className="text-warn">{tr('off for everybody')}</span>}
          <span>{!who.length ? tr('nobody has it') : who.length > FEW ? tr('{names} and {n} more', { names: who.slice(0, FEW - 1).join(', '), n: who.length - FEW + 1 }) : who.join(', ')}</span>
          {s.from !== 'isl' && <span>{fromWhere(s)}</span>}
          {s.pages.length > 0 && <span>{s.pages.length === 1 ? tr('with 1 page') : tr('with {n} pages', { n: s.pages.length })}</span>}
          {s.opened && <span>{opened(s)}</span>}
        </p>
      </div>
    </li>
  );
}

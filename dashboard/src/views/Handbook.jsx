import { useDeferredValue, useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { useOpened } from '../opened.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import HandbookPage, { howUsed } from '../components/fleet/HandbookPage.jsx';
import Steps from '../components/Steps.jsx';
import { flat } from '../components/fleet/trades.js';
import { useAgents } from '../components/fleet/useAgents.js';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import { useAction, useRights } from '../components/rules/hooks.js';
import Chips from '../components/runs/Chips.jsx';
import { Empty, PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

const AMOUNTS = { none: 'Nothing: they open it by themselves', little: 'A little', usual: 'The usual amount', much: 'A lot' };
const SHELVES = { languages: 'Programming languages', frameworks: 'Frameworks, databases and platforms', security: 'Security', craft: 'The trades' };
const GROUPS = {
  injection: 'What comes in and is taken for an order', access: 'Who may do what', identity: 'Who somebody is', crypto: 'Secrets and cryptography', browser: 'In the browser',
  files: 'Files, addresses and formats', logic: 'Rules, races and limits', platform: 'Servers, clouds and pipelines', supply: 'What comes from others', memory: 'Memory',
  data: 'Personal data and traces', ai: 'Programs with a model inside', method: 'How to look',
};

/** What the agents know about languages, frameworks, security and their trade: to read it, and to say how much of it they start with. */
export default function Handbook({ toast }) {
  const res = useResource('handbook', api.handbook, { interval: SAFETY_NET_MS });
  const { nameOf } = useAgents();
  const { can } = useRights();
  const [shelf, setShelf] = useState(null); // until somebody chooses one
  const [text, setText] = useState('');
  const [opened, openPage] = useOpened('page');
  const [section, setSection] = useState(null); // the one a search found
  const setOpen = (o) => { setSection(o?.section ?? null); openPage(o?.page ?? null); };
  const [busy, act] = useAction(toast);
  const words = useDeferredValue(text.trim());
  const choose = (inFront) => act(() => api.setHandbook({ inFront }), tr('Saved')).then((a) => { if (a) invalidateResource('handbook'); });

  return (
    <div className="page">
      <PageHeader title={tr('Handbook')} subtitle={tr('What the agents know about languages, security and their trade. The parts that fit the work go in front of them when they start; the rest they can open while they work. It is written in English, the language the models read best.')} />
      <Resource {...res} shape="page" rows={8}>
        {(d) => {
          const here = d.pages.filter((p) => p.here);
          const on = shelf ?? (here.length > 2 ? 'here' : 'all');
          const of = (id) => d.pages.filter((p) => p.shelf === id);
          const page = opened && d.pages.find((p) => p.id === opened);
          // In the order they are on the shelves. What a search found is a place in a page, and has no page after it.
          const inOrder = words ? [] : on === 'here' ? here : on === 'security' ? d.groups.flatMap((g) => of('security').filter((p) => p.group === g.id)) : on === 'all' ? d.shelves.flatMap((s) => of(s.id)) : of(on);
          return (
            <>
              <div className="flex flex-wrap items-center gap-3 text-body">
                <div role="search"><input type="search" value={text} onChange={(e) => setText(e.target.value)} aria-label={tr('Look in the handbook')} placeholder={tr('Look in the handbook')} className="input w-64 py-1 text-body" /></div>
                <label className="flex flex-wrap items-center gap-2 text-slate-400 sm:ml-auto">
                  {tr('What they read before they start')}
                  <select className="input w-auto py-1 text-body" value={d.inFront} disabled={busy || !can('agents.write')} onChange={(e) => choose(e.target.value)} title={tr('More of it leaves less room for the code, on a model that reads little at once.')}>
                    {d.amounts.map((a) => <option key={a} value={a}>{tr(AMOUNTS[a])}</option>)}
                  </select>
                </label>
              </div>
              {words ? <Found words={words} pages={d.pages} onOpen={setOpen} /> : (
                <>
                  <Chips
                    label={tr('Shelf')} value={on} onChange={setShelf}
                    options={[...(here.length ? [{ id: 'here', label: tr('Used by this project'), count: here.length }] : []), ...d.shelves.map((s) => ({ id: s.id, label: tr(SHELVES[s.id]), count: of(s.id).length })), { id: 'all', label: tr('All'), count: d.pages.length }]}
                  />
                  {on === 'security'
                    ? d.groups.map((g) => <Shelf key={g.id} title={tr(GROUPS[g.id])} pages={of('security').filter((p) => p.group === g.id)} nameOf={nameOf} onOpen={setOpen} />)
                    : on === 'all'
                      ? d.shelves.map((s) => <Shelf key={s.id} title={tr(SHELVES[s.id])} pages={of(s.id)} nameOf={nameOf} onOpen={setOpen} />)
                      : <Shelf title={on === 'here' ? tr('Used by this project') : tr(SHELVES[on])} pages={on === 'here' ? here : of(on)} nameOf={nameOf} onOpen={setOpen} />}
                </>
              )}
              {page && <HandbookPage key={page.id} steps={<Steps ids={inOrder.map((p) => p.id)} current={page.id} onGo={(id) => setOpen({ page: id })} />} page={page} section={section} nameOf={nameOf} onClose={() => setOpen(null)} />}
            </>
          );
        }}
      </Resource>
    </div>
  );
}

function Shelf({ title, pages, nameOf, onOpen }) {
  if (!pages.length) return null;
  return (
    <section className="card" aria-label={title}>
      <h2 className="border-b border-ink-800 px-4 py-2.5 text-body font-medium text-slate-300">{title} <span className="tabular-nums text-slate-500">({pages.length})</span></h2>
      <ul className="grid sm:grid-cols-2">
        {pages.map((p) => (
          <li key={p.id} className="relative flex items-start gap-3 border-b border-ink-800/60 px-4 py-3 text-body leading-relaxed hover:bg-ink-800/30">
            <span className="mt-0.5 text-info"><Icon name={p.shelf === 'security' ? 'shield' : 'book'} /></span>
            <div className="min-w-0 flex-1">
              <h3 className="text-lead font-medium"><button type="button" className="text-left text-slate-200 after:absolute after:inset-0 after:content-['']" onClick={() => onOpen({ page: p.id })}>{p.title}</button></h3>
              <p className="break-words text-slate-400" lang="en">{p.about}</p>
              {p.used && <p className="mt-0.5 text-note text-slate-500">{howUsed(p.used, nameOf)}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The same search the agents have: what somebody reads here is what they would find. */
function Found({ words, onOpen }) {
  const res = useResource(`handbook-search:${flat(words)}`, () => api.searchHandbook(words));
  return (
    <Resource {...res} rows={5}>
      {(d) => (d.found.length === 0 ? <section className="card"><Empty icon="search" title={tr('The handbook says nothing about this')} hint={tr('Try with other words, in English: the pages are written in English.')} /></section> : (
        <section className="card" aria-label={tr('Found')}>
          <ul className="divide-y divide-ink-800">
            {d.found.map((f) => (
              <li key={`${f.page}/${f.section}`} className="relative px-4 py-2.5 text-body hover:bg-ink-800/30">
                <button type="button" className="text-left text-slate-200 after:absolute after:inset-0 after:content-['']" onClick={() => onOpen({ page: f.page, section: f.section })}>{f.pageTitle}: <span className="text-slate-400">{f.title}</span></button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Resource>
  );
}

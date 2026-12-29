import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useFocusTrap } from '../useFocusTrap.js';
import { t as tr } from '../i18n.js';
import { ABSORBED_LABELS, MERGED_ROUTES } from '../merged.js';
import { pageOf } from '../pages.js';
import { placesOf } from '../places.js';
import { say } from '../serverText.js';
import { targetOf } from './runs/noticeTarget.js';
import { ago } from './ui.jsx';
import Icon from './Icon.jsx';

const KIND = {
  recent: { icon: 'clock', label: 'Where you were' },
  view: { icon: 'right', label: 'Pages' },
  action: { icon: 'bolt', label: 'Actions' },
  setting: { icon: 'sliders', label: 'Settings' },
  proposal: { icon: 'proposal', label: 'Proposals' },
  iteration: { icon: 'runs', label: 'Runs' },
  code: { icon: 'file', label: 'Code' },
  lesson: { icon: 'memory', label: 'Lessons' },
  change: { icon: 'branch', label: 'Landed changes' },
  backlog: { icon: 'list', label: 'Backlog' },
  notification: { icon: 'bell', label: 'Notifications' },
  log: { icon: 'terminal', label: 'Logs' },
  record: { icon: 'scale', label: 'Record' },
};
const MAX_SHOWN = 60;
const RECENT_SHOWN = 5;
const SETTINGS_SHOWN = 12;
const NONE = [];

/**
 * Ctrl/Cmd-K: go to any page, run an action, find a run or a proposal, and search the knowledge index
 * (the project's files and symbols, the fleet's lessons, past changes) from anywhere.
 *
 * `tabs` names the tabs this user can open; without it, every tab that is not a page of its own. `recent` are the last
 * places, as addresses, and `settings` what can be set (`settingsIndex.js`): a setting opens at its own field.
 */
export default function CommandPalette({ open, onClose, nav, tabs = ABSORBED_LABELS, actions, data, recent = NONE, settings = NONE, onNavigate, onOpenProposal }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [knowledge, setKnowledge] = useState(null);
  const [records, setRecords] = useState([]);
  const [searching, setSearching] = useState(false);
  const trapRef = useFocusTrap(open, onClose);
  const listRef = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    setQ('');
    setActive(0);
    setKnowledge(null);
    setRecords([]);
  }, [open]);

  // The words themselves, in everything ISL wrote down: quick, so it does not wait for the search in the code.
  useEffect(() => {
    if (!open || q.trim().length < 2) { setRecords([]); return undefined; }
    let current = true;
    const timer = setTimeout(async () => {
      const found = await api.search(q.trim()).catch(() => null);
      if (current) setRecords(found?.results || []);
    }, 150);
    return () => { current = false; clearTimeout(timer); };
  }, [q, open]);

  // The codebase is far larger than the local lists, so "where is X handled?" is asked to the server.
  useEffect(() => {
    if (!open || q.trim().length < 3) { setKnowledge(null); setSearching(false); return undefined; }
    let current = true; // an answer to an earlier query must not replace the one for this one
    const timer = setTimeout(async () => {
      setSearching(true);
      const found = await api.knowledge(q.trim()).catch(() => null);
      if (!current) return;
      setKnowledge(found);
      setSearching(false);
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [q, open]);

  const items = useMemo(() => {
    const query = q.trim().toLowerCase();
    /*
     * `keywords` holds the route id and the English name beside the translated label: the query is often
     * what the page was called when the person learned it — "telemetry" reads "Cost & tokens" today.
     */
    const list = [
      ...nav.map((n) => ({ kind: 'view', icon: n.icon, label: tr(n.label), keywords: `${n.id} ${n.label}`, run: () => onNavigate(n.id) })),
      ...Object.entries(tabs).map(([tab, label]) => {
        const host = pageOf(tab);
        return { kind: 'view', icon: host?.tabs.find((x) => x.id === tab)?.icon, label: tr(label), keywords: `${tab} ${label}`, hint: host ? tr(host.label) : MERGED_ROUTES[tab]?.page, run: () => onNavigate(tab) };
      }),
      ...actions.map((a) => ({ kind: 'action', label: a.label, hint: a.hint, run: a.run })),
    ];
    if (!query) {
      const lately = recent.map((to) => ({ to, steps: placesOf(to, (tab) => nav.find((p) => p.tabs?.some((x) => x.id === tab))) })).filter((r) => r.steps.length).slice(0, RECENT_SHOWN);
      return [...lately.map(({ to, steps }) => ({ kind: 'recent', icon: steps.at(-1).icon, label: said(steps.at(-1).label), hint: steps.slice(0, -1).map((s) => tr(s.label)).join(' › '), run: () => onNavigate(to) })), ...list];
    }

    for (const p of data.proposals || []) list.push({ kind: 'proposal', key: `proposal:${p.id}`, label: `#${p.id} ${p.title}`, run: () => (onOpenProposal ? onOpenProposal(p.id) : onNavigate('proposals')) });
    for (const it of data.iterations || []) {
      if (it.planTitle) list.push({ kind: 'iteration', key: `run:${it.id}`, label: `#${it.id} ${it.planTitle}`, hint: it.scores?.total != null ? String(it.scores.total) : undefined, run: () => onNavigate(`iterations/${it.id}`) });
    }

    // Ranked by the visible label, matched on the label plus its keywords.
    const rank = (it) => {
      const label = it.label.toLowerCase();
      // The beginning of a word is worth more than the middle of one: "mail" is the mail server before "e-mailed".
      const word = ` ${label}`.indexOf(` ${query}`);
      if (word !== -1) return word;
      const at = label.indexOf(query);
      if (at !== -1) return 100 + at;
      const all = `${label} ${(it.keywords || '').toLowerCase()}`;
      if (all.includes(query)) return 500;
      return ['view', 'action'].includes(it.kind) && fuzzy(all, query) ? 900 : null;
    };
    // A setting comes after a page of the same name: a name that short is mostly the page.
    const asked = query.length < 2 ? [] : settings.map((s) => {
      const item = { kind: 'setting', label: tr(s.words), hint: s.where.map((w) => tr(w)).join(' › '), keywords: s.words, run: () => onNavigate(s.to) };
      const all = `${item.label} ${s.words}`.toLowerCase();
      const every = query.split(/\s+/).every((w) => all.includes(w));
      const r = rank(item) ?? (every ? 300 : null);
      return r === null ? null : { it: item, r: r + 0.5 };
    }).filter(Boolean).sort((a, b) => a.r - b.r).slice(0, SETTINGS_SHOWN);
    const local = [...asked, ...list.map((it) => ({ it, r: rank(it) })).filter((x) => x.r !== null)].sort((a, b) => a.r - b.r).map((x) => x.it);

    // Last: these answer "where is this in the code?", not "take me there".
    const found = (knowledge?.results || []).slice(0, 8).map((r) => (
      r.kind === 'memory' ? { kind: 'lesson', label: r.title, hint: r.snippet, run: () => onNavigate('memory') }
        : r.kind === 'change' ? { kind: 'change', label: r.title, hint: r.sha, run: () => onNavigate('summary') }
          : { kind: 'code', label: r.title, hint: r.symbol ? `${r.symbol} · ${r.line}` : r.symbols?.slice(0, 4).join(' · '), run: () => onNavigate('explorer') }));
    // What the page already had is not shown twice.
    const there = new Set(local.map((it) => it.key).filter(Boolean));
    const written = records.map((r) => recordItem(r, onNavigate, onOpenProposal)).filter((it) => !there.has(it.key));
    return [...local, ...written, ...found].slice(0, MAX_SHOWN);
  }, [q, nav, tabs, actions, data, recent, settings, onNavigate, onOpenProposal, knowledge, records]);

  const at = Math.min(active, Math.max(0, items.length - 1));
  useEffect(() => { listRef.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' }); }, [at, items]);

  if (!open) return null;

  const choose = (it) => {
    if (!it) return;
    onClose();
    it.run();
  };
  const onKeyDown = (e) => {
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (move !== undefined && items.length) { e.preventDefault(); setActive((move + items.length) % items.length); } else if (e.key === 'Enter') { e.preventDefault(); choose(items[at]); }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 px-3 pt-[12vh] backdrop-blur-sm" onClick={onClose} ref={trapRef} role="dialog" aria-modal="true" aria-label={tr('Search or run…')} tabIndex={-1}>
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-ink-700 bg-ink-900" style={{ boxShadow: 'var(--elev-3)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-ink-800 px-4 text-slate-500">
          <Icon name="search" />
          <input
            data-autofocus
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={items.length ? `${id}-${at}` : undefined}
            aria-label={tr('Search or run…')}
            value={q}
            onChange={(e) => { setQ(e.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
            placeholder={tr('A page, a setting, an action, or anything in the code…')}
            className="w-full bg-transparent py-3.5 text-lead text-slate-200 placeholder:text-slate-500 focus:outline-none"
          />
        </div>
        <ul ref={listRef} id={`${id}-list`} role="listbox" aria-label={tr('Results')} className="max-h-[50vh] overflow-auto p-1.5">
          {items.map((it, i) => (
            <Fragment key={`${it.kind}-${it.label}-${i}`}>
            {/* Only before something is typed: afterwards the best answer comes first, whatever it is. */}
            {!q.trim() && it.kind !== items[i - 1]?.kind && <li role="presentation" aria-hidden="true" className="px-2.5 pb-1 pt-2 text-note font-medium text-slate-500">{tr(KIND[it.kind].label)}</li>}
            <li
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              data-active={i === at ? '' : undefined}
              onMouseMove={() => i !== at && setActive(i)}
              onClick={() => choose(it)}
              className={`flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-lead ${i === at ? 'bg-ink-800 text-white' : 'text-slate-300'}`}
            >
              <span className="text-slate-500" title={tr(KIND[it.kind].label)}><Icon name={it.icon || KIND[it.kind].icon} /></span>
              <span className="min-w-0 flex-1 truncate">{it.label}</span>
              {it.hint && <span className="max-w-[45%] truncate text-note text-slate-500">{it.hint}</span>}
            </li>
            </Fragment>
          ))}
        </ul>
        {!items.length && <p className="px-4 pb-6 pt-4 text-center text-body text-slate-500">{searching ? tr('Searching the codebase…') : tr('Nothing matches')}</p>}
        <div className="flex items-center gap-3 border-t border-ink-800 px-4 py-2 text-note text-slate-500" role="status">
          <span><kbd>↑↓</kbd> {tr('move')}</span>
          <span><kbd>↵</kbd> {tr('open')}</span>
          <span><kbd>Esc</kbd> {tr('close')}</span>
          <span className="flex-1 text-right">{searching ? tr('Searching the codebase…') : knowledge?.stats ? tr('{n} documents indexed', { n: knowledge.stats.documents }) : ''}</span>
        </div>
      </div>
    </div>
  );
}

/** Where each thing found is opened: at the thing itself, not at the page that lists it. */
function recordItem(r, onNavigate, onOpenProposal) {
  const item = { key: `${r.kind}:${r.id}`, hint: ago(r.at) };
  const find = (page, more = '') => () => onNavigate(`${page}?${more}find=${encodeURIComponent(r.title.slice(0, 80))}`);
  switch (r.kind) {
    case 'run': return { ...item, kind: 'iteration', label: `#${r.id} ${r.title || tr('no plan')}`, run: () => onNavigate(`iterations/${r.id}`) };
    case 'proposal': return { ...item, kind: 'proposal', label: `#${r.id} ${r.title}`, run: () => (onOpenProposal ? onOpenProposal(r.id) : onNavigate('proposals')) };
    case 'backlog': return { ...item, kind: 'backlog', label: r.title, run: find('backlog', `status=${r.status}&`) };
    case 'notification': return { ...item, kind: 'notification', label: say(r.title), run: () => onNavigate(targetOf({ link: r.link, kind: r.about }) || 'notifications') };
    case 'log': return { ...item, kind: 'log', label: r.title, hint: `${r.source} · ${ago(r.at)}`, run: find('logs') };
    default: return { ...item, kind: 'record', label: [r.title, r.target].filter(Boolean).join(' · '), hint: `${r.actor || ''} · ${ago(r.at)}`, run: () => onNavigate('governance?show=record') };
  }
}

/** `#206` is the same in every language. */
const said = (label) => (label.startsWith('#') ? label : tr(label));

function fuzzy(str, q) {
  let i = 0;
  for (const c of str) if (c === q[i]) i++;
  return i === q.length;
}

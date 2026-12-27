import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Older, { joined, pagesOf } from '../components/Older.jsx';
import Icon from '../components/Icon.jsx';
import { Spinner } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { fileName, saveFile } from '../components/saving.js';
import { getLocale, t as tr } from '../i18n.js';

const ORDER = { debug: 0, info: 1, warn: 2, error: 3 };
const LEVELS = Object.keys(ORDER);
const LEVEL_CLS = { debug: 'text-slate-500', info: 'text-sky-300', warn: 'text-amber-300', error: 'text-rose-300' };
const LEVEL_NAME = { debug: 'Detail', info: 'Info', warn: 'Warning', error: 'Error' };
/** Each choice shows its level and everything more serious. */
const SHOW = [
  { from: 0, label: 'Everything' },
  { from: 1, label: 'Without the details' },
  { from: 2, label: 'Warnings and errors' },
  { from: 3, label: 'Errors only' },
];

const clock = (ts) => {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(getLocale(), { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 });
};

/** The log of the server, as it is written. */
export default function Logs({ logs: live = [] }) {
  const toast = useToast();
  const [from, setFrom] = useFilter('level', 0);
  const [source, setSource] = useFilter('source');
  const [query, setQuery] = useFilter('find');
  const [run, setRun] = useFilter('run', 0);
  const [follow, setFollow] = useState(true);
  const scroller = useRef(null);

  // The lines written before this page was opened, asked for with what is being looked for: another search starts again.
  const looking = `${from}:${source}:${run}:${query.trim()}`;
  const [asked, setAsked] = useState({ looking: null, pages: 0 });
  // The lines of one run are rarely among the last ones, so they are asked for.
  const pages = asked.looking === looking ? asked.pages : run ? 1 : 0;
  const ask = async (limit, before) => {
    const text = query.trim();
    return [...await api.logs({ limit, ...(from && { level: LEVELS[from] }), ...(source && { source }), ...(run && { run }), ...(text && { text }), ...(before && { before }) })].reverse();
  };
  const past = useResource(`logs:${looking}:${pages}`, () => pagesOf(ask, pages, 300), { enabled: pages > 0, interval: SAFETY_NET_MS, keep: true });
  const logs = useMemo(() => (past.data ? joined(live, past.data.rows).reverse() : live), [live, past.data]);
  const was = useRef(null); // the height before older lines were put on top, so that what is being read does not move
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && was.current !== null) el.scrollTop += el.scrollHeight - was.current;
    was.current = null;
  }, [past.data]);

  const sources = useMemo(() => [...new Set(logs.map((l) => l.source))].filter(Boolean).sort(), [logs]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((l) => (ORDER[l.level] ?? 1) >= from && (!source || l.source === source) && (!run || (l.runId === run && !l.agentId)) && (!q || `${l.source} ${l.message}`.toLowerCase().includes(q)));
  }, [logs, from, source, run, query]);

  const [saving, setSaving] = useState(false);
  const download = async () => {
    setSaving(true);
    try {
      const { rows } = await pagesOf(ask, 20, 500);
      saveFile(fileName(run ? `isl log run ${run}` : 'isl log', 'txt'), rows.reverse().map((l) => [new Date(l.ts).toISOString(), l.level.toUpperCase(), l.runId && !l.agentId ? `#${l.runId}` : '-', l.source, l.message].join('\t')).join('\n'));
    } catch (e) { toast?.(e.message, { type: 'error' }); } finally { setSaving(false); }
  };

  useEffect(() => {
    if (follow && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [shown, follow]);

  return (
    <div className="card flex h-full min-h-[20rem] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-3 py-2">
        <h2 className="mr-1 text-[13px] font-medium text-slate-200">{tr('Logs')}</h2>
        <select aria-label={tr('How serious')} value={from} onChange={(e) => setFrom(Number(e.target.value))} className="input w-auto py-1 text-[12px]">
          {SHOW.map((s) => <option key={s.from} value={s.from}>{tr(s.label)} ({logs.filter((l) => (ORDER[l.level] ?? 1) >= s.from).length})</option>)}
        </select>
        <select aria-label={tr('Written by')} value={source} onChange={(e) => setSource(e.target.value)} className="input w-auto max-w-[12rem] py-1 text-[12px]">
          <option value="">{tr('Written by anyone')}</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={tr('Search in the log')} placeholder={tr('Search in the log')} className="input w-44 py-1 text-[12px]" />
        {run > 0 && <button type="button" onClick={() => setRun(0)} className="btn-ghost" aria-label={tr('Show the lines of every run')}>{tr('Run #{id}', { id: run })} <Icon name="x" /></button>}
        <div className="flex-1" />
        <button type="button" onClick={download} disabled={saving} className="btn-ghost" title={tr('The lines that match the filters, up to 10,000')}>{saving ? <Spinner /> : <Icon name="download" />} {tr('Download')}</button>
        <label className="flex items-center gap-1.5 text-[12px] text-slate-400">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="accent-emerald-500" />
          {tr('Follow new lines')}
        </label>
        <span className="text-[12px] tabular-nums text-slate-500">{tr('{n} of {m}', { n: shown.length, m: logs.length })}</span>
      </div>

      <div
        ref={scroller}
        role="region"
        aria-label={tr('Log lines')}
        tabIndex={0}
        // Scrolling up means reading: new lines must not pull the page away.
        onScroll={() => {
          const el = scroller.current;
          if (el) setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
        }}
        className="min-h-0 flex-1 overflow-auto bg-ink-950/50 p-2 font-mono text-[11px] leading-relaxed"
      >
        <Older
          end={!live.length || (pages > 0 && !!past.data?.end)}
          loading={pages > 0 && past.loading}
          onMore={() => { was.current = scroller.current?.scrollHeight ?? null; setFollow(false); setAsked({ looking, pages: pages + 1 }); }}
          label={tr(shown.length ? 'Show the older lines' : 'Look in the older lines')}
          className="font-sans"
        />
        {!shown.length ? (
          <p className="grid h-full place-items-center p-6 text-center font-sans text-[12px] text-slate-500">{logs.length ? tr('No line matches what you are looking for.') : tr('No line yet. They appear here as ISL works.')}</p>
        ) : shown.map((l, i) => (
          <div key={l.id ?? `${l.ts}-${i}`} className="flex flex-wrap gap-x-2 px-1 py-0.5 hover:bg-ink-800/40 sm:flex-nowrap">
            <span className="shrink-0 text-slate-500">{clock(l.ts)}</span>
            <span className={`w-14 shrink-0 ${LEVEL_CLS[l.level] || 'text-slate-500'}`}>{tr(LEVEL_NAME[l.level] || l.level)}</span>
            <span className="w-28 shrink-0 truncate text-slate-500" title={l.source}>{l.source}</span>
            <span className="min-w-0 basis-full whitespace-pre-wrap break-words text-slate-300 sm:flex-1 sm:basis-0">{l.message}</span>
            {l.runId && !l.agentId && <a href={`#/iterations/${l.runId}`} className="shrink-0 text-slate-500 hover:text-sky-300 hover:underline" aria-label={tr('Open run #{id}', { id: l.runId })}>#{l.runId}</a>}
          </div>
        ))}
      </div>
    </div>
  );
}

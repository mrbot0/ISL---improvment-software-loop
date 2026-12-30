import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { stretch } from '../components/period.js';
import { runsToday } from '../runsToday.js';
import { RunEstimate } from '../runEstimate.jsx';
import { useResource } from '../hooks.js';
import { useLive } from '../live.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Empty, Spinner } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Older, { pagesOf } from '../components/Older.jsx';
import RunDetail from '../components/runs/RunDetail.jsx';
import Steps from '../components/Steps.jsx';
import RunHistory from '../components/runs/RunHistory.jsx';
import Stale from '../components/runs/Stale.jsx';
import { failureOf } from '../components/runs/FailureCard.jsx';
import { failureText } from '../components/runs/failureWords.js';
import { filterRuns } from '../components/runs/history.js';
import { nFiles } from '../components/runs/words.js';
import { t as tr } from '../i18n.js';
import { addDays, dayStart } from '../dates.js';

export { filterRuns };

const NO_FILTER = { status: 'all', query: '' };

/** Every run: the list on one side, the one you open on the other. */
export default function Iterations({ openId = null, onNavigate, iteration, control, actions, toast }) {
  // `/api/state` carries the last 15 runs so the shell can draw at once. Counting and filtering need the
  // history, which only this page fetches.
  const [pages, setPages] = useState(1);
  // `?on=2026-12-03`: the runs that ended that day, for who pressed a point of a chart.
  const [on, setOn] = useFilter('on');
  const day = /^\d{4}-\d\d-\d\d$/.test(on) ? { from: dayStart(on), to: addDays(dayStart(on), 1) } : null;
  const deep = useResource(`iterations:${day ? on : pages}`, () => pagesOf((limit, before) => api.iterations(limit, before, day), pages, 250), { interval: SAFETY_NET_MS, keep: !day });
  const runs = day ? deep.data?.rows || [] : deep.data?.rows.length ? deep.data.rows : iteration?.recent || [];
  const [selected, setSelected] = useState(openId);
  // `#/iterations/206` is the address of one run: a notification opens it, and it can be sent to somebody.
  useEffect(() => { if (openId != null) setSelected(openId); }, [openId]);
  const [restarting, setRestarting] = useState(false);
  const [status, setStatus] = useFilter('status', 'all');
  const [query, setQuery] = useFilter('find');
  const filter = { status, query };
  const setFilter = (f) => { setStatus(f.status); setQuery(f.query); };

  const shown = filterRuns(runs, filter);
  // A run the filter hides is closed, or the page would show something the list no longer offers. One that
  // is older than the list, opened from "similar past changes", stays.
  const kept = selected != null && (shown.some((r) => r.id === selected) || !runs.some((r) => r.id === selected));
  const current = kept ? selected : shown[0]?.id ?? null;

  const open = (id) => {
    if (runs.some((r) => r.id === id) && !shown.some((r) => r.id === id)) setFilter(NO_FILTER);
    setSelected(id);
    onNavigate?.(`iterations/${id}`);
  };

  const restart = async (id) => {
    setRestarting(true);
    try {
      const r = await actions.restartIteration(id);
      if (r?.busy) toast?.(tr('A run is already going. Try again when it ends.'), { type: 'warn' });
      else toast?.(tr('Restarting #{id}', { id }), { type: 'success' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setRestarting(false);
    }
  };

  return (
    // On a phone the two halves take turns; from `lg` they are side by side.
    <div className="grid h-full gap-3 lg:grid-cols-[340px_minmax(0,1fr)]">
      <div className={`min-h-0 flex-col gap-3 overflow-y-auto ${kept ? 'hidden lg:flex' : 'flex'}`}>
        <Stale {...deep} />
        <Pipeline control={control} actions={actions} toast={toast} />
        <Restartable runs={control?.restartable || []} busy={restarting || control?.running} onOpen={open} onRestart={restart} />
        <RunHistory runs={runs} shown={shown} day={day && stretch(day.from, day.to)} loading={deep.loading} onAnyDay={() => { setOn(''); setPages(1); }} filter={filter} onFilter={setFilter} selected={current} onSelect={open} after={<Older end={deep.data?.end ?? true} loading={deep.loading} onMore={() => setPages(pages + 1)} />} />
      </div>

      <div className={`card min-h-0 overflow-hidden ${kept ? '' : 'hidden lg:block'}`}>
        {current != null ? (
          <RunDetail key={current} steps={<Steps ids={shown.map((r) => r.id)} current={current} onGo={open} />} id={current} runs={runs} onRestart={restart} restarting={restarting} onOpen={open} onBack={() => { setSelected(null); onNavigate?.('iterations'); }} />
        ) : (
          <Empty icon="refresh" title={tr('Choose a run')} hint={tr('You will see its plan, its scores, its changes and, if it went wrong, why.')} />
        )}
      </div>
    </div>
  );
}

function Pipeline({ control, actions, toast }) {
  const thought = Object.values(useLive()).findLast((w) => w.iteration != null)?.thinks.slice(-280);
  const press = async (fn) => {
    try {
      await fn();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    }
  };
  if (!control) return null;
  return (
    <section className="card space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="text-lead font-medium text-slate-200">{tr('Pipeline')}</h2>
          <p className="text-note text-slate-500">{runsToday(control)}</p>
          {!control.running && <RunEstimate className="block text-note text-slate-500" />}
        </div>
        {control.running ? (
          <button type="button" onClick={() => press(actions.cancelCurrent)} className="btn-ghost">{tr('Cancel this run')}</button>
        ) : (
          <button type="button" onClick={() => press(actions.runIteration)} className="btn-ghost">{tr('Run once now')}</button>
        )}
        {control.looping ? (
          <button type="button" onClick={() => press(actions.stopLoop)} className="btn-danger"><Icon name="stop" /> {tr('Stop')}</button>
        ) : (
          <button type="button" onClick={() => press(actions.startLoop)} className="btn-primary"><Icon name="play" /> {tr('Start')}</button>
        )}
      </div>
      {control.running && (
        <p className="flex items-start gap-2 text-note text-slate-500"><Spinner className="mt-0.5 shrink-0" /><span className="line-clamp-2 min-w-0 break-words">{thought || tr('A run is going')}</span></p>
      )}
    </section>
  );
}

const SHOWN = 4;

/** Runs whose work can be picked up again. */
function Restartable({ runs, busy, onOpen, onRestart }) {
  if (!runs.length) return null;
  return (
    <section className="card p-3">
      <h2 className="mb-1.5 text-body font-medium text-warn">{tr('Runs you can restart ({n})', { n: runs.length })}</h2>
      <ul className="space-y-1">
        {runs.slice(0, SHOWN).map((r) => {
          const f = failureOf(r.failure);
          return (
            <li key={r.id} className="flex items-center gap-2 text-body">
              <button type="button" onClick={() => onOpen(r.id)} className="font-mono text-note text-slate-400 hover:text-white" aria-label={tr('Open run #{id}', { id: r.id })}>#{r.id}</button>
              <span className={`min-w-0 flex-1 truncate ${f.tint}`} title={failureText(r.failure?.title)}><Icon name={f.icon} /> {tr(f.label)}</span>
              {r.filesChanged > 0 && <span className="text-note text-slate-500">{nFiles(r.filesChanged)}</span>}
              <button type="button" onClick={() => onRestart(r.id)} disabled={busy} className="btn-ghost" aria-label={tr('Restart run #{id}', { id: r.id })}><Icon name="restart" /></button>
            </li>
          );
        })}
      </ul>
      {runs.length > SHOWN && <p className="mt-1 text-note text-slate-500">{tr('The others are under Problems.')}</p>}
    </section>
  );
}

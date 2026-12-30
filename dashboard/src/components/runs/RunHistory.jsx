import { Ago, dotted, Empty } from '../ui.jsx';
import Icon from '../Icon.jsx';
import Said, { useCommentCounts } from '../Said.jsx';
import { t as tr } from '../../i18n.js';
import Chips from './Chips.jsx';
import { FILTERS, filterRuns } from './history.js';
import { RunStatus, Score } from './pills.jsx';
import { nFeatures, nFiles, nImprovements } from './words.js';

/** The list of runs, with its filters. The filter lives in the page, because opening a run from elsewhere may have to clear it. */
export default function RunHistory({ runs, shown, day, loading, onAnyDay, filter, onFilter, selected, onSelect, after }) {
  const said = useCommentCounts('run');
  return (
    <section className="card flex min-h-[18rem] flex-1 flex-col">
      <div className="space-y-2 border-b border-ink-800 p-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-lead font-medium text-slate-200">{tr('History')}</h2>
          <span className="ml-auto text-note tabular-nums text-slate-500">{shown.length === runs.length ? runs.length : tr('{n} of {m}', { n: shown.length, m: runs.length })}</span>
        </div>
        {day && <p className="flex items-center gap-2 text-body text-slate-300"><Icon name="calendar" /> {tr('Ended on {date}', { date: day })}<button type="button" className="btn-ghost ml-auto" onClick={onAnyDay}>{tr('Show all the days')}</button></p>}
        <input
          type="search"
          value={filter.query}
          onChange={(e) => onFilter({ ...filter, query: e.target.value })}
          placeholder={tr('Title, #number or reason')}
          aria-label={tr('Search the runs')}
          className="input w-full"
        />
        <Chips
          label={tr('Filter')}
          value={filter.status}
          onChange={(status) => onFilter({ ...filter, status })}
          options={FILTERS.map((f) => ({ id: f.id, label: tr(f.label), hint: f.hint && tr(f.hint), count: filterRuns(runs, { status: f.id }).length }))}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {!runs.length && day ? (
          <Empty icon="calendar" title={loading ? tr('Loading…') : tr('No run ended that day')} hint={loading ? null : tr('Choose another day on the chart, or take the day off to see them all.')} />
        ) : !runs.length ? (
          <Empty icon="refresh" title={tr('No runs yet')} hint={tr('Start the pipeline, or run it once: the run shows up here with its plan, its scores and its changes.')} />
        ) : !shown.length ? (
          <Empty icon="search" title={tr('No run matches')} hint={tr('Change the filter or the search to see the others.')} />
        ) : (
          <ul className="divide-y divide-ink-800/60">
            {shown.map((r) => <li key={r.id}><Row run={r} said={said[r.id]} current={selected === r.id} onSelect={onSelect} /></li>)}
          </ul>
        )}
        {after}
      </div>
    </section>
  );
}

function Row({ run, said, current, onSelect }) {
  const facts = [
    <Ago ts={run.startedAt} />,
    run.filesChanged > 0 && `${nFiles(run.filesChanged)} +${run.additions ?? 0}/−${run.deletions ?? 0}`,
    run.improvements > 0 && nImprovements(run.improvements),
    run.featuresDone > 0 && nFeatures(run.featuresDone),
  ];
  return (
    <button type="button" onClick={() => onSelect(run.id)} aria-current={current || undefined} className={`w-full px-3 py-2 text-left transition-colors hover:bg-ink-800/50 ${current ? 'bg-ink-800/70' : ''}`}>
      <span className="flex items-center gap-2">
        <span className="font-mono text-note text-slate-500">#{run.id}</span>
        <RunStatus status={run.status} />
        {run.resumable && <span className="text-note text-warn"><Icon name="restart" label={tr('Can restart')} /></span>}
        <Score value={run.scores?.total} className="ml-auto" />
      </span>
      <span className="mt-0.5 block truncate text-body text-slate-300">{run.planTitle || tr('no plan')}</span>
      <span className="mt-0.5 flex items-center gap-2 text-note text-slate-500"><span>{dotted(facts)}</span> <Said n={said} /></span>
    </button>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { Resource } from '../Resource.jsx';
import AlsoHere from '../AlsoHere.jsx';
import Comments from '../Comments.jsx';
import CopyLink from '../CopyLink.jsx';
import DiffViewer from '../DiffViewer.jsx';
import { useLineComments } from '../lineComments.js';
import { SendComments } from '../LineComments.jsx';
import Icon from '../Icon.jsx';
import { GateRecord } from '../GateRecord.jsx';
import { Preview } from '../ship/Previews.jsx';
import { Ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import ContractImpact from './ContractImpact.jsx';
import FailureCard from './FailureCard.jsx';
import Looks from './Looks.jsx';
import PhaseStrip from './PhaseStrip.jsx';
import SimilarChanges from './SimilarChanges.jsx';
import Specialists, { PlanSpecialists } from './Specialists.jsx';
import { RunTasks } from './RunTasks.jsx';
import Replay from './Replay.jsx';
import TaskTimeline from './TaskTimeline.jsx';
import { RunStatus } from './pills.jsx';
import { Scores } from './ScoreRing.jsx';
import { elapsed } from './words.js';

/**
 * Everything known about one run. Give it a `key` with the id: the resource keeps the previous answer on
 * screen while the next one loads, and two runs must never be mixed.
 */
export default function RunDetail({ steps, id, runs, onRestart, restarting, onOpen, onBack }) {
  const res = useResource(`iteration:${id}`, () => api.iteration(id), { interval: SAFETY_NET_MS });
  const it = res.data;
  const comments = useLineComments(`run:${id}`);
  const [replaying, setReplaying] = useState(false);
  const back = <button type="button" onClick={onBack} className="btn-ghost lg:hidden"><Icon name="chevron-right" className="rotate-180" /> {tr('All runs')}</button>;

  if (!it) return <div className="space-y-3 p-4">{back}<Resource {...res} rows={6} emptyTitle={tr('Run #{id} was not found', { id })} emptyHint={tr('It may belong to another project, or be an old one that was cleaned away.')} /></div>;
  const landed = it.status === 'committed' || it.status === 'promoted';

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-ink-800 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-note text-slate-500">
          {back}
          <span className="font-mono">#{it.id}</span>
          <RunStatus status={it.status} />
          {it.rolledBack && it.status !== 'rolled_back' && <RunStatus status="rolled_back" />}
          {it.restartOf && <span>{tr('restart of #{id}', { id: it.restartOf })}</span>}
          {it.status === 'running'
            ? <a href="#/flow" className="hover:text-slate-200 hover:underline">{tr('Follow it live')}</a>
            : <button type="button" className="hover:text-slate-200 hover:underline" onClick={() => setReplaying(true)}>{tr('Watch it again')}</button>}
          <a href={`#/logs?run=${it.id}`} className="hover:text-slate-200 hover:underline">{tr('Its lines in the log')}</a>
          <span className="ml-auto"><Ago ts={it.startedAt} />{it.durationMs ? ` · ${elapsed(it.durationMs)}` : ''}</span>
          <CopyLink to={`iterations/${it.id}`} />
          {steps}
        </div>
        <AlsoHere about={`run:${it.id}`} className="mt-1" />
        <h2 className="mt-1 text-lead font-semibold text-white">{it.planTitle || tr('Run without a plan')}</h2>
        {it.commitSha && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-body text-good">
            <span>{it.branch ? tr('Committed on {branch}', { branch: it.branch }) : tr('Committed')} <code className="font-mono">{it.commitSha.slice(0, 8)}</code></span>
            <Preview commit={it.commitSha} />
          </div>
        )}
      </div>

      {/* Everything below the header scrolls together: with only the diff scrolling, a tall panel above it could not be reached. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Comments about={`run:${it.id}`} />
        <FailureCard it={it} onRestart={onRestart} busy={restarting} />
        <Scores scores={it.scores} rule={it.scoreRule} phases={it.phases} />
        <GateRecord gates={it.gates} detail={it.gateDetail} />
        <div className="border-b border-ink-800 px-4 py-2.5"><PhaseStrip phases={it.phases} live={it.status === 'running'} /></div>
        <PlanSpecialists phases={it.phases} />
        <Specialists phases={it.phases} />
        <Looks looks={it.looks} />
        <TaskTimeline waves={it.waves} tasks={it.tasks} savedMs={it.parallelSavedMs} />
        <RunTasks tasks={it.tasks} plan={it.plan} runId={it.id} />
        {it.planTitle && <SimilarChanges key={it.planTitle} title={it.planTitle} runId={it.id} runs={runs} onOpen={onOpen} />}
        {landed && !it.codeHidden && (it.commitSha || it.baseCommit) && <ContractImpact base={it.baseCommit} commit={it.commitSha} />}
        {/* A fixed height: inside a scrolling parent "fill what is left" is nothing, and the diff would vanish. */}
        <div className="h-[70vh] min-h-[320px] overflow-hidden bg-ink-950/60">
          {it.diff ? <DiffViewer diff={it.diff} comments={comments} /> : (
            <div className="grid h-full place-items-center text-body text-slate-500">{it.codeHidden ? tr('Your role in this project does not read the code.') : it.status === 'running' ? tr('The run is still going') : tr('No files were changed')}</div>
          )}
        </div>
      </div>
      {replaying && <Replay it={it} onClose={() => setReplaying(false)} />}
      <SendComments comments={comments} about={it.planTitle || `Run #${it.id}`} />
    </div>
  );
}

import Icon from '../Icon.jsx';
import Menu, { MenuItem, MenuLine } from '../Menu.jsx';
import { Spinner } from '../ui.jsx';
import { runsToday } from '../../runsToday.js';
import { RunEstimate } from '../../runEstimate.jsx';
import { t as tr } from '../../i18n.js';

/**
 * The one place the loop is driven from.
 *
 * The top bar had six separate buttons and four figures for this, and the state had to be inferred from
 * which of them were visible. Now the state is a word, the button next to it is the only thing most
 * people need, and the rest is one click away with an explanation of what it does.
 */
export default function PipelineControl({ control, busy, canRun = true, guard, actions, onNavigate, onExport }) {
  const running = !!control?.running;
  const looping = !!control?.looping;
  const restartable = control?.restartable || [];
  const id = control?.current ?? null;
  const waiting = control?.waiting?.length ?? 0;
  // On a phone there is no room for a button that does nothing: who cannot press it finds the state in the menu beside.
  const room = canRun ? '' : 'hidden sm:inline-flex';
  const state = control?.stuck ? tr('A run does not end') : running ? (id != null ? tr('Running #{id}', { id }) : tr('Running')) : looping ? tr('Waiting for the next run') : tr('Stopped');

  return (
    <div className="flex items-center" role="group" aria-label={tr('Pipeline')}>
      <span className={`hidden h-8 items-center gap-2 rounded-l-lg border border-r-0 border-ink-700 px-2.5 text-body md:flex ${control?.stuck ? 'text-bad' : running ? 'text-good' : looping ? 'text-slate-300' : 'text-slate-500'}`} data-pipeline-state>
        {control?.stuck ? <Icon name="alert" /> : running ? <Spinner /> : <span className={`h-2 w-2 rounded-full ${looping ? 'bg-good' : 'bg-slate-600'}`} aria-hidden="true" />}
        <span className="max-w-[11rem] truncate">{state}</span>
      </span>
      {looping ? (
        <button type="button" disabled={busy || !canRun} onClick={() => guard(actions.stopLoop)} className={`btn-danger h-8 rounded-r-none md:rounded-l-none ${room}`}><Icon name="stop" /> <span className="sr-only sm:not-sr-only">{tr('Stop')}</span></button>
      ) : (
        <button type="button" disabled={busy || !canRun} onClick={() => guard(actions.startLoop)} className={`btn-primary steps-back h-8 rounded-r-none md:rounded-l-none ${room}`}><Icon name="play" /> <span className="sr-only sm:not-sr-only">{tr('Start')}</span></button>
      )}
      <Menu
        align="right"
        label={tr('More pipeline actions')}
        className={`btn-ghost relative h-8 px-1.5 ${canRun ? 'rounded-l-none border-l-0' : 'sm:rounded-l-none sm:border-l-0'}`}
        panelClass="w-80"
        trigger={<><Icon name="chevron-down" />{restartable.length > 0 && !running && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-warn" aria-hidden="true" />}</>}
      >
        {(close) => {
          const run = (fn, msg) => () => { close(); guard(fn, msg); };
          return (
            <>
              <div className="space-y-1 px-2 pb-1 pt-1.5 text-note text-slate-400">
                <div className="text-body font-medium text-slate-200">{state}</div>
                {control?.stuck && <div className="text-bad">{tr('It was told to stop and something in it did not. If ISL does not start again by itself in a minute, close it and open it again: the work that was saved is not lost.')}</div>}
                {control && <div>{runsToday(control)}</div>}
                {control && <div>{tr('{n} tasks at a time', { n: control.parallel?.maxTasks ?? 1 })} · {tr('{n} improvements and {m} features per run', { n: control.batch?.improvements ?? '—', m: control.batch?.features ?? '—' })}</div>}
              </div>
              <MenuLine />
              {running && <MenuItem icon="x" label={tr('Cancel this run')} hint={tr('The work done so far is kept')} disabled={!canRun} onClick={run(actions.cancelCurrent)} />}
              <MenuItem icon="play" label={tr('Run once now')} hint={<>{tr('Only one run, without starting the loop')}<RunEstimate className="block" /></>} disabled={busy || running || !canRun} onClick={run(actions.runIteration, tr('Run started'))} />
              {looping && <MenuItem icon="restart" label={tr('Restart the loop')} hint={tr('If it looks stuck: cancels the current run and starts again')} disabled={busy || !canRun} onClick={run(actions.restartLoop, tr('Loop restarted'))} />}
              {waiting > 0 && <MenuItem icon="x" label={waiting === 1 ? tr('Do not restart the run that is waiting') : tr('Do not restart the {n} runs that are waiting', { n: waiting })} hint={tr('The one that is running goes on')} disabled={!canRun} onClick={run(actions.forgetWaiting, tr('No run is waiting any more'))} />}
              {restartable.length > 0 && <MenuItem icon="undo" label={tr('Runs you can restart ({n})', { n: restartable.length })} onClick={() => { close(); onNavigate('runs'); }} />}
              <MenuLine />
              <MenuItem icon="sliders" label={tr('Change the limits')} onClick={() => { close(); onNavigate('settings'); }} />
              <MenuItem icon="download" label={tr('Export a report')} hint={tr('JSON, everything on this project')} onClick={() => { close(); onExport(); }} />
            </>
          );
        }}
      </Menu>
    </div>
  );
}

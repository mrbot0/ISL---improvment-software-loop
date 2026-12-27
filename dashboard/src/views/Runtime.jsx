import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { Resource } from '../components/Resource.jsx';
import { SAFETY_NET_LIVE_MS } from '../liveKeys.js';
import { Spinner } from '../components/ui.jsx';
import { accentRgb } from '../components/charts.jsx';
import TabbedView from '../components/TabbedView.jsx';
import SchemaPanel from './SchemaPanel.jsx';
import Icon from '../components/Icon.jsx';
import BrowseCompose from '../components/ship/BrowseCompose.jsx';
import { AppLog, ServiceLog } from '../components/ship/RuntimeLog.jsx';
import ServiceList from '../components/ship/ServiceList.jsx';
import { useAction } from '../components/ship/useAction.js';
import { RUNTIME_STATE } from '../components/ship/words.js';
import { t as tr } from '../i18n.js';

export const TARGETS = [['main', 'Your folder'], ['work', 'Work branch']];
const WORKING = new Set(['starting', 'healing']);

/**
 * The project running on this machine, from the files in your folder or from the work branch. One at a time:
 * both would ask for the same ports.
 */
export default function Runtime() {
  const [busy, run] = useAction();
  const [browsing, setBrowsing] = useState(false);
  const [tab, setTab] = useFilter('show', 'containers');
  const [reading, setReading] = useState(null); // the service whose log is open
  const [working, setWorking] = useState(false);
  const res = useResource('runtime', api.runtime, { interval: working ? 5000 : SAFETY_NET_LIVE_MS });
  const { data: rt, refetch } = res;
  useEffect(() => { setWorking(WORKING.has(rt?.state)); }, [rt?.state]);

  const act = async (name, fn) => { await run(name, fn); refetch(); };

  if (!rt) return <div className="p-4"><Resource {...res} rows={4} emptyTitle={tr('Nothing to show')} /></div>;

  const st = RUNTIME_STATE[rt.state] || RUNTIME_STATE.stopped;
  const engine = rt.docker?.running;
  const up = rt.state === 'up';
  const found = rt.composeFiles || [];
  const services = rt.services || [];
  const open = services.some((s) => s.name === reading) ? reading : null;

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="card p-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[13px] font-semibold text-white">{tr('The app on this computer')}</h2>
          <span className="pill" style={{ background: accentRgb(st.accent, 0.13), color: accentRgb(st.accent) }}>
            {WORKING.has(rt.state) && <Spinner className="h-2.5 w-2.5" />} {tr(st.label)}
          </span>
          <div className="flex-1" />
          {up ? (
            <>
              <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => act('restart', api.runtimeRestart)}><Icon name="restart" /> {tr('Restart')}</button>
              <button type="button" className="btn-danger" disabled={!!busy} onClick={() => act('down', api.runtimeDown)}>{busy === 'down' ? <Spinner /> : <Icon name="stop" />} {tr('Stop')}</button>
            </>
          ) : (
            <>
              <button type="button" className="btn-ghost" disabled={!!busy || working} onClick={() => act('heal', api.runtimeHeal)} title={tr('An agent reads the log and tries to repair what stops the app')}><Icon name="health" /> {tr('Repair')}</button>
              <button type="button" className="btn-primary" disabled={!!busy || working || !engine} onClick={() => act('up', api.runtimeUp)}><Icon name="play" /> {tr('Start')}</button>
            </>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-ink-800 pt-3 text-[12px] text-slate-400">
          <div role="group" aria-label={tr('What to start')} className="flex items-center gap-2">
            <span>{tr('What to start')}</span>
            <span className="flex rounded-lg border border-ink-700 p-0.5">
              {TARGETS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={rt.target === id} disabled={up || !!busy} onClick={() => act('target', () => api.runtimeTarget(id))} title={up ? tr('Stop the app to change this') : undefined} className={`rounded-md px-2.5 py-0.5 text-[11px] transition-colors disabled:cursor-not-allowed ${rt.target === id ? 'bg-ink-700 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`}>{tr(label)}</button>
              ))}
            </span>
          </div>
          <label className="flex min-w-0 items-center gap-2">
            {tr('Described in')}
            <select value={rt.composeFile || ''} disabled={!!busy} onChange={(e) => { const file = e.target.value; act('compose', () => api.runtimeSetCompose(file)); }} className="input w-auto min-w-0 max-w-[16rem] py-1 text-[11px]">
              {!rt.composeFile && <option value="">{found.length ? tr('choose a file') : tr('no compose file found')}</option>}
              {rt.composeFile && !found.some((f) => f.rel === rt.composeFile) && <option value={rt.composeFile}>{rt.composeFile}</option>}
              {found.map((f) => <option key={f.rel} value={f.rel}>{f.rel}</option>)}
            </select>
          </label>
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => setBrowsing(true)}><Icon name="folder" /> {tr('Another file…')}</button>
          {up && <span className="text-[11px] text-slate-500">{tr('Another file counts from the next restart.')}</span>}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={!!rt.autoHeal} disabled={!!busy} onChange={(e) => { const on = e.target.checked; act('autoheal', () => api.runtimeAutoHeal(on)); }} />
            {tr('Repair by itself when it breaks')}
          </label>
        </div>

        {!engine && (
          <p className="mt-3 rounded-lg border border-amber-900/50 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-300">
            {rt.docker?.installed ? tr('The container engine is installed but not running. Start it, then come back here.') : rt.docker?.error || tr('No container engine was found on this computer.')}
          </p>
        )}
        {rt.lastError && engine && <p role="alert" className="mt-3 rounded-lg border border-rose-900/50 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-300">{rt.lastError}</p>}
      </div>

      <div className="min-h-0 flex-1">
        <TabbedView
          label={tr('Runtime')}
          active={tab}
          onTabChange={setTab}
          tabs={[
            {
              id: 'containers',
              label: tr('Services'),
              icon: 'box',
              hint: tr('each part of the app, its log and its controls'),
              render: () => (
                <div className="grid auto-rows-max gap-3 md:h-full md:min-h-0 md:auto-rows-auto md:grid-cols-[260px_minmax(0,1fr)]">
                  <div className="min-h-0 md:overflow-auto">
                    <h3 className="mb-2 text-[12px] font-medium text-slate-300">{tr('Services')}</h3>
                    {services.length > 0
                      ? <ServiceList services={services} reading={open} onRead={setReading} onDone={refetch} />
                      : <p className="text-[11px] text-slate-500">{up ? tr('Looking for the services…') : tr('They show up here when the app is running.')}</p>}
                  </div>
                  {open ? <ServiceLog key={open} name={open} onClose={() => setReading(null)} /> : <AppLog lines={rt.logs} repairs={rt.healAttempts} />}
                </div>
              ),
            },
            { id: 'schema', label: tr('Database schema'), icon: 'database', hint: tr('what the code expects in the database, and what is really there'), render: () => <SchemaPanel /> },
          ]}
        />
      </div>

      {browsing && <BrowseCompose current={rt.composeFile} onClose={() => setBrowsing(false)} onPick={(file) => { setBrowsing(false); act('compose', () => api.runtimeSetCompose(file)); }} />}
    </div>
  );
}

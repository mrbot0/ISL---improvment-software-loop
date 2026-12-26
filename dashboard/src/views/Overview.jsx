import { useState } from 'react';
import ActivityFeed from '../components/ActivityFeed.jsx';
import OnboardingTour from '../components/OnboardingTour.jsx';
import { Donut } from '../components/charts.jsx';
import Helping from '../components/metrics/Helping.jsx';
import NeedsYou from '../components/metrics/NeedsYou.jsx';
import Now from '../components/metrics/Now.jsx';
import { Panel, compact, num } from '../components/metrics/parts.jsx';
import Arrange, { arranged } from '../components/metrics/Arrange.jsx';
import SinceLastVisit, { useLastVisit } from '../components/metrics/SinceLastVisit.jsx';
import Icon from '../components/Icon.jsx';
import { usePref } from '../prefs.js';
import { t as tr } from '../i18n.js';

/**
 * The first thing a person sees. Three questions in order: is it working right now, does it need me, is
 * it helping. Then what happened lately. Everything else has a page of its own.
 */
export default function Overview({ orchestrator, iteration, activeRun, events, codeStats, project, onNavigate }) {
  const [home, setHome] = usePref('home', {});
  const [arranging, setArranging] = useState(false);
  const since = useLastVisit(project);
  const panels = arranged([
    { id: 'since', title: 'Since your last visit', wide: true, body: since && <SinceLastVisit since={since} onNavigate={onNavigate} /> },
    { id: 'now', title: 'What ISL is doing now', wide: true, body: <Now control={iteration?.controller || orchestrator} activeRun={activeRun} events={events} onNavigate={onNavigate} /> },
    { id: 'needs-you', title: 'Needs you', body: <NeedsYou onNavigate={onNavigate} /> },
    { id: 'helping', title: 'Is it helping?', body: <Helping onNavigate={onNavigate} /> },
    { id: 'activity', title: 'Activity', body: <ActivityFeed events={events} /> },
    { id: 'languages', title: 'What the project is made of', body: <Languages codeStats={codeStats} onNavigate={onNavigate} /> },
  ], home);
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <OnboardingTour onNavigate={onNavigate} />
      {arranging && <Arrange panels={panels} onChange={setHome} onReset={() => setHome({ order: [], hidden: [] })} onClose={() => setArranging(false)} />}
      <div className="grid gap-4 lg:grid-cols-2">
        {panels.filter((p) => !p.off && p.body).map((p) => <div key={p.id} className={`min-w-0 [&>*]:h-full ${p.wide ? 'lg:col-span-2' : ''}`}>{p.body}</div>)}
      </div>
      {!arranging && <div className="flex justify-end"><button type="button" className="btn-ghost" onClick={() => setArranging(true)}><Icon name="sliders" /> {tr('Arrange this page')}</button></div>}
    </div>
  );
}

/** What the project is written in, from the last time its context was built. */
function Languages({ codeStats, onNavigate }) {
  const langs = (codeStats?.byLanguage || []).filter((l) => l.pct != null);
  const shown = langs.slice(0, 6).map((l) => ({ label: l.lang, value: l.pct, accent: l.accent }));
  const rest = langs.slice(6).reduce((a, l) => a + l.pct, 0);
  return (
    <Panel title={tr('What the project is made of')} level={2} note={langs.length ? tr('{files} files, {lines} lines', { files: num(codeStats.totalFiles), lines: compact(codeStats.totalLines) }) : null}>
      {langs.length
        ? <Donut label={tr('What the project is made of')} segments={rest >= 1 ? [...shown, { label: tr('Others'), value: Math.round(rest), accent: 'slate' }] : shown} unit="%" centerValue={langs.length} centerLabel={langs.length === 1 ? tr('language') : tr('languages')} />
        : (
          <div className="space-y-3 text-[12px] leading-relaxed text-slate-400">
            <p>{codeStats ? tr('No source code was found in this project.') : tr('ISL has not read this project yet. When it has, you will see here which languages it is written in.')}</p>
            <button type="button" className="btn-ghost" onClick={() => onNavigate?.('context')}>{tr('Go to the context')}</button>
          </div>
        )}
    </Panel>
  );
}

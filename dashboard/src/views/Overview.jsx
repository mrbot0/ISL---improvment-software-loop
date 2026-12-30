import { useState } from 'react';
import ActivityFeed from '../components/ActivityFeed.jsx';
import OnboardingTour from '../components/OnboardingTour.jsx';
import Helping from '../components/metrics/Helping.jsx';
import Languages from '../components/metrics/Languages.jsx';
import NeedsYou from '../components/metrics/NeedsYou.jsx';
import Now from '../components/metrics/Now.jsx';
import Arrange, { arranged } from '../components/metrics/Arrange.jsx';
import SinceLastVisit, { useLastVisit } from '../components/metrics/SinceLastVisit.jsx';
import Icon from '../components/Icon.jsx';
import { usePref } from '../prefs.js';
import { t as tr } from '../i18n.js';

/**
 * The first thing a person sees. Three questions in order: is it working right now, does it need me, is
 * it helping. Then what happened lately. Everything else has a page of its own.
 */
export default function Overview({ orchestrator, iteration, activeRun, events, codeStats, project, user, mayRun, onNavigate }) {
  const [home, setHome] = usePref('home', {});
  const [arranging, setArranging] = useState(false);
  const since = useLastVisit(project);
  const panels = arranged([
    { id: 'since', title: 'Since your last visit', wide: true, body: since && <SinceLastVisit since={since} onNavigate={onNavigate} /> },
    { id: 'now', title: 'What ISL is doing now', wide: true, body: <Now control={iteration?.controller || orchestrator} activeRun={activeRun} events={events} mayRun={mayRun} onNavigate={onNavigate} /> },
    { id: 'needs-you', title: 'Needs you', body: <NeedsYou onNavigate={onNavigate} /> },
    { id: 'helping', title: 'Is it helping?', body: <Helping onNavigate={onNavigate} /> },
    { id: 'activity', title: 'Activity', body: <ActivityFeed events={events} /> },
    { id: 'languages', title: 'What the project is made of', body: <Languages codeStats={codeStats} onNavigate={onNavigate} /> },
  ], home);
  return (
    <div className="page">
      <OnboardingTour user={user} onNavigate={onNavigate} />
      {arranging && <Arrange panels={panels} onChange={setHome} onReset={() => setHome({ order: [], hidden: [] })} onClose={() => setArranging(false)} />}
      <div className="grid gap-4 lg:grid-cols-2">
        {panels.filter((p) => !p.off && p.body).map((p) => <div key={p.id} className={`min-w-0 [&>*]:h-full ${p.wide ? 'lg:col-span-2' : ''}`}>{p.body}</div>)}
      </div>
      {!arranging && <div className="flex justify-end"><button type="button" className="btn-ghost" onClick={() => setArranging(true)}><Icon name="sliders" /> {tr('Arrange this page')}</button></div>}
    </div>
  );
}

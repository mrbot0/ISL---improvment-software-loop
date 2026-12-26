import ActivityFeed from '../components/ActivityFeed.jsx';
import OnboardingTour from '../components/OnboardingTour.jsx';
import { Donut } from '../components/charts.jsx';
import Helping from '../components/metrics/Helping.jsx';
import NeedsYou from '../components/metrics/NeedsYou.jsx';
import Now from '../components/metrics/Now.jsx';
import { Panel, compact, num } from '../components/metrics/parts.jsx';
import { t as tr } from '../i18n.js';

/**
 * The first thing a person sees. Three questions in order: is it working right now, does it need me, is
 * it helping. Then what happened lately. Everything else has a page of its own.
 */
export default function Overview({ orchestrator, iteration, activeRun, events, codeStats, onNavigate }) {
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <OnboardingTour onNavigate={onNavigate} />
      <Now control={iteration?.controller || orchestrator} activeRun={activeRun} events={events} onNavigate={onNavigate} />
      <div className="grid gap-4 lg:grid-cols-2">
        <NeedsYou onNavigate={onNavigate} />
        <Helping onNavigate={onNavigate} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ActivityFeed events={events} />
        <Languages codeStats={codeStats} onNavigate={onNavigate} />
      </div>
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

import ScoreForm from '../components/metrics/ScoreForm.jsx';
import { Panel } from '../components/metrics/parts.jsx';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** What a run has to reach for its changes to stay. How much work it takes on is in Settings. */
export default function KPI({ iteration, actions }) {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title={tr('Targets')} subtitle={tr('Every run gets a score out of 100. Here you decide how it is made and how low is too low.')} />
      <Panel title={tr('How much each check counts')}>
        <ScoreForm kpi={iteration?.kpi} onSave={actions.setKpi} />
      </Panel>
      <p className="text-[12px] text-slate-500">
        {tr('Looking for how much work each run takes on?')} <a href="#/settings" className="text-brand-light underline underline-offset-2">{tr('It is in Settings')}</a>
      </p>
    </div>
  );
}

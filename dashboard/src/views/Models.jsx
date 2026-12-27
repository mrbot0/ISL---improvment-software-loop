import ModelAssignments from '../components/ModelAssignments.jsx';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** Who works with which model, and which ones a person lets it use. */
export default function Models({ toast, agents }) {
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={tr('Models, agent by agent')} subtitle={tr('Which models each agent may use, and the one it works with now.')} />
      <ModelAssignments toast={toast} agents={agents} />
    </div>
  );
}

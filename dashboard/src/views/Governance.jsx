import { useFilter } from '../filters.js';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { HistoryButton } from '../components/ChangeHistory.jsx';
import { PageHeader } from '../components/ui.jsx';
import Sections from '../components/Sections.jsx';
import CostBudget from '../components/CostBudget.jsx';
import { useRights } from '../components/rules/hooks.js';
import { Note } from '../components/rules/parts.jsx';
import Controls from '../components/rules/Controls.jsx';
import { CopiedCode, CoverageGate, MutationCheck, QualityGates, ScopeGate } from '../components/rules/Checks.jsx';
import Autonomy from '../components/rules/Autonomy.jsx';
import ApprovalPolicy from '../components/rules/ApprovalPolicy.jsx';
import SelfEvaluation from '../components/rules/SelfEvaluation.jsx';
import ProtectedPaths from '../components/rules/ProtectedPaths.jsx';
import Roles from '../components/rules/Roles.jsx';
import { hasRight, roleName } from '../rights.js';
import DataEgress from '../components/rules/DataEgress.jsx';
import Record from '../components/rules/Record.jsx';
import Scans from '../components/rules/Scans.jsx';
import Webhooks from '../components/rules/Webhooks.jsx';
import OtherPrograms from '../components/rules/OtherPrograms.jsx';
import Trackers from '../components/rules/Trackers.jsx';
import SettingsFile from '../components/rules/SettingsFile.jsx';
import { t as tr } from '../i18n.js';
import { policyParts } from '../sections.js';

/** What each part draws. Their names, their groups and who may open them are in `sections.js`. */
const DRAWN = {
  checks: (p) => <><CoverageGate {...p} /><MutationCheck {...p} /><ScopeGate {...p} /><CopiedCode {...p} /><QualityGates {...p} /></>,
  approvals: (p) => <><Autonomy {...p} /><ApprovalPolicy {...p} /><SelfEvaluation {...p} /></>,
  protected: (p) => <ProtectedPaths {...p} />,
  roles: (p) => <Roles {...p} />,
  cost: (p) => <CostBudget {...p} />,
  egress: (p) => <DataEgress {...p} />,
  record: (p) => <Record {...p} />,
  controls: () => <Controls />,
  scans: (p) => <Scans {...p} />,
  webhooks: (p) => <><Trackers {...p} /><Webhooks {...p} /><OtherPrograms /></>,
  file: (p) => <SettingsFile {...p} />,
};

/** What a section needs to be changed, where it is not the right to change the rules. */
const WRITES = { cost: 'budget.write', webhooks: 'connections.write' };

/** Where the rules are set: what a change must pass, who decides, what may leave, and what is kept of it all. */
export default function Governance({ toast, user }) {
  const [asked, setCurrent] = useFilter('show');
  const { role, roleName: called, can } = useRights();
  // What the role does not open is not in the list, and an old link to it falls back on the first one.
  const groups = policyParts(can);
  const mine = groups.flatMap((g) => g.items);
  const current = (mine.find((p) => p.id === asked) ?? mine[0]).id;
  const { data: cost } = useResource('governance-cost:now', () => api.costGovernance(), { interval: SAFETY_NET_MS });
  const canWrite = can(WRITES[current] || 'governance.write');

  return (
    <div className="page">
      <PageHeader title={tr('Policy')} subtitle={tr('What a change must pass, who decides, and what may leave this machine.')}>
        <HistoryButton about="rules" parts title={tr('What was changed in the rules')} />
      </PageHeader>
      {cost?.state?.hardBreached && current !== 'cost' && (
        <Note tone="bad" role="alert">
          <p>{tr('The fleet is not starting new runs: the spending limit is reached.')}</p>
          <button type="button" className="btn-ghost" onClick={() => setCurrent('cost')}>{tr('Look at the costs')}</button>
        </Note>
      )}
      <Sections label={tr('Section')} groups={groups} current={current} onGo={setCurrent}>
        {!canWrite && current !== 'roles' && <Note>{tr('You can read these rules but not change them: your role in this project is “{role}”.', { role: roleName(role, called) })}</Note>}
        {DRAWN[current]({ toast, canWrite, can, mayConfigure: hasRight(user, 'platform.settings') })}
      </Sections>
    </div>
  );
}

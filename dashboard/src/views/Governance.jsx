import { useFilter } from '../filters.js';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { PageHeader } from '../components/ui.jsx';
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

/** Where the rules are set: what a change must pass, who decides, what may leave, and what is kept of it all. */
const SECTIONS = [
  ['checks', 'Checks', (p) => <><CoverageGate {...p} /><MutationCheck {...p} /><ScopeGate {...p} /><CopiedCode {...p} /><QualityGates {...p} /></>],
  ['approvals', 'Approvals', (p) => <><Autonomy {...p} /><ApprovalPolicy {...p} /><SelfEvaluation {...p} /></>],
  ['protected', 'Protected paths', (p) => <ProtectedPaths {...p} />],
  ['roles', 'Roles', (p) => <Roles {...p} />],
  ['cost', 'Costs', (p) => <CostBudget {...p} />],
  ['egress', 'Data sent out', (p) => <DataEgress {...p} />],
  ['record', 'Record', (p) => <Record {...p} />],
  ['controls', 'For an audit', () => <Controls />, 'evidence.read'],
  ['scans', 'Secrets and licences', (p) => <Scans {...p} />],
  ['webhooks', 'Other tools', (p) => <><Trackers {...p} /><Webhooks {...p} /><OtherPrograms /></>],
  ['file', 'Settings in a file', (p) => <SettingsFile {...p} />],
];

/** What a section needs to be changed, where it is not the right to change the rules. */
const WRITES = { cost: 'budget.write', webhooks: 'connections.write' };

export default function Governance({ toast, user }) {
  const [asked, setCurrent] = useFilter('show', 'checks');
  const { role, roleName: called, can } = useRights();
  // What the role does not open is not in the list, and an old link to it falls back on the first one.
  const mine = SECTIONS.filter(([, , , needs]) => !needs || can(needs));
  const [current, , render] = mine.find(([id]) => id === asked) ?? mine[0];
  const { data: cost } = useResource('governance-cost:now', () => api.costGovernance(), { interval: SAFETY_NET_MS });
  const canWrite = can(WRITES[current] || 'governance.write');

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Policy')} subtitle={tr('What a change must pass, who decides, and what may leave this machine.')} />
      {cost?.state?.hardBreached && current !== 'cost' && (
        <Note tone="bad" role="alert">
          <p>{tr('The fleet is not starting new runs: the spending limit is reached.')}</p>
          <button type="button" className="btn-ghost" onClick={() => setCurrent('cost')}>{tr('Look at the costs')}</button>
        </Note>
      )}
      {!canWrite && current !== 'roles' && <Note>{tr('You can read these rules but not change them: your role in this project is “{role}”.', { role: roleName(role, called) })}</Note>}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('Section')}>
        {mine.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={current === id} onClick={() => setCurrent(id)} className={`rounded-lg px-2.5 py-1 text-[12px] transition-colors ${current === id ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}>{tr(label)}</button>
        ))}
      </div>
      <div className="space-y-3">{render({ toast, canWrite, can, mayConfigure: hasRight(user, 'platform.settings') })}</div>
    </div>
  );
}

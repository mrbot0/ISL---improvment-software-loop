import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import { Empty, ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { useAction } from './hooks.js';
import { Check, Note, Panel, SaveButton, State } from './parts.jsx';
import { gapOf, ownName, toDocument, toDraft } from './policyDraft.js';
import RuleList, { OUTCOMES } from './RuleList.jsx';
import { Trial, useTrial } from './RuleTrial.jsx';

/**
 * Which changes wait for a person, on top of what ISL already decides. A rule can only add a stop.
 *
 * The draft is tried on the real past changes while it is written, and it cannot be saved before the answer:
 * a rule whose effect nobody has seen either does nothing or stops everything.
 */
export default function ApprovalPolicy({ toast, canWrite = true }) {
  const res = useResource('governance-policy', () => api.policy());
  return (
    <Panel
      title={tr('Approval rules')}
      subtitle={tr('Choose which changes must wait for a person. A rule can only add a stop: it never lets through something ISL would hold.')}
      state={res.data?.policy && <State ok={res.data.policy.enabled}>{res.data.policy.enabled ? tr('in use') : tr('not in use')}</State>}
    >
      <Resource {...res} isEmpty={(d) => !d?.policy}>
        {(d) => <Editor key={d.policy.version} data={d} toast={toast} canWrite={canWrite} onSaved={res.refetch} />}
      </Resource>
    </Panel>
  );
}

function Editor({ data, toast, canWrite, onSaved }) {
  const { policy, company = [], outcomes, conditions, known } = data;
  const [draft, setDraft] = useState(() => toDraft(policy));
  const [busy, act] = useAction(toast);
  const body = toDocument(draft);
  const text = JSON.stringify(body);
  const dirty = text !== JSON.stringify(toDocument(toDraft(policy)));
  const complete = draft.rules.every((r) => !gapOf(r.rule, draft.rules));
  const trial = useTrial(text, complete && draft.rules.length > 0);
  const tried = !draft.rules.length || (trial.answer?.ok && !trial.stale);

  const save = async () => { if (await act(() => api.setPolicy(body), tr('Rules saved'))) onSaved(); };

  return (
    <>
      {company.length > 0 && (
        <Note role="note">
          <p>{tr('The company has rules of its own. They hold in every project, also while the ones below are off:')}</p>
          <ul className="list-disc pl-4">{company.map((r) => <li key={r.id}><span className="font-mono">{ownName(r.id)}</span>: {OUTCOMES[r.then] ? tr(OUTCOMES[r.then][0]) : r.then}{r.reason && <> ({r.reason})</>}</li>)}</ul>
        </Note>
      )}
      <Check label={tr('Use these rules')} hint={tr('While this is off the rules are kept, but no change is held by them.')} checked={draft.enabled} disabled={!canWrite} onChange={(enabled) => setDraft({ ...draft, enabled })} />

      {!draft.rules.length && <Empty icon="scale" title={tr('No rules yet')} hint={tr('Without rules ISL decides by itself: it holds risky, large or sensitive changes, and those of agents that have not earned trust.')} />}
      <RuleList rules={draft.rules} outcomes={outcomes} conditions={conditions} known={known} disabled={!canWrite} onChange={(rules) => setDraft({ ...draft, rules })} />

      {draft.rules.length > 0 && complete && <Trial trial={trial} rules={body.rules} />}

      <div className="flex flex-wrap items-center gap-3">
        {canWrite && <SaveButton busy={busy} dirty={dirty} disabled={!complete || !tried} onClick={save} />}
        {canWrite && dirty && <button type="button" className="btn-ghost" onClick={() => setDraft(toDraft(policy))}>{tr('Undo the edits')}</button>}
        {policy.updatedAt && <span className="text-[11px] text-slate-500">{tr('Version {n}, saved by {who}, {when}', { n: policy.version, who: policy.updatedBy || '—', when: ago(policy.updatedAt) })}</span>}
      </div>
    </>
  );
}

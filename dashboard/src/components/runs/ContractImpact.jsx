import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { DIFFERENCE } from './differences.js';

const GROUPS = [
  { key: 'breaking', title: 'It breaks who uses this', icon: 'alert', tint: 'text-bad' },
  { key: 'behavioural', title: 'It may behave differently', icon: 'info', tint: 'text-warn' },
  { key: 'additive', title: 'It is new, and breaks nothing', icon: 'plus', tint: 'text-good' },
];

const SURFACE = [
  { key: 'routes', label: 'Addresses (HTTP)' },
  { key: 'exportedSymbols', label: 'Names other code can import' },
  { key: 'dbModels', label: 'Database tables' },
  { key: 'graphqlTypes', label: 'GraphQL types' },
];

/**
 * What a run changes for software outside this project, which its tests cannot see. The server reads the
 * whole project twice to answer, so nothing is asked until somebody wants to know. Given the `commit` of
 * the run, the comparison is with the commit before it: only what this run did. Without one, all that is
 * left is `base`, where the run started, against the files of today.
 */
export default function ContractImpact({ base, commit }) {
  const [asked, setAsked] = useState(false);
  return (
    <section className="border-b border-ink-800 px-4 py-3">
      <h3 className="text-body font-medium text-slate-300">{tr('What changes for whoever uses this code')}</h3>
      <p className="mt-0.5 text-note leading-relaxed text-slate-500">
        {commit
          ? tr('Compares the code just before this run with the code just after it. Nothing that came later is included.')
          : tr('Compares the code as it was before this run with the files on disk now. Later changes are included; a change not yet released to the branch you have open is not.')}
      </p>
      {asked ? <Comparison base={commit ? `${commit}^` : base} head={commit} /> : (
        <button type="button" onClick={() => setAsked(true)} className="btn-ghost mt-2"><Icon name="compare" /> {tr('Compare now (it can take a while)')}</button>
      )}
    </section>
  );
}

function Comparison({ base, head }) {
  const res = useResource(`contract:diff:${base}:${head || 'disk'}`, () => api.contractDiff(base, head));
  const surface = useResource('contract', () => api.contract());
  const size = SURFACE.filter((s) => surface.data?.counts?.[s.key] > 0);

  return (
    <div className="mt-2 space-y-3" aria-live="polite">
      <Resource {...res} rows={2} isEmpty={(d) => !d?.diff} emptyTitle={tr('The server gave no comparison')} emptyHint={tr('The two versions of the code could not be compared.')}>
        {({ diff }) => (!diff.worst ? <p className="text-body text-good"><Icon name="check" /> {tr('No difference for whoever uses this code from outside.')}</p> : (
          <div className="space-y-2">
            {GROUPS.filter((g) => diff[g.key].length).map((g) => (
              <details key={g.key} open={g.key === 'breaking'}>
                <summary className={`cursor-pointer text-body ${g.tint}`}><Icon name={g.icon} /> {tr(g.title)} <span className="tabular-nums">({diff[g.key].length})</span></summary>
                <ul className="mt-1 max-h-64 space-y-1 overflow-auto pl-5">
                  {diff[g.key].map((d, i) => (
                    <li key={`${d.kind}:${d.subject}:${i}`} className="text-body text-slate-400">
                      {DIFFERENCE[d.kind] ? tr(DIFFERENCE[d.kind]) : d.kind}: <code className="break-all font-mono text-slate-300">{d.subject}</code>
                      {d.detail && <div className="break-words text-note text-slate-500">{say(d.detail)}</div>}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        ))}
      </Resource>
      {size.length > 0 && (
        <div>
          <h4 className="text-note text-slate-500">{tr('What this code offers to others today')}</h4>
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-body">
            {size.map((s) => <div key={s.key} className="flex gap-2"><dt className="text-slate-500">{tr(s.label)}</dt><dd className="tabular-nums text-slate-300">{surface.data.counts[s.key]}</dd></div>)}
          </dl>
        </div>
      )}
    </div>
  );
}

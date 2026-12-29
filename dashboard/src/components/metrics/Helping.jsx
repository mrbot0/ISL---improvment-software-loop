import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import { Resource } from '../Resource.jsx';
import { Panel, num } from './parts.jsx';

/** Third question: is it helping? What stayed in the code in a week, in words. */
export default function Helping({ onNavigate }) {
  const res = useResource('digest:168', () => api.digest({ hours: 168 }), { interval: SAFETY_NET_MS });
  return (
    <Panel title={tr('Is it helping?')} level={2} onOpen={() => onNavigate?.('insight')} openLabel={tr('Open')}>
      <Resource {...res} rows={2} isEmpty={(d) => !d?.counts}>
        {(d) => (
          <div className="space-y-2 text-body leading-relaxed text-slate-400">
            {d.counts.total === 0 ? <p>{tr('No run in the last 7 days. After the first ones you will read here what changed in the code.')}</p> : (
              <>
                <p className="text-lead font-medium text-slate-200">
                  {d.counts.committed === 0 ? tr('No change landed in the last 7 days.') : d.counts.committed === 1 ? tr('1 change landed in the last 7 days.') : tr('{n} changes landed in the last 7 days.', { n: num(d.counts.committed) })}
                </p>
                <p>
                  {d.counts.total === 1 ? tr('1 run was started.') : tr('{n} runs were started.', { n: num(d.counts.total) })}{' '}
                  {d.totals?.files > 0 && (d.totals.files === 1 ? tr('1 file was changed.') : tr('{n} files were changed.', { n: num(d.totals.files) }))}
                </p>
              </>
            )}
            {d.health?.score != null && <p>{tr('The health of the code is {n} out of 100.', { n: d.health.score })}</p>}
          </div>
        )}
      </Resource>
    </Panel>
  );
}

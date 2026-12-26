import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import { Panel, num, when } from '../metrics/parts.jsx';
import Period, { usePeriod } from '../Period.jsx';
import { Resource } from '../Resource.jsx';
import { STATUS } from './words.js';

const BAR = { idle: 'bg-slate-600', watching: 'bg-sky-600', acting: 'bg-violet-500', alert: 'bg-amber-500' };
const day = (ts) => when(ts, { dateStyle: 'medium' });

/** How each manager has been, and how much it decided: not only how it is now. */
export default function OverTime({ onOpen }) {
  const [days] = usePeriod();
  const res = useResource(`managers-history:${days}`, () => api.managersHistory(days), { interval: SAFETY_NET_MS, keep: true });
  return (
    <Panel title={tr('Over time')} note={tr('from the past to now')}>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Period />
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
          {Object.entries(BAR).map(([k, cls]) => <li key={k} className="flex items-center gap-1.5"><span className={`h-2 w-3 rounded-sm ${cls}`} aria-hidden="true" />{tr(STATUS[k].label)}</li>)}
        </ul>
      </div>
      <Resource {...res} rows={6} isEmpty={(d) => !d?.managers?.some((m) => m.spans.length)} emptyIcon="managers" emptyTitle={tr('No history yet')} emptyHint={tr('It begins with the first thing a manager says.')}>
        {(d) => (
          <ul className="space-y-1.5">
            {d.managers.filter((m) => m.spans.length).map((m) => <Row key={m.manager} m={m} days={d.days} onOpen={onOpen} />)}
          </ul>
        )}
      </Resource>
    </Panel>
  );
}

function Row({ m, days, onOpen }) {
  const end = m.spans.at(-1).to, start = end - days * 86_400_000;
  const did = m.decisions === 0 ? tr('no decisions') : m.decisions === 1 ? tr('1 decision') : tr('{n} decisions', { n: num(m.decisions) });
  const alert = m.alertShare ? tr('it needed attention {n}% of the time', { n: m.alertShare }) : tr('it never needed attention');
  return (
    <li className="grid items-center gap-x-3 gap-y-0.5 text-[12px] sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,15rem)]">
      <button type="button" className="text-left text-slate-200 underline decoration-ink-600 underline-offset-2 hover:text-white" onClick={() => onOpen(m.manager)}>{m.manager}</button>
      <div className="flex h-3 overflow-hidden rounded-sm bg-ink-800" role="img" aria-label={`${m.manager}: ${alert}`}>
        <span style={{ width: `${((m.spans[0].from - start) / (end - start)) * 100}%` }} />
        {m.spans.map((s) => <span key={s.from} className={BAR[s.status] || BAR.idle} title={`${tr((STATUS[s.status] || STATUS.idle).label)}: ${day(s.from)} – ${day(s.to)}`} style={{ width: `${((s.to - s.from) / (end - start)) * 100}%`, minWidth: 1 }} />)}
      </div>
      <span className="text-[11px] text-slate-500">{did} · {alert}</span>
    </li>
  );
}

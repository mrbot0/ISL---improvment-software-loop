import Icon from '../Icon.jsx';
import Table from '../table/Table.jsx';
import { When } from '../ui.jsx';
import { AgentState } from '../AgentCard.jsx';
import Switch from './Switch.jsx';
import { TRADES, areaOf, metaOf, tradeOf } from './trades.js';
import { t as tr } from '../../i18n.js';

/** The agents one under the other: with a hundred of them, a row each is what one can compare and act on together. */
export default function AgentTable({ agents, about, onOpen, onToggle, onToggleMany }) {
  const of = new Map(agents.map((a) => [a.id, about(a)]));
  const get = (a) => of.get(a.id);
  return (
    <section className="card">
      <Table
        id="fleet" name={tr('Agents')} rows={agents} step={50} onOpen={(a) => onOpen(a.id)}
        actions={[
          { label: tr('Turn on'), icon: 'play', when: (a) => !a.enabled, run: (some) => onToggleMany(some, true) },
          { label: tr('Turn off'), icon: 'pause', when: (a) => a.enabled, run: (some) => onToggleMany(some, false) },
        ]}
        columns={[
          { key: 'name', label: tr('Agent'), main: true, fixed: true, filter: 'text', render: (a) => <span className="flex items-center gap-3"><span className={metaOf(a).tint}><Icon name={metaOf(a).icon} /></span><span><span className="block font-medium text-slate-200">{a.name}</span><span className="block text-note font-normal text-slate-500">{tr(TRADES[tradeOf(a)].one)}</span></span></span> },
          { key: 'area', label: tr('Area'), filter: 'choice', raw: (a) => areaOf(a).id, value: (a) => tr(areaOf(a).label) },
          { key: 'trade', label: tr('What it does'), off: true, filter: 'choice', raw: tradeOf, value: (a) => tr(TRADES[tradeOf(a)].one) },
          { key: 'model', label: tr('Model'), filter: 'choice', value: (a) => get(a).model ?? null, className: 'whitespace-nowrap font-mono text-note' },
          { key: 'landed', label: tr('Changes landed'), num: true, value: (a) => get(a).record?.landed ?? null, render: (a) => (get(a).record?.attempts ? tr('{n} of {m}', { n: get(a).record.landed, m: get(a).record.attempts }) : '—') },
          { key: 'waiting', label: tr('To review'), num: true, value: (a) => get(a).toReview || null },
          { key: 'last', label: tr('Last run'), value: (a) => get(a).lastRun?.startedAt ?? null, filter: 'date', render: (a) => (get(a).isRunning || get(a).isQueued ? <AgentState agent={a} {...get(a)} /> : <When ts={get(a).lastRun?.startedAt} />) },
          { key: 'on', label: tr('Takes part'), fixed: true, filter: 'choice', raw: (a) => String(!!a.enabled), value: (a) => (a.enabled ? tr('On') : tr('Off')), render: (a) => <span onClick={(e) => e.stopPropagation()} className="flex"><Switch checked={a.enabled} onChange={(on) => onToggle(a, on)} label={a.enabled ? tr('Turn off {name}', { name: a.name }) : tr('Turn on {name}', { name: a.name })} /></span> },
        ]}
      />
    </section>
  );
}

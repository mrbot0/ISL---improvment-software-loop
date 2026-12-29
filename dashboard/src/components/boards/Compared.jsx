import { t as tr } from '../../i18n.js';
import { AreaChart } from '../charts.jsx';
import { Panel, num } from '../metrics/parts.jsx';
import { cash, hours, time } from '../metrics/worth.js';
import { stretch } from '../period.js';
import Icon from '../Icon.jsx';

export const MOST_COMPARED = 4; // more lines than these cannot be told apart
const COLOURS = ['cat-1', 'cat-2', 'cat-3', 'cat-4'];

/** `better`: which way is good. Without it no project is ahead: a bigger one is not a better one. */
const figures = (currency) => [
  { key: 'health', label: tr('Codebase health'), better: 'up', of: (p) => p.health, say: num },
  { key: 'landed', label: tr('Changes kept'), of: (p) => p.landed, say: num },
  { key: 'undone', label: tr('Changes undone later'), better: 'down', of: (p) => p.undoneShare, say: (v) => `${num(v)}%` },
  { key: 'hours', label: tr('Hours saved, estimated'), of: (p) => p.hours, say: hours },
  { key: 'cost', label: tr('What they cost'), of: (p) => p.cost, say: (v) => cash(v, currency) },
  { key: 'each', label: tr('Cost of a change'), better: 'down', of: (p) => p.costPerChange, say: (v) => cash(v, currency) },
  { key: 'debt', label: tr('Technical debt'), of: (p) => p.debt?.minutes, say: time },
  { key: 'backlog', label: tr('Still to do'), of: (p) => p.backlog, say: num },
];

/** The best of a line, or nothing when they are all the same, or when only one is known. */
export function ahead(projects, f) {
  if (!f.better) return null;
  const known = projects.map((p) => [p.id, f.of(p)]).filter(([, v]) => v != null);
  if (known.length < 2) return null;
  const best = (f.better === 'up' ? Math.max : Math.min)(...known.map(([, v]) => v));
  const who = known.filter(([, v]) => v === best);
  return who.length === known.length ? null : who.map(([id]) => id);
}

/** A few projects beside each other: the line of their health, and the same figures in a column each. */
export default function Compared({ projects, over, currency, onClose }) {
  const lines = projects.map((p, i) => ({ key: p.id, label: p.name, accent: COLOURS[i] }));
  const points = over.map((o, i) => ({ from: o.from, to: o.to, ...Object.fromEntries(projects.map((p) => [p.id, p.over[i]?.health ?? null])) }));
  const measured = points.filter((d) => projects.some((p) => d[p.id] != null)).length;
  return (
    <Panel title={tr('Beside each other')} rank="main" level={2}>
      <div className="space-y-4">
        {measured > 1 && <AreaChart label={tr('Health of the projects over time')} data={points} series={lines} max={100} at={(d) => stretch(d.from, d.to)} />}
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead><tr><th scope="col" className="text-left"><span className="sr-only">{tr('Figure')}</span></th>{projects.map((p) => <th key={p.id} scope="col" className="num">{p.name}</th>)}</tr></thead>
            <tbody>
              {figures(currency).map((f) => {
                const best = ahead(projects, f);
                return (
                  <tr key={f.key}>
                    <th scope="row" className="text-left font-normal text-slate-400">{f.label}</th>
                    {projects.map((p) => {
                      const v = f.of(p);
                      return <td key={p.id} className="num">{v == null ? <span className="text-slate-500">—</span> : best?.includes(p.id) ? <span className="font-semibold text-good"><Icon name="check" label={tr('the best')} /> {f.say(v)}</span> : f.say(v)}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn-ghost" onClick={onClose}><Icon name="x" /> {tr('Stop comparing')}</button>
      </div>
    </Panel>
  );
}

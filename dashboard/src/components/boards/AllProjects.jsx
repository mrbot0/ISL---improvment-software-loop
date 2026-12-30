import { t as tr } from '../../i18n.js';
import { Sparkline } from '../charts.jsx';
import { Panel, TONE_TEXT, num, tone } from '../metrics/parts.jsx';
import { cash } from '../metrics/worth.js';
import { usePeriod } from '../period.js';
import { Resource } from '../Resource.jsx';
import Table from '../table/Table.jsx';
import { Ago, Pill } from '../ui.jsx';
import { STATE, stateOf, useAllProjects } from './projects.js';

const Unknown = () => <span className="text-slate-500">—</span>;

function Health({ p }) {
  if (p.health == null) return <Unknown />;
  const by = p.healthBefore == null ? 0 : p.health - p.healthBefore;
  const line = p.over.map((o) => o.health).filter((v) => v != null);
  return (
    <span className="inline-flex items-center gap-2">
      {line.length > 1 && <Sparkline data={line} width={56} height={18} label={tr('Health of {name}', { name: p.name })} />}
      <span><span className={TONE_TEXT[tone(p.health)]}>{p.health}</span>{by !== 0 && <span className="text-slate-500"> ({by > 0 ? '+' : '−'}{Math.abs(by)})</span>}</span>
    </span>
  );
}

/** Every project in a row, the ones that need somebody first. */
export function ProjectsTable({ data, actions, onOpen, plain }) {
  const { rows, money } = data;
  return (
    <Table id="all-projects" name={tr('All the projects')} rows={rows} actions={actions} onOpen={onOpen} plain={plain} columns={[
      { key: 'name', label: tr('Project'), main: true, filter: 'text' },
      { key: 'state', label: tr('Status'), filter: 'choice', raw: stateOf, value: (p) => tr(STATE[stateOf(p)][0]), render: (p) => { const [label, colour] = STATE[stateOf(p)]; return <div><Pill tone={colour}>{tr(label)}</Pill>{p.why.length > 0 && <div className="mt-1 text-note text-slate-400">{p.why.map(([, w]) => w).join(' · ')}</div>}</div>; } },
      { key: 'health', label: tr('Health'), num: true, render: (p) => <Health p={p} /> },
      { key: 'landed', label: tr('Changes kept'), num: true, total: 'sum', render: (p) => (p.landed == null ? <Unknown /> : num(p.landed)) },
      { key: 'undoneShare', label: tr('Undone'), num: true, render: (p) => (p.undoneShare == null ? <Unknown /> : `${p.undoneShare}%`) },
      { key: 'cost', label: tr('Cost'), num: true, total: 'sum', render: (p) => (p.cost == null ? <Unknown /> : cash(p.cost, money?.currency)), format: (n) => cash(n, money?.currency) },
      { key: 'backlog', label: tr('Still to do'), num: true, total: 'sum', off: plain, render: (p) => (p.backlog == null ? <Unknown /> : num(p.backlog)) },
      { key: 'last', label: tr('Last run'), num: true, off: plain, filter: 'date', value: (p) => p.last?.at ?? null, render: (p) => (p.last ? <Ago ts={p.last.at} /> : <Unknown />) },
    ]} />
  );
}

/** The same, as a panel of a dashboard. */
export default function AllProjectsPanel({ onNavigate }) {
  const [period] = usePeriod();
  const res = useAllProjects(period);
  return (
    <Panel title={tr('All the projects')} level={2} note={period.name} onOpen={() => onNavigate?.('portfolio')} openLabel={tr('Open')}>
      <Resource {...res} rows={3} isEmpty={(d) => !d?.rows.length} emptyIcon="projects" emptyTitle={tr('No projects yet')} emptyHint={tr('Add one to tell ISL which folder to work on.')}>
        {(d) => <ProjectsTable data={d} plain />}
      </Resource>
    </Panel>
  );
}

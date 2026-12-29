import { Figures, Kpi } from '../components/charts.jsx';
import Compared, { MOST_COMPARED } from '../components/boards/Compared.jsx';
import { ProjectsTable } from '../components/boards/AllProjects.jsx';
import { stateOf, useAllProjects } from '../components/boards/projects.js';
import { num, tone } from '../components/metrics/parts.jsx';
import { cash } from '../components/metrics/worth.js';
import Period from '../components/Period.jsx';
import { usePeriod } from '../components/period.js';
import { Resource } from '../components/Resource.jsx';
import { PageHeader } from '../components/ui.jsx';
import { useFilter } from '../filters.js';
import { t as tr } from '../i18n.js';

/**
 * All the projects on one page, for who answers for more than one. First the ones that need somebody, and why; then what
 * each did in the period. Two to four of them can be put beside each other.
 */
export default function Portfolio({ onSwitch, onNavigate, toast }) {
  const [period] = usePeriod();
  const res = useAllProjects(period);
  return (
    <div className="page">
      <PageHeader title={tr('All the projects')} subtitle={tr('How each project is, which ones need somebody, and what was done in the period.')}><Period compared /></PageHeader>
      <Resource {...res} shape="page" isEmpty={(d) => !d?.rows.length} emptyIcon="projects" emptyTitle={tr('No projects yet')} emptyHint={tr('Add one to tell ISL which folder to work on.')} emptyAction={{ label: tr('Go to the projects'), onClick: () => onNavigate?.('projects') }}>
        {(d) => <Together d={d} partly={res.partly} onSwitch={onSwitch} onNavigate={onNavigate} toast={toast} />}
      </Resource>
    </div>
  );
}

function Together({ d, partly, onSwitch, onNavigate, toast }) {
  const [beside, setBeside] = useFilter('beside', '', 400);
  const { rows, money } = d;
  const need = rows.filter((p) => p.why.length);
  const waiting = rows.reduce((n, p) => n + (p.waiting ?? 0), 0);
  const working = rows.filter((p) => stateOf(p) === 'working');
  const chosen = beside.split(',').map((id) => rows.find((p) => p.id === id)).filter(Boolean).slice(0, MOST_COMPARED);
  const t = money?.totals, was = money?.before;
  const open = async (p) => {
    if (p.id === d.active) { onNavigate('overview'); return; }
    try { await onSwitch(p.id); onNavigate('overview'); } catch (e) { toast?.(tr(e.message), { type: 'error' }); }
  };
  const compare = (some) => {
    if (some.length < 2) { toast?.(tr('Tick at least two projects'), { type: 'info' }); return false; }
    if (some.length > MOST_COMPARED) toast?.(tr('Four at a time: these are the first ones you ticked'), { type: 'info' });
    setBeside(some.slice(0, MOST_COMPARED).map((p) => p.id).join(','));
    return true;
  };
  return (
    <>
      <p className="text-lead text-slate-300">
        {need.length === 0 ? tr('No project needs anybody now.') : need.length === 1 ? tr('1 project needs somebody: {name}.', { name: need[0].name }) : tr('{n} projects need somebody.', { n: num(need.length) })}{' '}
        {working.length > 0 && (working.length === 1 ? tr('ISL is at work on {name}.', { name: working[0].name }) : tr('ISL is at work on {n} projects.', { n: num(working.length) }))}
      </p>
      {partly && <p role="alert" className="text-body text-warn">{tr('Some of the figures could not be read: they are shown as unknown.')}</p>}
      {t && (
        <Figures>
          <Kpi about="health-mean" label={tr('Average health')} value={t.health ?? '—'} unit={t.health == null ? null : '/ 100'} accent={tone(t.health)} icon="health" spark={money.over.map((o) => o.health).filter((v) => v != null)} />
          <Kpi about="landed" label={tr('Changes kept')} value={num(t.landed)} icon="check" change={{ now: t.landed, before: was.landed, better: 'up' }} />
          <Kpi about="cost" label={tr('What they cost')} value={cash(t.cost, money.currency)} icon="cost" change={{ now: t.cost, before: was.cost, format: (v) => cash(v, money.currency) }} />
          <Kpi about="waiting" label={tr('Waiting for somebody')} value={num(waiting)} sub={tr('reviews and questions, in every project')} accent={waiting ? 'warn' : 'slate'} icon="inbox" />
        </Figures>
      )}
      {chosen.length > 1 && <Compared projects={chosen} over={money?.over ?? []} currency={money?.currency} onClose={() => setBeside('')} />}
      <section className="card p-4" aria-label={tr('All the projects')}>
        <ProjectsTable data={d} onOpen={open} actions={rows.length > 1 ? [{ label: tr('Put them beside each other'), icon: 'compare', run: compare }] : undefined} />
      </section>
    </>
  );
}

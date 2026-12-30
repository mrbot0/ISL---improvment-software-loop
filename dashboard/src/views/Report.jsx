import { useState } from 'react';
import { api } from '../api.js';
import Board from '../components/boards/Board.jsx';
import { PANELS, panelOf } from '../components/boards/panels.jsx';
import { usePrint } from '../components/boards/usePrint.js';
import Icon from '../components/Icon.jsx';
import { Logo } from '../components/Logo.jsx';
import { when } from '../components/metrics/parts.jsx';
import { ABOUT } from '../components/numbers.js';
import Period from '../components/Period.jsx';
import { usePeriod } from '../components/period.js';
import { Field } from '../components/rules/parts.jsx';
import { PageHeader } from '../components/ui.jsx';
import { useCompanyLook } from '../companyLook.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { t as tr } from '../i18n.js';

const ALL = PANELS.filter((p) => p.paper);
/** What a report starts with, before one ticks anything else. */
export const KINDS = {
  project: { label: 'This project', panels: ['figures', 'health', 'runs', 'landed', 'debt', 'security'] },
  all: { label: 'All the projects', panels: ['projects', 'worth'] },
};
/** The figures a panel shows, to say at the end where they come from. */
const EXPLAINED = { figures: ['health', 'kept-share', 'hours', 'cost'], health: ['health'], runs: ['kept-share'], debt: ['debt-time'], projects: ['health', 'landed', 'undone-later', 'cost'], worth: ['worth', 'cost'], tokens: ['tokens'], landed: ['score-landed'], security: ['vulnerabilities', 'refused'] };
export const explained = (ids) => [...new Set(ids.flatMap((id) => EXPLAINED[id] ?? []))];

/**
 * A report for who does not open ISL: the period, the figures and what they mean, with the name and the logo of the company,
 * to be printed or saved as PDF by the browser. What is on the page is what goes on the paper.
 */
export default function Report({ project, user, context }) {
  const [period] = usePeriod();
  const look = useCompanyLook();
  const { data } = useResource('boards', api.boards, { interval: SAFETY_NET_MS });
  const [of, setOf] = useFilter('of', 'project');
  const [without, setWithout] = useState([]); // of the ones it starts with
  const [more, setMore] = useState([]);
  const [words, setWords] = useState('');
  const board = data?.boards.find((b) => b.id === of);
  const start = board ? board.panels.map((p) => p.id).filter((id) => panelOf(id)?.paper) : (KINDS[of] ?? KINDS.project).panels;
  const shown = [...start.filter((id) => !without.includes(id)), ...more.filter((id) => !start.includes(id))];
  const tick = (id, on) => (start.includes(id) ? setWithout(on ? without.filter((x) => x !== id) : [...without, id]) : setMore(on ? [...more, id] : more.filter((x) => x !== id)));
  const about = board ? board.name : of === 'all' ? tr('All the projects') : project?.name ?? 'ISL';
  const others = of !== 'project' && shown.some((id) => !panelOf(id).every); // beside the name of a dashboard one cannot tell whose the figures are
  const print = usePrint([look.name || 'ISL', about, period.name].join(' - ').replace(/[\\/:*?"<>|]/g, ' '));

  return (
    <div className="page">
      <div className="no-print space-y-4">
        <PageHeader title={tr('Report to print')} subtitle={tr('For who does not open ISL. The browser prints it, or saves it as PDF.')}>
          <Period />
          <button type="button" className="btn-primary" disabled={!shown.length} onClick={print}><Icon name="print" /> {tr('Print or save as PDF')}</button>
        </PageHeader>
        <section className="card-quiet grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" aria-label={tr('What goes in it')}>
          <div className="space-y-3">
            <Field label={tr('What it is about')}>
              <select className="input" value={board ? board.id : KINDS[of] ? of : 'project'} onChange={(e) => { setOf(e.target.value); setWithout([]); setMore([]); }}>
                {Object.entries(KINDS).map(([id, k]) => <option key={id} value={id}>{tr(k.label)}</option>)}
                {data?.boards.length > 0 && <optgroup label={tr('Dashboards')}>{data.boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>}
              </select>
            </Field>
            <Field label={tr('A few words at the top')} hint={tr('Not kept: they are only on this report.')}><textarea data-not-lost className="input min-h-[4.5rem]" maxLength={2000} value={words} onChange={(e) => setWords(e.target.value)} /></Field>
          </div>
          <fieldset className="min-w-0">
            <legend className="text-note font-medium text-slate-400">{tr('What goes in it')}</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {ALL.map((p) => <label key={p.id} className="flex items-center gap-2 text-body text-slate-300"><input type="checkbox" className="accent-pick" checked={shown.includes(p.id)} onChange={(e) => tick(p.id, e.target.checked)} /> {tr(p.title)}</label>)}
            </div>
          </fieldset>
        </section>
      </div>

      <article className="sheet" aria-label={tr('The report')}>
        <header className="flex flex-wrap items-center gap-4 border-b border-ink-700 pb-4">
          <Logo size={34} />
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-title font-semibold text-white">{about}</h2>
            <p className="text-body text-slate-400">{period.name}{period.name !== period.dates && <> · {period.dates}</>}</p>
            {others && project && <p className="text-note text-slate-500">{tr('Where a panel is about one project, it is {name}.', { name: project.name })}</p>}
          </div>
          <p className="text-note text-slate-500 sm:text-right">{tr('Made on {date}', { date: when(Date.now(), { dateStyle: 'long' }) })}<br />{tr('by {name}', { name: user?.name || user?.email })}</p>
        </header>
        {words.trim() && <p className="max-w-prose whitespace-pre-wrap break-words text-lead leading-relaxed text-slate-300">{words.trim()}</p>}
        {shown.length ? <Board paper panels={shown.map((id) => ({ id, wide: true }))} context={context} /> : <p className="text-body text-warn">{tr('Choose at least one panel.')}</p>}
        <Meaning ids={explained(shown)} />
      </article>
    </div>
  );
}

/** Whoever reads it on paper cannot press a button to know what a number means. */
function Meaning({ ids }) {
  if (!ids.length) return null;
  const NAMES = { health: 'Codebase health', 'kept-share': 'Runs that kept their changes', hours: 'Hours saved, estimated', cost: 'What they cost', 'debt-time': 'Technical debt', landed: 'Changes kept', 'undone-later': 'Changes undone later', worth: 'What they are worth', tokens: 'Tokens', 'score-landed': 'Average score', vulnerabilities: 'Vulnerabilities', refused: 'Dangerous changes refused' };
  return (
    <section className="break-inside-avoid border-t border-ink-700 pt-4">
      <h3 className="text-body font-medium text-slate-300">{tr('Where the numbers come from')}</h3>
      <dl className="mt-2 space-y-1 text-note leading-relaxed text-slate-400">
        {ids.map((id) => <div key={id}><dt className="inline font-medium text-slate-300">{tr(NAMES[id])}. </dt><dd className="inline">{tr(ABOUT[id].how)}</dd></div>)}
      </dl>
    </section>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { getLocale, t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { Panel, TONE_TEXT, num, took, tone } from '../metrics/parts.jsx';
import Period, { usePeriod } from '../Period.jsx';
import { Resource } from '../Resource.jsx';
import Chips from '../runs/Chips.jsx';
import { SavedTable } from '../Saved.jsx';

const WORK = {
  implement: 'Writing the changes', plan: 'Planning', survey: 'Looking for work', review: 'Review', security: 'Security', chat: 'Assistant',
  context: 'Reading the project', research: 'Research', documentation: 'Documentation', compliance: 'Rules', workbench: 'Boot check',
};
const ENOUGH = 5; // judged changes before a share says something

/** The best of a column, when there are at least two to choose from. */
const best = (models, value, wins) => {
  const known = models.map(value).filter((v) => v != null);
  return known.length > 1 && new Set(known).size > 1 ? wins(...known) : null;
};

/** The models on the same kind of work: how much of it is kept, how long it takes, what it costs. */
export default function ModelCompare() {
  const [days] = usePeriod();
  const res = useResource(`models-compare:${days}`, () => api.compareModels(days), { interval: SAFETY_NET_MS, keep: true });
  return (
    <Panel title={tr('Models side by side')} note={tr('on the same kind of work, in this project')}>
      <div className="mb-3"><Period /></div>
      <Resource {...res} rows={4} isEmpty={(d) => !d?.tasks?.length} emptyIcon="chart" emptyTitle={tr('Nothing to compare yet')} emptyHint={tr('It fills up as the agents work.')}>
        {(d) => <Tasks d={d} />}
      </Resource>
    </Panel>
  );
}

function Tasks({ d }) {
  const [chosen, setChosen] = useState(null);
  const task = d.tasks.find((x) => x.purpose === chosen) || d.tasks[0];
  const { models } = task;
  const quality = (m) => (m.quality?.decided >= ENOUGH ? m.quality.rate : null);
  const top = { quality: best(models, quality, Math.max), ms: best(models, (m) => m.msPerCall, Math.min), cost: best(models, (m) => m.costPerCall, Math.min) };
  const money = (v) => new Intl.NumberFormat(getLocale(), { style: 'currency', currency: d.currency || 'EUR', maximumSignificantDigits: 3 }).format(v);
  const genres = models.flatMap((m) => m.genres.map((g) => ({ ...g, model: m.model }))).sort((a, b) => a.genre.localeCompare(b.genre) || (b.rate ?? 0) - (a.rate ?? 0));
  const Best = () => <span className="ml-1 text-[11px] text-emerald-300">{tr('best')}</span>;
  return (
    <div className="space-y-3">
      <Chips label={tr('Kind of work')} value={task.purpose} onChange={setChosen} options={d.tasks.map((x) => ({ id: x.purpose, label: WORK[x.purpose] ? tr(WORK[x.purpose]) : say(x.purpose), count: num(x.calls) }))} />
      <SavedTable name={tr('Models side by side')}>
        <table className="w-full min-w-[620px] text-left text-[12px]">
          <thead>
            <tr className="text-[11px] text-slate-500">
              <th className="py-1.5 pr-3 font-medium">{tr('Model')}</th>
              <th className="pr-3 text-right font-medium">{tr('Changes kept')}</th>
              <th className="pr-3 text-right font-medium">{tr('Time for an answer')}</th>
              <th className="pr-3 text-right font-medium">{tr('Tokens a second')}</th>
              <th className="pr-3 text-right font-medium">{tr('Cost of an answer')}</th>
              <th className="text-right font-medium">{tr('No answer')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-800 tabular-nums text-slate-400">
            {models.map((m) => (
              <tr key={m.model}>
                <th scope="row" className="break-all py-2 pr-3 font-mono font-normal text-slate-200">{m.model}</th>
                <td className="pr-3 text-right">
                  {!m.quality?.decided ? '—' : m.quality.decided < ENOUGH
                    ? tr('{n} of {of}, too few to say', { n: m.quality.landed, of: m.quality.decided })
                    : <><span className={TONE_TEXT[tone(m.quality.rate)]}>{m.quality.rate}%</span> <span className="text-slate-500">{tr('of {n}', { n: m.quality.decided })}</span>{quality(m) === top.quality && <Best />}</>}
                </td>
                <td className="pr-3 text-right">{m.msPerCall == null ? '—' : <>{took(m.msPerCall)}{m.msPerCall === top.ms && <Best />}</>}</td>
                <td className="pr-3 text-right">{m.tokensPerSecond == null ? '—' : num(m.tokensPerSecond)}</td>
                <td className="pr-3 text-right">{m.costPerCall == null ? '—' : <>{money(m.costPerCall)}{m.costPerCall === top.cost && <Best />}</>}</td>
                <td className="text-right">{m.failed ? <span className="text-amber-300">{num(m.failed)}</span> : 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </SavedTable>
      <p className="text-[11px] text-slate-500">
        {models.some((m) => m.quality) ? tr('A change is kept when it passes the checks and enters the code. A model takes the blame only for its own mistakes, not for a run that ended for other reasons.') : tr('For this kind of work nobody judges the result afterwards: only times and costs are known.')}
        {models.every((m) => m.costPerCall == null) && ` ${tr('The cost appears when you give the models a price, in Governance.')}`}
      </p>
      {genres.length > 0 && (
        <details className="text-[12px]">
          <summary className="cursor-pointer text-slate-400">{tr('Kind by kind')}</summary>
          <SavedTable name={tr('Kind by kind')} className="mt-2">
            <table className="w-full text-left text-[12px]">
              <thead><tr className="text-[11px] text-slate-500"><th className="py-1 pr-3 font-medium">{tr('Kind of work')}</th><th className="pr-3 font-medium">{tr('Model')}</th><th className="text-right font-medium">{tr('Changes kept')}</th></tr></thead>
              <tbody className="divide-y divide-ink-800 text-slate-400">
                {genres.map((g) => <tr key={`${g.genre} ${g.model}`}><td className="break-all py-1 pr-3">{kindName(g.genre)}</td><td className="break-all pr-3 font-mono text-slate-300">{g.model}</td><td className="text-right tabular-nums">{tr('{n} of {of}', { n: g.landed, of: g.decided })}</td></tr>)}
              </tbody>
            </table>
          </SavedTable>
        </details>
      )}
    </div>
  );
}

const KINDS = { improvement: 'Improvement', feature: 'New feature', bugfix: 'Fix' };
function kindName(genre) {
  if (genre === '*') return tr('everything else');
  const [kind, ...area] = genre.split('/');
  return [KINDS[kind] ? tr(KINDS[kind]) : kind, area.join('/')].filter(Boolean).join(' · ');
}

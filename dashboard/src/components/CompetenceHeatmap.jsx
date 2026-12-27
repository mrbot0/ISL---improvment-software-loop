import { useMemo, useState } from 'react';
import { Empty } from './ui.jsx';
import { t as tr } from '../i18n.js';

/**
 * Agent by area: who should own THIS area?
 *
 * Colour says how often the changes landed, and how strong it is says how much evidence there is: one
 * attempt that went well is 100% and would otherwise outshine fifty attempts at 70%. Below the threshold
 * a square has no colour at all.
 */

const MIN_ATTEMPTS = 3;

/** Spelled out one by one: Tailwind only ships the classes it finds written in the source. */
const SHADE = {
  emerald: ['bg-emerald-500/20', 'bg-emerald-500/40', 'bg-emerald-500/70'],
  amber: ['bg-amber-500/20', 'bg-amber-500/40', 'bg-amber-500/70'],
  rose: ['bg-rose-500/20', 'bg-rose-500/40', 'bg-rose-500/70'],
};

/** Colour by land rate; intensity by how much evidence stands behind it. */
function cellStyle(cell) {
  if (!cell || !cell.attempts) return { className: 'bg-ink-800/40', title: tr('no attempts') };
  if (cell.attempts < MIN_ATTEMPTS) {
    return {
      className: 'bg-slate-600/20 text-slate-500',
      title: `${tr('{n} of {m} landed', { n: cell.landed, m: cell.attempts })}, ${tr('too few attempts to judge')}`,
    };
  }
  const r = cell.landRate ?? 0;
  const hue = r >= 0.6 ? 'emerald' : r >= 0.35 ? 'amber' : 'rose';
  // 3 attempts → faint, 12+ → full. Evidence, not rate, drives how loudly a cell speaks.
  const strength = Math.min(1, cell.attempts / 12);
  const idx = strength > 0.66 ? 2 : strength > 0.33 ? 1 : 0;
  return {
    className: `${SHADE[hue][idx]} text-slate-100`,
    title: tr('{n} of {m} landed', { n: cell.landed, m: cell.attempts }),
  };
}

export default function CompetenceHeatmap({ network, nameOf = (id) => id }) {
  const [picked, setPicked] = useState(null); // { agent, area }

  const { agents, areas, byPair } = useMemo(() => {
    const map = new Map();
    for (const c of network?.cells || []) map.set(`${c.agent}:${c.area}`, c);
    return {
      agents: network?.agents || [],
      areas: network?.areas || [],
      byPair: map,
    };
  }, [network]);

  if (!agents.length || !areas.length) {
    return <Empty icon="chart" title={tr('No competence data yet')} hint={tr('The map fills in as the agents work on the different parts of the project.')} />;
  }

  const cell = picked ? byPair.get(`${picked.agent}:${picked.area}`) : null;

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] table-fixed border-separate border-spacing-0.5 text-[11px]">
          <thead>
            <tr>
              <th scope="col" className="w-28 text-left font-normal text-slate-500">{tr('Agent')}</th>
              {areas.map((a) => (
                <th key={a} scope="col" className="px-1 pb-1 text-left font-normal text-slate-500">
                  <span className="block max-w-[70px] truncate" title={a}>{a}</span>
                </th>
              ))}
              <th scope="col" className="w-20 text-right font-normal text-slate-500">{tr('Everywhere')}</th>
            </tr>
          </thead>
          <tbody>
            {agents.map((row) => (
              <tr key={row.agent}>
                <th scope="row" className="max-w-[9rem] truncate pr-2 text-left font-normal text-slate-300" title={nameOf(row.agent)}>{nameOf(row.agent)}</th>
                {areas.map((area) => {
                  const c = byPair.get(`${row.agent}:${area}`);
                  const st = cellStyle(c);
                  const isPicked = picked?.agent === row.agent && picked?.area === area;
                  const said = `${nameOf(row.agent)} · ${area}: ${st.title}`;
                  return (
                    <td key={area} className="p-0">
                      <button
                        type="button"
                        aria-pressed={isPicked}
                        aria-label={said}
                        onClick={() => setPicked(isPicked ? null : { agent: row.agent, area })}
                        title={said}
                        className={`h-6 w-full rounded-sm text-[10px] ${st.className} ${isPicked ? 'ring-1 ring-sky-400' : ''}`}
                      >
                        {c?.attempts ? (c.attempts < MIN_ATTEMPTS ? '·' : `${Math.round((c.landRate ?? 0) * 100)}`) : ''}
                      </button>
                    </td>
                  );
                })}
                <td className="pl-2 text-right tabular-nums text-slate-400">
                  {row.attempts >= MIN_ATTEMPTS ? `${Math.round((row.landRate ?? 0) * 100)}%` : <span className="text-slate-500">{tr('n/a')}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-emerald-500/70" />{tr('60% or more')}</span>
        <span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-amber-500/70" />{tr('35 to 60%')}</span>
        <span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-rose-500/70" />{tr('less than 35%')}</span>
        <span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-slate-600/20" />{tr('fewer than {n} attempts, not judged', { n: MIN_ATTEMPTS })}</span>
        <span>{tr('The fainter the colour, the fewer the attempts.')}</span>
      </div>

      {picked && (
        <div role="status" className="rounded-lg border border-ink-800 bg-ink-950/50 px-3 py-2 text-[12px]">
          <p className="text-slate-300">{nameOf(picked.agent)} · {picked.area}</p>
          {cell?.attempts ? (
            <>
              <p className="mt-1 text-slate-400">{cell.attempts === 1 ? tr('{landed} landed / {failed} failed over 1 attempt', { landed: cell.landed, failed: cell.failed }) : tr('{landed} landed / {failed} failed over {n} attempts', { landed: cell.landed, failed: cell.failed, n: cell.attempts })}</p>
              {cell.attempts < MIN_ATTEMPTS && <p className="text-amber-300">{tr('Too few attempts to draw a conclusion.')}</p>}
            </>
          ) : <p className="mt-1 text-slate-500">{tr('This agent has never attempted work in this area.')}</p>}
        </div>
      )}
    </div>
  );
}

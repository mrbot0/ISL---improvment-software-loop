import { useState } from 'react';
import { Empty } from '../ui.jsx';
import { SavedTable } from '../Saved.jsx';
import { t as tr } from '../../i18n.js';

const STATUS = { pending: 'to improve', improving: 'In progress', improved: 'improved', deferred: 'Set aside' };
const PAGE = 8;

/** The parts of the code most worth improving, as measured: how tangled each one is and who depends on it. */
export default function BacklogHotspots({ functions }) {
  const [all, setAll] = useState(false);
  const top = functions.top;
  const shown = all ? top : top.slice(0, PAGE);
  return (
    <section className="card">
      <div className="px-4 py-3">
        <h3 className="text-[13px] font-medium text-slate-200">{tr('Code worth improving')}</h3>
        <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{tr('Measured on the code itself. The agents pick from here too: the most complicated and most used parts come first.')}</p>
      </div>
      {!top.length ? <Empty>{tr('The code has not been measured yet. The first run does it.')}</Empty> : (
        <SavedTable name={tr('Code worth improving')}>
          <table className="w-full min-w-[34rem] text-[12px]">
            <thead className="border-y border-ink-800 text-left text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2 font-normal">{tr('Name')}</th>
                <th scope="col" className="px-2 py-2 font-normal">{tr('File')}</th>
                <th scope="col" className="px-2 py-2 font-normal">{tr('Status')}</th>
                <th scope="col" className="px-2 py-2 text-right font-normal">{tr('Complexity')}</th>
                <th scope="col" className="px-2 py-2 text-right font-normal">{tr('Used by')}</th>
                <th scope="col" className="px-4 py-2 text-right font-normal">{tr('Weight')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((f) => (
                <tr key={f.id} className="border-b border-ink-800/60 last:border-0">
                  <th scope="row" className="px-4 py-2 text-left font-mono font-normal text-slate-200">{f.name}</th>
                  <td className="max-w-[16rem] truncate px-2 py-2 font-mono text-[11px] text-slate-500" title={f.path}>{f.path}</td>
                  <td className="px-2 py-2 text-slate-400">{STATUS[f.status] ? tr(STATUS[f.status]) : f.status}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-slate-400">{f.complexity}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-slate-400">{f.fanIn ?? '—'}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-slate-300">{f.weight}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SavedTable>
      )}
      {top.length > shown.length && <div className="border-t border-ink-800 px-4 py-2.5"><button type="button" className="btn-ghost" onClick={() => setAll(true)}>{tr('Show {n} more', { n: top.length - shown.length })}</button></div>}
    </section>
  );
}

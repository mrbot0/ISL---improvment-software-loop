import { Empty } from '../ui.jsx';
import Table from '../table/Table.jsx';
import { t as tr } from '../../i18n.js';

const STATUS = { pending: 'to improve', improving: 'In progress', improved: 'improved', deferred: 'Set aside' };

/** The parts of the code most worth improving, as measured: how tangled each one is and who depends on it. */
export default function BacklogHotspots({ functions }) {
  const top = functions.top;
  return (
    <section className="card">
      <div className="px-4 py-3">
        <h3 className="text-lead font-medium text-slate-200">{tr('Code worth improving')}</h3>
        <p className="mt-0.5 text-body leading-relaxed text-slate-500">{tr('Measured on the code itself. The agents pick from here too: the most complicated and most used parts come first.')}</p>
      </div>
      {!top.length ? <Empty>{tr('The code has not been measured yet. The first run does it.')}</Empty> : (
        <Table id="hotspots" name={tr('Code worth improving')} rows={top} step={8} columns={[
          { key: 'name', label: tr('Name'), main: true, className: 'font-mono' },
          { key: 'path', label: tr('File'), className: 'break-all font-mono text-note' },
          { key: 'status', label: tr('Status'), raw: (f) => f.status, value: (f) => (STATUS[f.status] ? tr(STATUS[f.status]) : f.status), filter: 'choice' },
          { key: 'complexity', label: tr('Complexity'), num: true },
          { key: 'fanIn', label: tr('Used by'), num: true },
          { key: 'weight', label: tr('Weight'), num: true },
        ]} />
      )}
    </section>
  );
}

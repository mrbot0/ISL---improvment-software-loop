import { accentRgb } from '../charts.jsx';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';

/** The two branches, and how far the second is behind. */
export default function PipelineStages({ deploy: d, base }) {
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="mb-4 text-sm font-semibold text-white">{tr('From the work branch to the release')}</h2>
      <div className="flex items-center justify-between">
        <Stage label={tr('Work branch')} sub={d.workBranch} sha={d.workSha} accent="sky" />
        <div className="flex shrink-0 flex-col items-center gap-1 px-2 sm:px-4">
          <span className="text-lg text-slate-600"><Icon name="right" /></span>
          {d.ahead > 0 && (
            <span className="rounded-full bg-amber-500/20 px-1.5 text-[10px] font-bold text-amber-300" title={tr('commits waiting to be released')}>+{d.ahead}</span>
          )}
        </div>
        <Stage label={tr('Release branch')} sub={base} sha={d.mainSha} accent="emerald" />
      </div>
    </section>
  );
}

const Stage = ({ label, sub, sha, accent }) => (
  <div className="min-w-0 flex-1 rounded-xl border p-3 text-center sm:p-4" style={{ borderColor: accentRgb(accent, 0.33) }}>
    <div className="text-[13px] font-semibold text-white">{label}</div>
    <div className="truncate text-[11px] text-slate-500" title={sub}>{sub}</div>
    <code className="mt-1 block truncate font-mono text-[11px]" style={{ color: accentRgb(accent) }}>{sha || '—'}</code>
  </div>
);

import { t as tr } from '../../i18n.js';
import { accentRgb } from '../charts.jsx';
import Icon from '../Icon.jsx';
import { AGENT_META } from '../ui.jsx';
import { elapsed } from './words.js';

const TONE = { done: 'emerald', failed: 'rose', running: 'sky' };
const MARK = { done: ['check', 'landed'], failed: ['x', 'did not land'], running: ['refresh', 'in progress'] };

/**
 * When each task began and ended, from the first one on. A run from before the real beginning was written down has
 * all its tasks beginning together: those began, at the earliest, when the group before them had finished.
 */
export function barsOf(tasks, waves, now = Date.now()) {
  const timed = (tasks || []).map((t, index) => ({ ...t, index })).filter((t) => t.startedAt && t.status !== 'pending');
  if (!timed.length) return null;
  const groupOf = new Map((waves || []).flatMap((w) => w.tasks.map((i) => [i, w.wave])));
  const waits = new Map((waves || []).flatMap((w) => (w.waits || []).map((x) => [x.index, x])));
  const endOf = (t) => t.finishedAt || now;
  const rows = timed.map((t) => {
    const group = groupOf.get(t.index) ?? 1;
    const before = timed.filter((o) => (groupOf.get(o.index) ?? 1) < group).map(endOf);
    return { ...t, group, from: Math.min(endOf(t), Math.max(t.startedAt, ...before)), to: endOf(t), wait: waits.get(t.index) ?? null };
  }).sort((a, b) => a.from - b.from || a.index - b.index);
  const start = Math.min(...rows.map((r) => r.from));
  return { rows, start, length: Math.max(1, Math.max(...rows.map((r) => r.to)) - start) };
}

function why({ why: reason, for: other, file }, tasks) {
  const title = tasks[other]?.title || tr('task {n}', { n: (other ?? 0) + 1 });
  if (reason === 'after') return tr('It waited for "{title}": it comes after that one.', { title });
  if (reason === 'file') return tr('It waited for "{title}": both change {file}.', { title, file });
  if (reason === 'alone') return other == null ? tr('It waited because it does not say which files it changes, so it goes by itself.') : tr('It waited for "{title}", which does not say which files it changes and goes by itself.', { title });
  return tr('It waited for a free place: as many as allowed were already working.');
}

/** Who worked together, who waited, and why. */
export default function TaskTimeline({ tasks, waves, savedMs }) {
  const chart = barsOf(tasks, waves);
  if (!chart || chart.rows.length < 2) return null;
  const at = (ms) => `${((ms - chart.start) / chart.length) * 100}%`;
  return (
    <section className="border-b border-ink-800 px-4 py-3">
      <h3 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-[12px] font-medium text-slate-300">
        {tr('Who worked when')}
        {savedMs > 1000 && <span className="font-normal text-emerald-300">{tr('about {n} seconds saved by working together', { n: Math.round(savedMs / 1000) })}</span>}
        <span className="ml-auto font-mono text-[11px] font-normal tabular-nums text-slate-500">{elapsed(chart.length)}</span>
      </h3>
      <ol className="space-y-2">
        {chart.rows.map((r) => {
          const [icon, label] = MARK[r.status] || ['circle', 'to do'];
          const tone = TONE[r.status] || 'slate';
          return (
            <li key={r.id ?? r.index} className="grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
              <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate-300" title={r.title}>
                <Icon name={AGENT_META[r.agent]?.icon} className={AGENT_META[r.agent]?.tint} /> <span className="truncate">{r.title}</span>
              </p>
              <div className="flex items-center gap-2">
                <div className="relative h-3 flex-1 rounded-sm bg-ink-800" aria-hidden="true">
                  <span className="absolute inset-y-0 rounded-sm" style={{ left: at(r.from), width: `max(3px, ${((r.to - r.from) / chart.length) * 100}%)`, background: accentRgb(tone, 0.65) }} />
                </div>
                <span className="flex w-20 shrink-0 items-center justify-end gap-1 font-mono text-[11px] tabular-nums text-slate-400"><span style={{ color: accentRgb(tone) }}><Icon name={icon} label={tr(label)} /></span> {elapsed(r.to - r.from)}</span>
              </div>
              {r.wait && <p className="text-[11px] text-slate-500 sm:col-start-2">{why(r.wait, tasks)}</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

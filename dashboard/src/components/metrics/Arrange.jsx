import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';

/** The panels in the order the person gave them. One that ISL added later goes at the end, and is shown. */
export function arranged(panels, { order = [], hidden = [] } = {}) {
  const place = (p) => { const i = order.indexOf(p.id); return i < 0 ? order.length + panels.indexOf(p) : i; };
  return [...panels].sort((a, b) => place(a) - place(b)).map((p) => ({ ...p, off: hidden.includes(p.id) }));
}

export default function Arrange({ panels, onChange, onReset, onClose }) {
  const say = (list) => onChange({ order: list.map((p) => p.id), hidden: list.filter((p) => p.off).map((p) => p.id) });
  const move = (i, by) => { const next = [...panels]; [next[i], next[i + by]] = [next[i + by], next[i]]; say(next); };
  return (
    <section className="card p-4" aria-label={tr('Arrange this page')}>
      <p className="text-[12px] text-slate-400">{tr('Choose what to see here and in which order. It follows your account on every computer.')}</p>
      <ol className="mt-3 divide-y divide-ink-800">
        {panels.map((p, i) => (
          <li key={p.id} className="flex items-center gap-2 py-1.5 text-[13px]">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-slate-200">
              <input type="checkbox" className="accent-brand" checked={!p.off} onChange={() => say(panels.map((q) => (q.id === p.id ? { ...q, off: !q.off } : q)))} />
              <span className="truncate">{tr(p.title)}</span>
            </label>
            <button type="button" className="btn-ghost h-8 px-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label={tr('Move "{title}" up', { title: tr(p.title) })}><Icon name="up" /></button>
            <button type="button" className="btn-ghost h-8 px-2" disabled={i === panels.length - 1} onClick={() => move(i, 1)} aria-label={tr('Move "{title}" down', { title: tr(p.title) })}><Icon name="down" /></button>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary" onClick={onClose}>{tr('Done')}</button>
        <button type="button" className="btn-ghost" onClick={onReset}>{tr('As it was at the beginning')}</button>
      </div>
    </section>
  );
}

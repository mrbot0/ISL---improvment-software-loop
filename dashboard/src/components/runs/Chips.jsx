/** A row of filters: one is always on. `options` = [{ id, label, count, hint }], already in the reader's language. */
export default function Chips({ label, value, options, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          title={o.hint}
          className={`rounded-lg px-2.5 py-1 text-[12px] transition-colors ${value === o.id ? 'bg-ink-700 text-white' : 'text-slate-400 hover:bg-ink-800 hover:text-slate-200'}`}
        >
          {o.label}{o.count != null && <span className="ml-1.5 tabular-nums text-slate-500">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

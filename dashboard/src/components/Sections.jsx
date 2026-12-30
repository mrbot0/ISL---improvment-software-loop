import { useMedia } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { leaving } from '../unsaved.js';

/**
 * A page made of many parts: their names on the left, in groups, and the chosen part beside them. Seventeen names in a
 * row were read one by one every time; in groups, one looks only where the answer can be. On a narrow screen the names
 * are a list to choose from.
 *
 * `groups`: [{ title, items: [{ id, label, note }] }], with the words in English; `note` is already said.
 */
export default function Sections({ label, groups, current, onGo: onChange, children }) {
  const onGo = (id) => { if (id !== current) leaving(() => onChange(id)); };
  const narrow = useMedia('(max-width: 1023px)');
  const shown = groups.filter((g) => g.items.length);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6">
      {narrow ? (
        <label className="block text-body text-slate-400">
          {label}
          <select className="input mt-1" value={current ?? ''} onChange={(e) => onGo(e.target.value)}>
            {shown.map((g) => (
              <optgroup key={g.title} label={tr(g.title)}>
                {g.items.map((it) => <option key={it.id} value={it.id}>{[tr(it.label), it.note].filter(Boolean).join(' · ')}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
      ) : (
        <nav aria-label={label} className="sticky top-0 max-h-[calc(100dvh-9rem)] overflow-y-auto">
          {shown.map((g) => (
            <div key={g.title} className="mb-4">
              <h3 className="px-2 pb-1 text-note font-medium text-slate-500">{tr(g.title)}</h3>
              <ul className="space-y-1">
                {g.items.map((it) => (
                  <li key={it.id}>
                    <button
                      type="button" aria-current={it.id === current || undefined} onClick={() => onGo(it.id)}
                      className={`w-full rounded-lg px-2 py-1.5 text-left text-body transition-colors ${it.id === current ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}
                    >
                      {tr(it.label)}
                      {it.note && <span className="ml-1.5 text-warn">· {it.note}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      )}
      <div className="min-w-0 space-y-4">{children}</div>
    </div>
  );
}

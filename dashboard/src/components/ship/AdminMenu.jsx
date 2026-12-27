import { useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { UNHIDEABLE, navCatalog } from '../../nav.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { CardHead, Spinner } from '../ui.jsx';
import { useAction } from './useAction.js';
import { t as tr } from '../../i18n.js';

/** What everybody sees in the menu, under which name, and where the dashboard opens. */
export default function AdminMenu({ onSaved }) {
  const res = useResource('admin:dashboard-config', api.adminDashboardConfig);
  return (
    <Resource {...res} isEmpty={(d) => !d} rows={6}>
      {(saved) => <Editor saved={saved} onSaved={() => { res.refetch(); onSaved?.(); }} />}
    </Resource>
  );
}

/**
 * What is hidden is a TAB: a page disappears with its last one. So the switch of a page acts on all its tabs,
 * and each tab has its own. Two of them can never be hidden, or nobody could find the way back.
 */
function Editor({ saved, onSaved }) {
  const catalog = useMemo(() => navCatalog(true), []);
  const pages = catalog.flatMap((g) => g.items);
  const [hidden, setHidden] = useState(() => new Set(saved.hidden || []));
  // A name equal to the standard one is not a new name: stored, it would stay in English for everyone.
  const clean = (all) => {
    const items = [...pages, ...pages.flatMap((p) => p.tabs)];
    return Object.fromEntries(Object.entries(all || {}).filter(([id, v]) => v?.trim() && !items.some((it) => it.id === id && it.label === v.trim())));
  };
  const [labels, setLabels] = useState(() => clean(saved.labels));
  const [home, setHome] = useState(saved.defaultView || 'overview');
  const [busy, run] = useAction();
  const toast = useToast();

  const visible = (tab) => UNHIDEABLE.has(tab.id) || !hidden.has(tab.id);
  const show = (tabs, on) => setHidden((h) => {
    const next = new Set(h);
    tabs.filter((t) => !UNHIDEABLE.has(t.id)).forEach((t) => (on ? next.delete(t.id) : next.add(t.id)));
    return next;
  });
  const nameOf = (item) => labels[item.id]?.trim() || tr(item.label);
  const doors = pages.filter((p) => p.tabs.some(visible)).map((p) => ({ id: p.tabs.find(visible).id, label: nameOf(p) }));
  const other = !doors.some((x) => x.id === home) && pages.flatMap((p) => p.tabs).find((t) => t.id === home && visible(t));
  if (other) doors.push({ id: other.id, label: nameOf(other) });
  const start = doors.some((x) => x.id === home) ? home : 'overview';

  const save = async () => {
    const r = await run('save', () => api.saveDashboardConfig({ hidden: [...hidden], labels: clean(labels), defaultView: start }));
    if (!r) return;
    toast(tr('The menu has changed for everyone'), { type: 'success' });
    onSaved();
  };

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="block min-w-0 flex-1 text-[12px] text-slate-400">
          {tr('The dashboard opens on')}
          <select value={start} onChange={(e) => setHome(e.target.value)} className="input mt-1 max-w-xs">
            {doors.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
        <button type="button" disabled={!!busy} onClick={save} className="btn-primary">{busy && <Spinner />} {tr('Save')}</button>
      </div>
      <p className="text-[12px] text-slate-500">{tr('Untick what people do not need, or give it another name. It changes for everyone. It hides a page, it does not protect it: for that there are roles.')}</p>

      {catalog.map((g) => (
        <section key={g.title} className="card">
          <CardHead title={tr(g.title)} />
          <ul className="divide-y divide-ink-800">
            {g.items.map((p) => {
              const on = p.tabs.filter(visible).length;
              return (
                <li key={p.id} className="px-3 py-2.5 text-[12px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex min-h-[1.5rem] min-w-0 flex-1 items-center gap-2 text-slate-200">
                      <input type="checkbox" checked={on > 0} disabled={p.tabs.some((t) => UNHIDEABLE.has(t.id))} onChange={(e) => show(p.tabs, e.target.checked)} />
                      <span className="text-slate-500"><Icon name={p.icon} /></span>
                      {tr(p.label)}
                    </label>
                    <input
                      className="input w-44 py-1 text-[12px]"
                      aria-label={tr('Another name for {page}', { page: tr(p.label) })}
                      placeholder={tr('Another name')}
                      value={labels[p.id] || ''}
                      onChange={(e) => { const v = e.target.value; setLabels((l) => ({ ...l, [p.id]: v })); }}
                    />
                  </div>
                  {p.tabs.length > 1 && (
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 pl-6">
                      {p.tabs.map((t) => (
                        <label key={t.id} className="flex min-h-[1.5rem] items-center gap-1.5 text-[11px] text-slate-400" title={UNHIDEABLE.has(t.id) ? tr('Always visible') : undefined}>
                          <input type="checkbox" checked={visible(t)} disabled={UNHIDEABLE.has(t.id)} onChange={(e) => show([t], e.target.checked)} />
                          {tr(t.label)}
                        </label>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

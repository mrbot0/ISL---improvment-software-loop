import { useState } from 'react';
import { whereNow } from '../../filters.js';
import { t as tr } from '../../i18n.js';
import { usePref } from '../../prefs.js';
import Icon from '../Icon.jsx';
import Menu from '../Menu.jsx';

const MOST = 30;

/** Pages with their filters, kept under a name. They are the person's own and follow them on every computer. */
export default function SavedViews({ title }) {
  const [views, setViews] = usePref('views', []);
  const [name, setName] = useState('');
  const save = (e) => {
    e.preventDefault();
    const called = name.trim() || title;
    setViews([...views.filter((v) => v.name !== called), { name: called, to: whereNow() || 'overview' }].slice(-MOST));
    setName('');
  };
  return (
    <Menu trigger={<Icon name="pin" />} label={tr('Saved views')} className="btn-ghost h-8 px-2" panelClass="w-72" align="right">
      {(close) => (
        <div className="p-2 text-[12px]">
          {!views.length && <p className="px-2 py-1.5 text-slate-500">{tr('A page with the filters you use every day, under a name of yours.')}</p>}
          <ul>
            {views.map((v) => (
              <li key={v.name} className="flex items-center gap-1">
                <a href={`#/${v.to}`} onClick={() => close()} className="min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-slate-200 hover:bg-ink-800">{v.name}</a>
                <button type="button" className="btn-ghost h-7 px-1.5" aria-label={tr('Remove {name}', { name: v.name })} onClick={() => setViews(views.filter((o) => o !== v))}><Icon name="x" /></button>
              </li>
            ))}
          </ul>
          <form onSubmit={save} className="mt-1 flex items-end gap-2 border-t border-ink-800 px-2 pt-2">
            <label className="min-w-0 flex-1 text-slate-400">{tr('Keep this page as')}
              <input className="input mt-1" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={title} />
            </label>
            <button type="submit" className="btn-primary">{tr('Save')}</button>
          </form>
        </div>
      )}
    </Menu>
  );
}

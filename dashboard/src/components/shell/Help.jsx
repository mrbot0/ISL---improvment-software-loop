import Icon from '../Icon.jsx';
import Menu, { MenuItem, MenuLine } from '../Menu.jsx';
import { t as tr } from '../../i18n.js';

/** Help, always in the same place: what this page is for, its keys, and somebody to ask. */
export default function Help({ page, tab, onShortcuts, onChat }) {
  return (
    <Menu align="right" className="btn-ghost h-8 px-2" panelClass="w-72" label={tr('Help')} trigger={<Icon name="help" />}>
      {(close) => (
        <>
          {tab && (
            <div className="px-2 pb-1 pt-1.5">
              <p className="font-medium text-slate-200">{tr(tab.label)}</p>
              <p className="mt-0.5 leading-relaxed text-slate-400 first-letter:uppercase">{tr(tab.hint)}.</p>
              {page.tabs.length > 1 && (
                <ul className="mt-1.5 space-y-1 text-note text-slate-500">
                  {page.tabs.filter((t) => t !== tab).map((t) => <li key={t.id}><a href={`#/${t.id}`} onClick={() => close()} className="text-slate-300 hover:underline">{tr(t.label)}</a>: {tr(t.hint)}</li>)}
                </ul>
              )}
            </div>
          )}
          <MenuLine />
          <MenuItem icon="keyboard" label={tr('Keyboard shortcuts')} onClick={() => { close(); onShortcuts(); }} />
          {onChat && <MenuItem icon="chat" label={tr('Ask Alfred')} hint={tr('He knows this project and what is on the page.')} onClick={() => { close(); onChat(); }} />}
        </>
      )}
    </Menu>
  );
}

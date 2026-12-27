import { useEffect, useRef } from 'react';
import Icon from '../Icon.jsx';
import { Logo, LogoMark } from '../Logo.jsx';
import ProjectSwitcher from '../ProjectSwitcher.jsx';
import UserMenu from './UserMenu.jsx';
import { Count } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

/**
 * The main menu. On a wide screen it can be reduced to icons, and stays the way it was left; on a narrow
 * one it is a drawer over the page.
 */
export default function Sidebar({ groups, page, badges, onGo, open, onClose, collapsed, onToggleCollapsed, onSearch, onChat, chatOpen, switcher, account }) {
  // The drawer always shows the words: there is room, and an icon alone has no tooltip on a touch screen.
  const narrow = collapsed && !open;
  // On a short window the last pages are below the fold: opening one from a link must still show where it is.
  const list = useRef(null);
  useEffect(() => { list.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest' }); }, [page]);
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={onClose} aria-hidden="true" />}
      {/* No transform on a wide screen, not even a null one: it would keep the menus of the bar under the page. */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex shrink-0 flex-col border-r border-ink-800 bg-ink-950 transition-transform lg:static lg:z-auto lg:visible lg:transform-none ${narrow ? 'lg:w-16' : 'lg:w-60'} w-60 ${open ? 'translate-x-0' : 'invisible -translate-x-full'}`}
      >
        <div className={`flex items-center py-3.5 ${narrow ? 'justify-center' : 'justify-between pl-4 pr-2'}`}>
          {narrow ? <LogoMark size={28} /> : <Logo />}
          {!narrow && (
            <button type="button" onClick={open ? onClose : onToggleCollapsed} aria-label={open ? tr('Close menu') : tr('Collapse menu')} title={open ? tr('Close menu') : tr('Collapse menu')} className="rounded-lg p-1.5 text-slate-500 hover:bg-ink-800 hover:text-slate-200">
              <Icon name={open ? 'x' : 'sidebar'} />
            </button>
          )}
        </div>

        <div className={`space-y-2 pb-3 ${narrow ? 'px-2' : 'px-3'}`}>
          <ProjectSwitcher {...switcher} collapsed={narrow} />
          <button
            type="button"
            onClick={onSearch}
            aria-label={tr('Search or run…')}
            title={narrow ? tr('Search or run…') : undefined}
            className={`flex w-full items-center gap-2 rounded-lg border border-ink-800 text-[12px] text-slate-500 transition-colors hover:border-ink-700 hover:bg-ink-900 hover:text-slate-300 ${narrow ? 'justify-center py-2' : 'px-2.5 py-1.5'}`}
          >
            <Icon name="search" />
            {!narrow && <><span className="flex-1 text-left">{tr('Search or run…')}</span><kbd>Ctrl K</kbd></>}
          </button>
        </div>

        <nav ref={list} aria-label={tr('Main menu')} className={`flex-1 overflow-y-auto overflow-x-hidden pb-2 ${narrow ? 'px-2' : 'px-3'}`}>
          {groups.map((group, gi) => (
            <div key={group.title} className={narrow ? (gi ? 'mt-1.5 border-t border-ink-800 pt-1.5' : '') : 'mb-3'}>
              {!narrow && <h2 className="px-2 pb-1 text-[11px] font-medium text-slate-500">{tr(group.title)}</h2>}
              <ul className="space-y-0.5">
                {group.items.map((n) => {
                  const on = page === n.id;
                  const badge = badges[n.id];
                  const label = tr(n.label);
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => onGo(n.id)}
                        aria-current={on ? 'page' : undefined}
                        aria-label={narrow ? label : undefined}
                        title={narrow ? label : undefined}
                        className={`relative flex w-full items-center gap-2.5 rounded-lg text-[13px] transition-colors ${narrow ? 'justify-center py-2' : 'px-2 py-1.5'} ${
                          on ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'
                        }`}
                      >
                        {on && <span className={`absolute inset-y-1.5 w-0.5 rounded-full bg-brand ${narrow ? '-left-2' : '-left-3'}`} aria-hidden="true" />}
                        <span className={on ? 'text-brand-light' : 'text-slate-500'}><Icon name={n.icon} /></span>
                        {!narrow && <span className="flex-1 truncate text-left">{label}</span>}
                        {badge && <Count {...badge} className={narrow ? 'absolute right-0.5 top-0.5' : ''} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className={`space-y-1 border-t border-ink-800 py-2 ${narrow ? 'px-2' : 'px-3'}`}>
          {onChat && <button
            type="button"
            onClick={onChat}
            aria-expanded={chatOpen}
            aria-label={tr('Alfred, your assistant')}
            title={tr('Alfred, your assistant')}
            className={`flex w-full items-center gap-2.5 rounded-lg text-[13px] transition-colors ${narrow ? 'justify-center py-2' : 'px-2 py-1.5'} ${chatOpen ? 'bg-brand/15 text-brand-light' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}
          >
            <Icon name="chat" />{!narrow && 'Alfred'}
          </button>}
          <UserMenu {...account} collapsed={narrow} />
          {narrow && (
            <button type="button" onClick={onToggleCollapsed} aria-label={tr('Expand menu')} title={tr('Expand menu')} className="flex w-full justify-center rounded-lg py-2 text-slate-500 hover:bg-ink-900 hover:text-slate-200">
              <Icon name="sidebar" />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}

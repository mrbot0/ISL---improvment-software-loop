import { useEffect, useRef } from 'react';
import Icon from '../Icon.jsx';
import { Logo, LogoMark } from '../Logo.jsx';
import ProjectSwitcher from '../ProjectSwitcher.jsx';
import UserMenu from './UserMenu.jsx';
import { Count } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { usePref } from '../../prefs.js';

const NONE = { closed: [] };
const idOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/**
 * The main menu. On a wide screen it can be reduced to icons, and stays the way it was left; on a narrow
 * one it is a drawer over the page. A group that somebody never uses can be closed: it still says what waits
 * in it, and the page one is on is never hidden.
 */
export default function Sidebar({ groups, page, badges, onGo, open, onClose, collapsed, onToggleCollapsed, onChat, chatOpen, switcher, account }) {
  // The drawer always shows the words: there is room, and an icon alone has no tooltip on a touch screen.
  const narrow = collapsed && !open;
  // On a short window the last pages are below the fold: opening one from a link must still show where it is.
  const list = useRef(null);
  useEffect(() => { list.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest' }); }, [page]);
  const [{ closed }, setMenu] = usePref('menu', NONE);
  const [favourites] = usePref('views', []);
  const turn = (id) => setMenu({ closed: closed.includes(id) ? closed.filter((x) => x !== id) : [...closed, id] });
  const group = (title, children, waits) => {
    const id = idOf(title);
    return <Group key={title} title={title} first={title === groups[0]?.title} narrow={narrow} shut={closed.includes(id)} onTurn={() => turn(id)} waits={waits}>{children}</Group>;
  };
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

        <div className={`pb-3 ${narrow ? 'px-2' : 'px-3'}`}><ProjectSwitcher {...switcher} collapsed={narrow} /></div>

        <nav ref={list} aria-label={tr('Main menu')} className={`flex-1 overflow-y-auto overflow-x-hidden pb-2 ${narrow ? 'px-2' : 'px-3'}`}>
          {!narrow && favourites.length > 0 && group('Favourites', (shut) => (shut ? [] : favourites).map((v) => (
            <li key={v.name}>
              <a href={`#/${v.to}`} onClick={onClose} title={v.name} className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-lead text-slate-400 transition-colors hover:bg-ink-900 hover:text-slate-200">
                <span className="text-slate-500"><Icon name="pin" /></span><span className="min-w-0 flex-1 truncate">{v.name}</span>
              </a>
            </li>
          )))}
          {groups.map((g) => group(g.title, (shut) => g.items.filter((n) => !shut || n.id === page).map((n) => (
            <Page key={n.id} page={n} on={page === n.id} badge={badges[n.id]} narrow={narrow} onGo={onGo} />
          )), sum(g.items.filter((n) => n.id !== page).map((n) => badges[n.id]))))}
        </nav>

        <div className={`space-y-1 border-t border-ink-800 py-2 ${narrow ? 'px-2' : 'px-3'}`}>
          {onChat && <button
            type="button"
            onClick={onChat}
            aria-expanded={chatOpen}
            aria-label={tr('Alfred, your assistant')}
            title={tr('Alfred, your assistant')}
            className={`flex w-full items-center gap-3 rounded-lg text-lead transition-colors ${narrow ? 'justify-center py-2' : 'px-2 py-1.5'} ${chatOpen ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}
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

/** What waits in the pages of a closed group, in one number with the colour of the most urgent. */
function sum(badges) {
  const some = badges.filter(Boolean);
  return some.length ? { n: some.reduce((n, b) => n + b.n, 0), tone: ['alert', 'warn', 'info'].find((t) => some.some((b) => b.tone === t)) } : null;
}

/** Reduced to icons there is no title to press, so every group is open. */
function Group({ title, first, narrow, shut, onTurn, waits, children }) {
  if (narrow) return <div className={first ? '' : 'mt-1.5 border-t border-ink-800 pt-1.5'}><ul className="space-y-1">{children(false)}</ul></div>;
  const items = children(shut);
  return (
    <div className="mb-3">
      <h2>
        <button type="button" aria-expanded={!shut} onClick={onTurn} className="flex w-full items-center gap-2 rounded px-2 pb-1 text-left text-note font-medium text-slate-500 hover:text-slate-300">
          <span className="flex-1 truncate">{tr(title)}</span>
          {shut && waits && <Count {...waits} />}
          <Icon name={shut ? 'chevron-right' : 'chevron-down'} size="0.9em" />
        </button>
      </h2>
      {items.length > 0 && <ul className="space-y-1">{items}</ul>}
    </div>
  );
}

function Page({ page, on, badge, narrow, onGo }) {
  const label = tr(page.label);
  return (
    <li>
      <button
        type="button"
        onClick={() => onGo(page.id)}
        aria-current={on ? 'page' : undefined}
        aria-label={narrow ? label : undefined}
        title={narrow ? label : undefined}
        className={`relative flex w-full items-center gap-3 rounded-lg text-lead transition-colors ${narrow ? 'justify-center py-2' : 'px-2 py-1.5'} ${
          on ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'
        }`}
      >
        {on && <span className={`absolute inset-y-1.5 w-0.5 rounded-full bg-brand ${narrow ? '-left-2' : '-left-3'}`} aria-hidden="true" />}
        <span className={on ? 'text-white' : 'text-slate-500'}><Icon name={page.icon} /></span>
        {!narrow && <span className="flex-1 truncate text-left">{label}</span>}
        {badge && <Count {...badge} className={narrow ? 'absolute right-0.5 top-0.5' : ''} />}
      </button>
    </li>
  );
}

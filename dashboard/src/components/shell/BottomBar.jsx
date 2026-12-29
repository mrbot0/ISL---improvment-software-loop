import Icon from '../Icon.jsx';
import { Count } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

const MOST = 4;

/** On a phone the menu is behind a button at the top, out of reach of the thumb: the first pages are here. */
export default function BottomBar({ pages, page, badges, onGo, onMenu }) {
  const item = 'relative flex min-h-[3.25rem] min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-note';
  return (
    <nav aria-label={tr('Main pages')} className="flex shrink-0 border-t border-ink-800 bg-ink-950 lg:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {pages.filter((p) => !p.desk).slice(0, MOST).map((p) => (
        <button key={p.id} type="button" onClick={() => onGo(p.id)} aria-current={page === p.id ? 'page' : undefined} className={`${item} ${page === p.id ? 'font-medium text-white' : 'text-slate-400'}`}>
          <span className={`text-title ${page === p.id ? 'text-white' : 'text-slate-500'}`}><Icon name={p.icon} /></span>
          <span className="max-w-full truncate">{tr(p.label)}</span>
          {badges[p.id] && <Count {...badges[p.id]} className="absolute right-[22%] top-1" />}
        </button>
      ))}
      <button type="button" onClick={onMenu} className={`${item} text-slate-400`}>
        <span className="text-title text-slate-500"><Icon name="menu" /></span>
        {tr('Menu')}
      </button>
    </nav>
  );
}

import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';

/** Where one looks for the search: at the top, on every page. On a phone it is a button. */
export default function Search({ onOpen }) {
  return (
    <button
      type="button" onClick={onOpen} aria-label={tr('Search or run…')} aria-keyshortcuts="Control+K"
      className="flex h-8 shrink-0 items-center gap-2 rounded-lg border border-ink-700 px-2 text-body text-slate-400 transition-colors hover:border-ink-600 hover:bg-ink-900 hover:text-slate-200 sm:w-44 2xl:w-64"
    >
      <Icon name="search" />
      <span className="hidden min-w-0 flex-1 truncate text-left sm:inline">{tr('Search or run…')}</span>
      <kbd className="hidden 2xl:inline">Ctrl K</kbd>
    </button>
  );
}

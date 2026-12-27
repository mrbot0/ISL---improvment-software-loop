import Icon from '../Icon.jsx';
import HealthWidget from '../HealthWidget.jsx';
import TopBarInfo from '../TopBarInfo.jsx';
import PipelineControl from './PipelineControl.jsx';
import SavedViews from './SavedViews.jsx';
import { t as tr } from '../../i18n.js';
import { roleName } from '../../rights.js';

/** Where you are, what the fleet is running on, and the loop's switch. */
export default function Topbar({ title, icon, access, wsStatus, repo, onMenu, onNavigate, pipeline }) {
  const canRun = !access || access.capabilities.includes('loop.run');
  return (
    <header className="z-30 flex h-14 shrink-0 items-center gap-2.5 border-b border-ink-800 bg-ink-950 px-3 sm:px-5">
      <button type="button" className="btn-ghost h-8 px-2 lg:hidden" aria-label={tr('Open menu')} onClick={onMenu}><Icon name="menu" /></button>
      <h1 className="flex min-w-0 items-center gap-2 truncate text-[15px] font-semibold text-white">
        <span className="hidden text-slate-500 sm:inline"><Icon name={icon} /></span>
        <span className="truncate">{title}</span>
      </h1>
      {!canRun && (
        <span className="pill bg-slate-500/15 text-slate-300" title={tr('Your role in this project is “{role}”: it does not start or stop the fleet.', { role: roleName(access.role, access.roleName) })}>
          <Icon name="lock" /> {tr('View only')}
        </span>
      )}
      <div className="flex-1" />
      <SavedViews title={title} />
      <TopBarInfo onNavigate={onNavigate} />
      <HealthWidget wsStatus={wsStatus} repo={repo} onNavigate={onNavigate} />
      <PipelineControl {...pipeline} canRun={canRun} onNavigate={onNavigate} />
    </header>
  );
}

import Icon from '../Icon.jsx';
import HealthWidget from '../HealthWidget.jsx';
import TopBarInfo from '../TopBarInfo.jsx';
import PipelineControl from './PipelineControl.jsx';
import SavedViews from './SavedViews.jsx';
import { t as tr } from '../../i18n.js';
import { roleName } from '../../rights.js';
import { Pill } from '../ui.jsx';

/** Where you are, what the fleet is running on, and the loop's switch. */
export default function Topbar({ title, icon, project, access, wsStatus, repo, onMenu, onNavigate, pipeline }) {
  const canRun = !access || access.capabilities.includes('loop.run');
  return (
    <header className="z-30 flex h-14 shrink-0 items-center gap-3 border-b border-ink-800 bg-ink-950 px-3 sm:px-5">
      <button type="button" className="btn-ghost h-8 px-2 lg:hidden" aria-label={tr('Open menu')} onClick={onMenu}><Icon name="menu" /></button>
      {/* Where you are, and no more: the title that counts is the one of the page, below. Two of the same size read as an echo. */}
      <div className="flex min-w-0 items-center gap-2 text-lead">
        <span className="hidden text-slate-500 sm:inline"><Icon name={icon} /></span>
        {project && (
          <>
            <a href="#/projects" className="hidden max-w-[14rem] truncate text-slate-400 hover:text-white hover:underline md:inline" title={tr('All the projects')}>{project}</a>
            {title && <span className="hidden text-slate-600 md:inline"><Icon name="chevron-right" size="0.9em" /></span>}
          </>
        )}
        <h1 className="truncate font-medium text-slate-200">{title}</h1>
      </div>
      {!canRun && (
        <Pill icon="lock" title={tr('Your role in this project is “{role}”: it does not start or stop the fleet.', { role: roleName(access.role, access.roleName) })}>{tr('View only')}</Pill>
      )}
      <div className="flex-1" />
      <SavedViews title={title} />
      <TopBarInfo onNavigate={onNavigate} />
      <HealthWidget wsStatus={wsStatus} repo={repo} onNavigate={onNavigate} />
      <PipelineControl {...pipeline} canRun={canRun} onNavigate={onNavigate} />
    </header>
  );
}

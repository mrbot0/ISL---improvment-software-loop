import { PlaceLabel } from '../Banners.jsx';
import Icon from '../Icon.jsx';
import HealthWidget from '../HealthWidget.jsx';
import Bell from './Bell.jsx';
import Crumbs from './Crumbs.jsx';
import Help from './Help.jsx';
import PipelineControl from './PipelineControl.jsx';
import SavedViews from './SavedViews.jsx';
import Search from './Search.jsx';
import { t as tr } from '../../i18n.js';
import { roleName } from '../../rights.js';
import { Pill } from '../ui.jsx';

/** Where you are, the search, what ISL has to say, help, and the loop's switch: always in this order, on every page. */
export default function Topbar({ places, project, access, wsStatus, repo, onMenu, onSearch, onNavigate, notifications, onRead, help, pipeline }) {
  const canRun = !access || access.capabilities.includes('loop.run');
  return (
    <header className="z-30 flex h-14 shrink-0 items-center gap-2 border-b border-ink-800 bg-ink-950 px-3 sm:px-5">
      <button type="button" className="btn-ghost h-8 px-2 lg:hidden" aria-label={tr('Open menu')} onClick={onMenu}><Icon name="menu" /></button>
      <Crumbs project={project} places={places} />
      <PlaceLabel />
      {!canRun && (
        <Pill icon="lock" title={tr('Your role in this project is “{role}”: it does not start or stop the fleet.', { role: roleName(access.role, access.roleName) })}><span className="sr-only sm:not-sr-only">{tr('View only')}</span></Pill>
      )}
      <div className="flex-1" />
      <Search onOpen={onSearch} />
      <div className="hidden sm:block"><SavedViews title={places[0] && tr(places.at(-1).label)} /></div>
      <HealthWidget wsStatus={wsStatus} repo={repo} onNavigate={onNavigate} />
      <Bell notifications={notifications} onNavigate={onNavigate} onRead={onRead} />
      <div className="hidden sm:block"><Help {...help} /></div>
      <PipelineControl {...pipeline} canRun={canRun} onNavigate={onNavigate} />
    </header>
  );
}

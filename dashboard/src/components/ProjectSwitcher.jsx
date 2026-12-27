import Icon from './Icon.jsx';
import Menu, { MenuItem, MenuLine, MenuTitle } from './Menu.jsx';
import { t as tr } from '../i18n.js';

/**
 * Which project the page shows. One with a team at work is only shown; opening any other moves the main team to its
 * folder, so the choice sits at the top of the menu, always visible.
 */
export default function ProjectSwitcher({ projects = [], active, atWork = [], onSwitch, onManage, busy, collapsed = false }) {
  const live = projects.filter((p) => !p.archived);

  return (
    <Menu
      label={`${tr('Switch project')}: ${active?.name ?? tr('No project')}`}
      className={`flex w-full items-center gap-2 rounded-lg border border-ink-700 bg-ink-900/60 text-[12px] text-slate-200 transition-colors hover:border-ink-600 hover:bg-ink-800 ${collapsed ? 'justify-center px-0 py-2' : 'px-2.5 py-2'}`}
      panelClass="w-72"
      trigger={(
        <>
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-brand/20 text-[10px] font-bold uppercase text-brand-light">{(active?.name || '?')[0]}</span>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1 truncate text-left font-medium">{active?.name ?? tr('No project')}</span>
              <span className="text-slate-500"><Icon name="chevron-down" /></span>
            </>
          )}
        </>
      )}
    >
      {(close) => (
        <>
          <MenuTitle>{tr('Projects')}</MenuTitle>
          <div className="max-h-72 overflow-y-auto">
            {live.map((p) => {
              const isActive = p.id === active?.id;
              const state = p.contextReady ? tr('Context ready') : tr('Context not built yet');
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-current={isActive ? 'true' : undefined}
                  disabled={busy || isActive}
                  onClick={() => { close(); onSwitch(p.id); }}
                  className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left ${isActive ? 'bg-ink-800 text-white' : 'text-slate-300 hover:bg-ink-800'}`}
                >
                  <span className={`mt-0.5 ${isActive ? 'text-brand-light' : 'text-transparent'}`}><Icon name="check" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2"><span className="truncate font-medium">{p.name}</span>{atWork.length > 1 && atWork.includes(p.id) && <span className="shrink-0 text-[11px] text-sky-300">{tr('has a team')}</span>}</span>
                    <span className="block truncate text-[11px] text-slate-500" title={p.codePath}>{p.codePath}</span>
                  </span>
                  <span className={`mt-0.5 ${p.contextReady ? 'text-emerald-400' : 'text-amber-400'}`} title={state}><Icon name={p.contextReady ? 'dot' : 'circle'} label={state} /></span>
                </button>
              );
            })}
            {!live.length && <div className="px-2 py-3 text-center text-slate-500">{tr('No projects yet')}</div>}
          </div>
          <MenuLine />
          <MenuItem icon="sliders" label={tr('Manage projects')} onClick={() => { close(); onManage?.(); }} />
        </>
      )}
    </Menu>
  );
}

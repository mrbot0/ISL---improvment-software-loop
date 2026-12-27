import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { PageHeader } from '../components/ui.jsx';
import AdminUsers from '../components/ship/AdminUsers.jsx';
import AdminBackups from '../components/ship/AdminBackups.jsx';
import AdminData from '../components/ship/AdminData.jsx';
import AdminLanguages from '../components/ship/AdminLanguages.jsx';
import AdminMenu from '../components/ship/AdminMenu.jsx';
import { AdminAudit, AdminProjects, AdminServer, AdminSessions } from '../components/ship/AdminLists.jsx';
import { t as tr } from '../i18n.js';

export const TABS = [
  ['users', 'Users'],
  ['projects', 'Projects'],
  ['databases', 'Databases'],
  ['backups', 'Backups'],
  ['dashboard', 'Menu'],
  ['languages', 'Languages'],
  ['sessions', 'Open sessions'],
  ['audit', 'Who did what'],
  ['system', 'Server'],
];

/** Everything only an administrator can touch. Every request here is checked again by the server. */
export default function Admin({ user, onConfigSaved, onNavigate }) {
  const [tab, setTab] = useFilter('show', 'users');
  const overview = useResource('admin:overview', api.adminOverview);
  const n = overview.data?.users;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={tr('Administration')} subtitle={tr('People, projects, data and the menu everybody sees.')} />

      {n && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={tr('Users')} value={n.total} />
          <Stat label={tr('Administrators')} value={n.admins} />
          <Stat label={tr('Invited, never signed in')} value={n.pending} warn={n.pending > 0} />
          <Stat label={tr('Projects')} value={overview.data.projects} />
        </dl>
      )}

      <div role="group" aria-label={tr('Sections')} className="flex gap-1 overflow-x-auto border-b border-ink-800 pb-2">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={`shrink-0 rounded-lg px-3 py-1.5 text-[12px] ${tab === id ? 'bg-ink-800 text-white' : 'text-slate-400 hover:bg-ink-900'}`}>
            {tr(label)}
          </button>
        ))}
      </div>

      {tab === 'users' && <AdminUsers me={user} onChanged={overview.refetch} />}
      {tab === 'projects' && <AdminProjects onNavigate={onNavigate} />}
      {tab === 'databases' && <AdminData />}
      {tab === 'backups' && <AdminBackups />}
      {tab === 'dashboard' && <AdminMenu onSaved={onConfigSaved} />}
      {tab === 'languages' && <AdminLanguages />}
      {tab === 'sessions' && <AdminSessions me={user} />}
      {tab === 'audit' && <AdminAudit />}
      {tab === 'system' && <AdminServer />}
    </div>
  );
}

const Stat = ({ label, value, warn }) => (
  <div className="card p-3">
    <dt className="text-[11px] text-slate-500">{label}</dt>
    <dd className={`stat mt-1 ${warn ? 'text-amber-400' : 'text-white'}`}>{value}</dd>
  </div>
);

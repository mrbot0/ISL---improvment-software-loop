import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { PageHeader } from '../components/ui.jsx';
import AdminUsers from '../components/ship/AdminUsers.jsx';
import AdminRoles from '../components/ship/AdminRoles.jsx';
import AdminGroups from '../components/ship/AdminGroups.jsx';
import AdminCompany from '../components/ship/AdminCompany.jsx';
import AdminRules from '../components/ship/AdminRules.jsx';
import AdminBackups from '../components/ship/AdminBackups.jsx';
import AdminForwarding from '../components/ship/AdminForwarding.jsx';
import AdminSecrets from '../components/ship/AdminSecrets.jsx';
import AdminMachines from '../components/ship/AdminMachines.jsx';
import AdminData from '../components/ship/AdminData.jsx';
import AdminLanguages from '../components/ship/AdminLanguages.jsx';
import AdminLook from '../components/ship/AdminLook.jsx';
import AdminMenu from '../components/ship/AdminMenu.jsx';
import { AdminAudit, AdminProjects, AdminServer, AdminSessions } from '../components/ship/AdminLists.jsx';
import { t as tr } from '../i18n.js';
import { hasRight } from '../rights.js';

/** Name, words, and the rights it takes: none is for administrators only. */
export const TABS = [
  ['users', 'People', 'users.manage'],
  ['groups', 'Groups', 'users.manage'],
  ['roles', 'Roles', 'users.manage'],
  ['company', 'Ways in', null],
  ['rules', 'Company rules', 'company.rules'],
  ['projects', 'Projects', 'projects.manage'],
  ['databases', 'Databases', null],
  ['secrets', 'Passwords and keys', null],
  ['machines', 'Machines', null],
  ['backups', 'Backups', 'data.manage'],
  ['look', 'Look', 'platform.settings'],
  ['dashboard', 'Menu', 'platform.settings'],
  ['languages', 'Languages', 'platform.settings'],
  ['sessions', 'Open sessions', 'audit.view'],
  ['audit', 'Who did what', 'audit.view'],
  ['forwarding', 'Send the record', 'platform.settings', 'audit.view'],
  ['system', 'Server', 'audit.view'],
];

/** ISL itself. Each part is for who was given it; administrators have them all. The server checks every request again. */
export default function Admin({ user, onConfigSaved, onNavigate }) {
  const mine = TABS.filter(([, , ...rights]) => (rights[0] ? rights.every((r) => hasRight(user, r)) : user?.role === 'admin'));
  const [asked, setTab] = useFilter('show', mine[0]?.[0] ?? 'users');
  const tab = mine.some(([id]) => id === asked) ? asked : mine[0]?.[0];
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

      <div role="group" aria-label={tr('Sections')} className="flex gap-1 overflow-x-auto border-b border-ink-800 pb-2 sm:flex-wrap sm:overflow-visible">
        {mine.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={`shrink-0 rounded-lg px-3 py-1.5 text-[12px] ${tab === id ? 'bg-ink-800 text-white' : 'text-slate-400 hover:bg-ink-900'}`}>
            {tr(label)}
          </button>
        ))}
      </div>

      {tab === 'users' && <AdminUsers me={user} onChanged={overview.refetch} />}
      {tab === 'groups' && <AdminGroups me={user} />}
      {tab === 'roles' && <AdminRoles me={user} />}
      {tab === 'company' && <AdminCompany />}
      {tab === 'rules' && <AdminRules />}
      {tab === 'projects' && <AdminProjects onNavigate={onNavigate} />}
      {tab === 'databases' && <AdminData />}
      {tab === 'secrets' && <AdminSecrets />}
      {tab === 'machines' && <AdminMachines />}
      {tab === 'backups' && <AdminBackups me={user} />}
      {tab === 'look' && <AdminLook />}
      {tab === 'dashboard' && <AdminMenu onSaved={onConfigSaved} />}
      {tab === 'languages' && <AdminLanguages />}
      {tab === 'sessions' && <AdminSessions me={user} />}
      {tab === 'audit' && <AdminAudit />}
      {tab === 'forwarding' && <AdminForwarding />}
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

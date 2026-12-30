import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { PageHeader } from '../components/ui.jsx';
import Sections from '../components/Sections.jsx';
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
import AdminNotices from '../components/ship/AdminNotices.jsx';
import AdminMenu from '../components/ship/AdminMenu.jsx';
import { AdminAudit, AdminProjects, AdminServer, AdminSessions } from '../components/ship/AdminLists.jsx';
import { t as tr } from '../i18n.js';
import { hasRight } from '../rights.js';
import { adminParts } from '../sections.js';
import { Figures, Kpi } from '../components/charts.jsx';

/** ISL itself. Each part is for who was given it; administrators have them all. The server checks every request again. */
export default function Admin({ user, onConfigSaved, onNavigate }) {
  const groups = adminParts(user, hasRight);
  const mine = groups.flatMap((g) => g.items);
  const [asked, setTab] = useFilter('show');
  const tab = (mine.find((p) => p.id === asked) ?? mine[0])?.id;

  return (
    <div className="page">
      <PageHeader title={tr('Administration')} subtitle={tr('People, projects, data and the menu everybody sees.')} />
      <Sections label={tr('Sections')} groups={groups} current={tab} onGo={setTab}>
        {tab === 'users' && <People user={user} />}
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
        {tab === 'notices' && <AdminNotices />}
        {tab === 'dashboard' && <AdminMenu onSaved={onConfigSaved} />}
        {tab === 'languages' && <AdminLanguages />}
        {tab === 'sessions' && <AdminSessions me={user} />}
        {tab === 'audit' && <AdminAudit />}
        {tab === 'forwarding' && <AdminForwarding />}
        {tab === 'system' && <AdminServer />}
      </Sections>
    </div>
  );
}

/** How many they are says something next to the list of them, and nothing next to the backups. */
function People({ user }) {
  const overview = useResource('admin:overview', api.adminOverview);
  const n = overview.data?.users;
  return (
    <>
      {n && (
        <Figures>
          <Kpi about="users" label={tr('Users')} value={n.total} />
          <Kpi about="administrators" label={tr('Administrators')} value={n.admins} />
          <Kpi about="invited" label={tr('Invited, never signed in')} value={n.pending} accent={n.pending > 0 ? 'warn' : 'slate'} />
          <Kpi about="projects" label={tr('Projects')} value={overview.data.projects} />
        </Figures>
      )}
      <AdminUsers me={user} onChanged={overview.refetch} />
    </>
  );
}

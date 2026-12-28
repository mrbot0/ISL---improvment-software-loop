import { t as tr } from './i18n.js';

/**
 * What somebody may do, in words. The lists are the ones of the server (`src/platform/capabilities.js`, `rights.js`):
 * a test says that none is missing here, or a box to tick would show its code.
 */
export const GROUPS = { see: 'See', work: 'Make things run', steer: 'Steer the work', decide: 'Decide', rules: 'Set the rules' };
export const CAPABILITIES = {
  'project.read': 'see the project and its results',
  'code.read': 'read the code and the changes',
  'audit.read': 'read the record of what was done',
  'evidence.read': 'read the evidence of each change',
  'loop.run': 'start and stop the fleet and the checks',
  'agents.run': 'give a task to a single agent',
  'research.run': 'look for ideas online',
  'services.run': 'start, stop and repair the application',
  'chat.use': 'ask the assistant',
  'files.write': 'change the files by hand',
  'backlog.write': 'add and order the work to do',
  'context.write': 'correct what ISL knows about the project',
  'scope.write': 'choose what the fleet works on, and when',
  'agents.write': 'switch agents on and off, and change their instructions',
  'models.write': 'choose the models',
  'review.decide': 'approve or refuse changes',
  'deploy.promote': 'release the changes',
  'deploy.revert': 'undo a change that was made or released',
  'governance.write': 'change the rules a change must pass',
  'budget.write': 'set the spending limits',
  'connections.write': 'connect other tools',
  'roles.write': 'give and take away roles',
};

export const ROLES = { viewer: 'Can look', operator: 'Runs the fleet', approver: 'Approves', owner: 'Sets the rules', auditor: 'Checks the record' };
/** The name of a role: the ones of ISL are translated, the ones of the company are as it wrote them. */
export const roleName = (id, name) => (ROLES[id] ? tr(ROLES[id]) : name || id || tr('No role'));

/** What somebody may do with ISL itself, apart from the projects. */
export const RIGHTS = {
  'users.manage': ['People', 'Invites people, suspends them and gives them roles. Never more than they may do themselves.'],
  'projects.manage': ['Projects', 'Adds projects in the folders an administrator named, and changes and archives the ones they are the owner of.'],
  'data.manage': ['Data', 'Makes backups and decides how long the data is kept.'],
  'platform.settings': ['ISL itself', 'Changes the menu, the languages and the mail server, and shuts ISL down.'],
  'audit.view': ['Control', 'Sees who did what, who is signed in and the state of the server.'],
  'company.rules': ['Company rules', 'Decides what every project has to ask at least, which models may be used, and how much each person, group and project may use.'],
};
export const hasRight = (user, right) => user?.role === 'admin' || !!user?.rights?.includes(right);
export const anyRight = (user) => user?.role === 'admin' || !!user?.rights?.length;

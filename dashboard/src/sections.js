/**
 * The parts of the pages that have many, and what it takes to see each. Out of the pages themselves because the search,
 * the path at the top and the last pages name them too, and those are read before the pages are.
 */
const part = (id, label, ...rights) => ({ id, label, rights });

/** `rights`: of who looks after ISL. Without one, a part is for administrators only. */
export const ADMIN_PARTS = [
  { title: 'People and access', items: [
    part('users', 'People', 'users.manage'), part('groups', 'Groups', 'users.manage'), part('roles', 'Roles', 'users.manage'),
    part('company', 'Ways in'), part('sessions', 'Open sessions', 'audit.view'),
  ] },
  { title: 'Rules and record', items: [
    part('rules', 'Company rules', 'company.rules'), part('audit', 'Who did what', 'audit.view'),
    part('forwarding', 'Send the record', 'platform.settings', 'audit.view'),
  ] },
  { title: 'Projects and data', items: [
    part('projects', 'Projects', 'projects.manage'), part('databases', 'Databases'), part('secrets', 'Passwords and keys'),
    part('backups', 'Backups', 'data.manage'),
  ] },
  { title: 'What everybody sees', items: [
    part('look', 'Look', 'platform.settings'), part('notices', 'Messages to everybody', 'platform.settings'), part('dashboard', 'Menu', 'platform.settings'), part('languages', 'Languages', 'platform.settings'),
  ] },
  { title: 'Where ISL runs', items: [part('machines', 'Machines'), part('system', 'Server', 'audit.view')] },
];

/** `rights`: of the role in the open project. */
export const POLICY_PARTS = [
  { title: 'What a change must pass', items: [part('checks', 'Checks'), part('approvals', 'Approvals'), part('protected', 'Protected paths')] },
  { title: 'Who, and how much', items: [part('roles', 'Roles'), part('cost', 'Costs')] },
  { title: 'What goes out and comes in', items: [part('egress', 'Data sent out'), part('scans', 'Secrets and licences'), part('webhooks', 'Other tools')] },
  { title: 'What is kept', items: [part('record', 'Record'), part('controls', 'For an audit', 'evidence.read'), part('file', 'Settings in a file')] },
];

/** The groups of Settings, in the order a person sets ISL up. `text` says what one is for, in one sentence. */
export const SETTINGS_PARTS = [
  { title: 'The work', items: [
    { id: 'pace', label: 'Pace and size of the work', text: 'How often ISL starts a run, and how much each run takes on.' },
    { id: 'models', label: 'Models', text: 'Which model does which part of the work. A change applies from the next call, without a restart.' },
    { id: 'window', label: 'Quiet hours', text: 'Heavier upkeep that is better done when nobody is working. Off until you turn it on.' },
    { id: 'score', label: 'How a run is judged', text: 'How the score of a run is made, and how low is too low.' },
    { id: 'proposals', label: 'Proposals of single agents', text: 'An agent you start by hand does not commit anything: it leaves a proposal that waits for you.' },
  ] },
  { title: 'Words and look', items: [
    { id: 'words', label: 'What the agents write', text: 'The language of what they leave for you to read. It is the same for everybody in the project.' },
    { id: 'look', label: 'Appearance', text: 'How ISL looks to you. It follows your account on every computer.' },
  ] },
];

export const adminParts = (user, hasRight) => mine(ADMIN_PARTS, (rights) => (rights.length ? rights.every((r) => hasRight(user, r)) : user?.role === 'admin'));
export const policyParts = (can) => mine(POLICY_PARTS, (rights) => rights.every(can));
const mine = (groups, allowed) => groups.map((g) => ({ ...g, items: g.items.filter((it) => allowed(it.rights)) })).filter((g) => g.items.length);

const flat = (groups) => groups.flatMap((g) => g.items);
/** By tab, for whoever names the part of an address. */
export const SECTIONS_OF = { admin: flat(ADMIN_PARTS), governance: flat(POLICY_PARTS) };

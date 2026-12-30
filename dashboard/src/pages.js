/**
 * EVERY PAGE OF THE DASHBOARD, ONCE.
 *
 * The menu, the tabs, the routes, the command palette and the admin's menu editor used to keep their
 * own lists of the same thirty pages, and adding or merging one meant editing five files that had to
 * agree. They all read this now; App only adds how each tab is drawn.
 *
 * Rules the rest of the app relies on:
 *   - a page's id is the id of its FIRST tab, so `#/runs` and "the default tab of runs" are one URL;
 *   - an id never changes. Bookmarks, notifications and links inside the views point at tab ids, and
 *     moving a tab to another page is invisible to them;
 *   - labels are English and double as translation keys (see `i18n.js`);
 *   - `desk` is for a page one uses sitting down: it does not take one of the few places at the bottom of a phone.
 *
 * The order follows what an operator does: see where things stand and what waits for them, steer the
 * work, look after the fleet, understand the project, judge quality, ship, administer.
 */
const tab = (id, label, icon, hint, needs = null) => ({ id, label, icon, hint, needs });

export const PAGES = [
  {
    group: 'Home',
    pages: [
      {
        id: 'overview', label: 'Overview', icon: 'home', tabs: [
          tab('overview', 'Right now', 'pulse', 'what the fleet is doing and how the last runs went'),
          tab('today', 'Today', 'calendar', 'what happened since yesterday, what is stuck, and what comes next'),
          tab('insight', 'Is it helping?', 'bulb', 'whether the changes are making this codebase better'),
          tab('digest', 'Digest', 'report', 'what landed in a period, in plain language'),
        ],
      },
      {
        id: 'inbox', label: 'Inbox', icon: 'inbox', tabs: [
          tab('inbox', 'Needs you', 'inbox', 'everything that is waiting for a person, most urgent first'),
          tab('review', 'Review queue', 'square-check', 'risky or low-trust changes that wait for a decision'),
          tab('proposals', 'Proposals', 'proposal', 'changes drafted by single agents, and ideas from research'),
          tab('notifications', 'Notifications', 'bell', 'what happened while you were away'),
        ],
      },
      {
        id: 'portfolio', label: 'Management', icon: 'compass', desk: true, tabs: [
          tab('portfolio', 'All the projects', 'projects', 'how each project is, which ones need somebody, and two or more beside each other'),
          tab('boards', 'Dashboards', 'chart', 'pages made of the figures you choose, to share or to leave on a monitor'),
          tab('returns', 'Economic return', 'cost', 'hours saved, cost of a change and quality, in every project'),
          tab('report', 'Report to print', 'report', 'the figures of a period on paper, with the logo of the company'),
        ],
      },
    ],
  },
  {
    group: 'Improve',
    pages: [
      {
        id: 'runs', label: 'Runs', icon: 'runs', tabs: [
          tab('runs', 'Problems', 'alert', 'runs that ended badly, and what a restart would do'),
          tab('iterations', 'All runs', 'list', 'every iteration with its scores, tasks and diff'),
          tab('flow', 'Live run flow', 'pulse', 'what the fleet is doing right now, step by step'),
          tab('compare', 'Compare', 'compare', 'two runs side by side'),
          tab('summary', 'Landed changes', 'check', 'what was committed, explained'),
        ],
      },
      {
        id: 'backlog', label: 'Backlog', icon: 'list', tabs: [
          tab('backlog', 'Queue', 'list', 'what the fleet will work on, in order'),
          tab('plans', 'Plans', 'plan', 'how agents intend to do it'),
          tab('scope', 'Scope', 'target', 'the mix of work the planner must respect'),
        ],
      },
    ],
  },
  {
    group: 'Fleet',
    pages: [
      {
        id: 'fleet', label: 'Agents', icon: 'agents', tabs: [
          tab('fleet', 'Agents', 'agents', 'the specialists and what each one is allowed to do'),
          tab('managers', 'Managers', 'managers', 'who supervises them and what they are saying'),
          tab('skills', 'Skills', 'book', 'what the agents can open while they work, and who has what', 'code.read'),
          tab('handbook', 'Handbook', 'shield', 'what they know about languages, security and their trade'),
          tab('research', 'Online research', 'globe', 'ask something of the agents that look online, and read what they found', 'code.read'),
        ],
      },
      {
        id: 'models', label: 'Models', icon: 'model', tabs: [
          tab('models', 'Agent by agent', 'agents', 'which models each agent may use, and the one it works with now'),
          tab('model-shelf', 'On this machine', 'box', 'the installed models, how they compare, and how to get another'),
        ],
      },
      {
        id: 'memory', label: 'Memory', icon: 'memory', tabs: [
          tab('memory', 'What it knows', 'memory', 'lessons, patterns and pitfalls the fleet has recorded', 'code.read'),
          tab('decisions', 'Routing decisions', 'branch', 'the learned agent and area competence graph'),
        ],
      },
    ],
  },
  {
    group: 'Project',
    pages: [
      { id: 'projects', label: 'Projects', icon: 'projects', tabs: [
        tab('projects', 'Projects', 'projects', 'the codebases ISL can improve'),
        tab('campaigns', 'Campaigns', 'list', 'the same work in many projects, or one change they make together'),
      ] },
      {
        id: 'context', label: 'Codebase', icon: 'book', tabs: [
          tab('context', 'Context', 'book', 'what ISL has understood about the project, and what it needs to ask', 'code.read'),
          tab('explorer', 'Explorer', 'folder', 'browse, search and edit the files', 'code.read'),
          tab('services', 'Services', 'link', 'the services in the repository and who calls whom'),
        ],
      },
    ],
  },
  {
    group: 'Quality',
    pages: [
      {
        id: 'security', label: 'Security & rules', icon: 'shield', tabs: [
          tab('security', 'Security', 'lock', 'what the security gate found on real diffs'),
          tab('compliance', 'Best practices', 'clipboard', 'the rule catalogue and where the code breaks it'),
          tab('governance', 'Policy', 'scale', 'gates, protected paths, data egress, licences, roles'),
        ],
      },
      {
        id: 'health', label: 'Metrics', icon: 'chart', tabs: [
          tab('health', 'Codebase health', 'health', 'the composite score, tracked over time'),
          tab('debt', 'Technical debt', 'clock', 'how long it would take to put right what the checks found'),
          tab('analytics', 'Run analytics', 'chart', 'how the loop is performing across runs'),
          tab('telemetry', 'Cost & tokens', 'cost', 'what the fleet is spending'),
          tab('kpi', 'Targets', 'target', 'the weights and thresholds a change is scored against'),
        ],
      },
    ],
  },
  {
    group: 'Ship',
    pages: [
      {
        id: 'runtime', label: 'Run the app', icon: 'box', tabs: [
          tab('runtime', 'Runtime', 'server', 'the containers of the project, live', 'code.read'),
          tab('workbench', 'Boot check', 'wrench', 'the gate that starts the app inside an iteration', 'code.read'),
          tab('repair', 'Diagnose & repair', 'health', 'the same check on demand, with a repair attempt', 'code.read'),
        ],
      },
      {
        id: 'deploy', label: 'Release', icon: 'rocket', tabs: [
          tab('deploy', 'Promote', 'up', 'move landed work to the branch you ship'),
          tab('cloud', 'Cloud', 'cloud', 'release strategy and infrastructure drift'),
        ],
      },
    ],
  },
  {
    group: 'System',
    pages: [
      {
        id: 'system', label: 'System', icon: 'pulse', tabs: [
          tab('system', 'Status', 'server', 'the server, the engines and the tools it depends on'),
          tab('reliability', 'Reliability', 'health', 'errors, anomalies and what was done about them'),
          tab('logs', 'Logs', 'terminal', 'the structured log, live', 'code.read'),
        ],
      },
      { id: 'settings', label: 'Settings', icon: 'sliders', tabs: [tab('settings', 'Settings', 'sliders', 'models, schedule, limits and preferences')] },
      { id: 'admin', label: 'Admin', icon: 'key', adminOnly: true, tabs: [tab('admin', 'Admin', 'key', 'people, roles, menu, databases, sessions')] },
    ],
  },
];

export const ALL_PAGES = PAGES.flatMap((g) => g.pages);

/** The page that hosts a tab, by tab id. */
export const pageOf = (tabId) => ALL_PAGES.find((p) => p.tabs.some((t) => t.id === tabId));

// `lazy`, but a chunk that was redeployed out from under an open tab reloads the page instead of
// leaving a dead view. Every view here is a separate hashed chunk, so this affects all of them.
import { lazyView } from './lazyView.js';
import { t as tr } from './i18n.js';
import { anyRight } from './rights.js';

/**
 * HOW EACH TAB IS DRAWN.
 *
 * `pages.js` says which tabs exist and where they live; this gives each one its component and the slice
 * of live state it needs. `c` is the context App assembles on every render. A test checks that the two
 * files name the same tabs, so a page can never open on nothing.
 *
 * Every view is its own chunk: the first load is the frame, and pages arrive when they are opened.
 */
const v = {
  Overview: lazyView(() => import('./views/Overview.jsx')),
  Insight: lazyView(() => import('./views/Insight.jsx')),
  Today: lazyView(() => import('./views/Today.jsx')),
  Digest: lazyView(() => import('./views/Digest.jsx')),
  Inbox: lazyView(() => import('./views/Inbox.jsx')),
  Review: lazyView(() => import('./views/Review.jsx')),
  Proposals: lazyView(() => import('./views/Proposals.jsx')),
  Notifications: lazyView(() => import('./views/Notifications.jsx')),
  Portfolio: lazyView(() => import('./views/Portfolio.jsx')),
  Boards: lazyView(() => import('./views/Boards.jsx')),
  Returns: lazyView(() => import('./views/Returns.jsx')),
  Report: lazyView(() => import('./views/Report.jsx')),
  Runs: lazyView(() => import('./views/Runs.jsx')),
  Iterations: lazyView(() => import('./views/Iterations.jsx')),
  Flow: lazyView(() => import('./views/Flow.jsx')),
  Compare: lazyView(() => import('./views/Compare.jsx')),
  Summary: lazyView(() => import('./views/Summary.jsx')),
  Backlog: lazyView(() => import('./views/Backlog.jsx')),
  Plans: lazyView(() => import('./views/Plans.jsx')),
  Scope: lazyView(() => import('./views/Scope.jsx')),
  Fleet: lazyView(() => import('./views/Fleet.jsx')),
  Managers: lazyView(() => import('./views/Managers.jsx')),
  Skills: lazyView(() => import('./views/Skills.jsx')),
  Handbook: lazyView(() => import('./views/Handbook.jsx')),
  Research: lazyView(() => import('./views/Research.jsx')),
  Models: lazyView(() => import('./views/Models.jsx')),
  ModelShelf: lazyView(() => import('./views/ModelShelf.jsx')),
  Memory: lazyView(() => import('./views/Memory.jsx')),
  Decisions: lazyView(() => import('./views/Decisions.jsx')),
  Projects: lazyView(() => import('./views/Projects.jsx')),
  Campaigns: lazyView(() => import('./views/Campaigns.jsx')),
  Context: lazyView(() => import('./views/Context.jsx')),
  Explorer: lazyView(() => import('./views/Explorer.jsx')),
  Services: lazyView(() => import('./views/Services.jsx')),
  Security: lazyView(() => import('./views/Security.jsx')),
  Compliance: lazyView(() => import('./views/Compliance.jsx')),
  Governance: lazyView(() => import('./views/Governance.jsx')),
  Health: lazyView(() => import('./views/Health.jsx')),
  Debt: lazyView(() => import('./views/Debt.jsx')),
  Analytics: lazyView(() => import('./views/Analytics.jsx')),
  Telemetry: lazyView(() => import('./views/Telemetry.jsx')),
  KPI: lazyView(() => import('./views/KPI.jsx')),
  Runtime: lazyView(() => import('./views/Runtime.jsx')),
  Workbench: lazyView(() => import('./views/Workbench.jsx')),
  Repair: lazyView(() => import('./views/Repair.jsx')),
  Deploy: lazyView(() => import('./views/Deploy.jsx')),
  Cloud: lazyView(() => import('./views/Cloud.jsx')),
  System: lazyView(() => import('./views/System.jsx')),
  Reliability: lazyView(() => import('./views/Reliability.jsx')),
  Logs: lazyView(() => import('./views/Logs.jsx')),
  Settings: lazyView(() => import('./views/Settings.jsx')),
  Admin: lazyView(() => import('./views/Admin.jsx')),
};

/** For the views that fill the page and scroll inside themselves. */
const full = (node) => <div className="h-full">{node}</div>;

/** What each page looks like, for the moment before it is there. The ones not named are a list. */
export const SHAPES = {
  overview: 'figures', portfolio: 'figures', boards: 'figures', report: 'form', insight: 'figures', digest: 'figures', summary: 'figures', returns: 'figures', debt: 'figures', health: 'figures', analytics: 'figures', telemetry: 'figures', reliability: 'figures', cloud: 'figures',
  fleet: 'cards', managers: 'cards', skills: 'cards', handbook: 'cards', campaigns: 'cards', models: 'table', system: 'cards', logs: 'lines', runtime: 'form',
  scope: 'form', governance: 'form', kpi: 'form', settings: 'form', admin: 'table', deploy: 'form', repair: 'form', context: 'form',
};

/** What the panels of a dashboard need besides what they ask for themselves. */
const panelsOf = (c) => ({ control: c.control, activeRun: c.activeRun, events: c.events, codeStats: c.codeStats, project: c.activeProject, mayRun: c.can('loop.run'), onNavigate: c.go });

export const TAB_VIEWS = {
  overview: (c) => <v.Overview orchestrator={c.control} iteration={c.iteration} activeRun={c.activeRun} events={c.events} codeStats={c.codeStats} project={c.project} user={c.user} mayRun={c.can('loop.run')} onNavigate={c.go} />,
  today: () => <v.Today />,
  insight: (c) => <v.Insight onNavigate={c.go} />,
  digest: () => <v.Digest />,

  inbox: (c) => <v.Inbox toast={c.toast} user={c.user} onNavigate={c.go} onOpenProposal={c.openProposal} />,
  // `user` is needed for the segregation-of-duties check: the reviewer must be told they wrote a
  // change BEFORE they try to approve it.
  review: (c) => <v.Review toast={c.toast} user={c.user} />,
  proposals: (c) => full(<v.Proposals proposals={c.proposals} counts={c.metrics?.proposalsByStatus} onOpen={c.openProposal} selectedId={c.openProposalId} />),
  notifications: (c) => <v.Notifications notifications={c.notifications} actions={c.actions} onNavigate={c.go} />,

  portfolio: (c) => <v.Portfolio onSwitch={c.switchProject} onNavigate={c.go} toast={c.toast} />,
  boards: (c) => <v.Boards context={panelsOf(c)} online={c.wsStatus === 'online'} toast={c.toast} />,
  returns: (c) => <v.Returns toast={c.toast} />,
  report: (c) => <v.Report project={c.activeProject} user={c.user} context={panelsOf(c)} />,

  runs: (c) => <v.Runs control={c.control} toast={c.toast} />,
  iterations: (c) => full(<v.Iterations openId={c.item} onNavigate={c.go} iteration={c.iteration} control={c.control} actions={c.actions} toast={c.toast} />),
  flow: (c) => full(<v.Flow events={c.events} orchestrator={c.control} iteration={c.iteration} activeRun={c.activeRun} />),
  compare: (c) => <v.Compare onNavigate={c.go} />,
  summary: (c) => <v.Summary toast={c.toast} />,

  backlog: (c) => full(<v.Backlog actions={c.actions} toast={c.toast} />),
  plans: (c) => <v.Plans plans={c.plans} />,
  scope: (c) => <v.Scope toast={c.toast} />,

  fleet: (c) => <v.Fleet agents={c.agents} orchestrator={c.control} metrics={c.metrics} runs={c.runs} actions={c.actions} toast={c.toast} onNavigate={c.go} />,
  managers: (c) => <v.Managers managers={c.managers} isAdmin={c.user?.role === 'admin'} />,
  skills: (c) => <v.Skills isAdmin={c.user?.role === 'admin'} toast={c.toast} />,
  handbook: (c) => <v.Handbook toast={c.toast} />,
  research: (c) => <v.Research agents={c.agents} toast={c.toast} onNavigate={c.go} />,
  models: (c) => <v.Models toast={c.toast} agents={c.agents} />,
  'model-shelf': (c) => <v.ModelShelf toast={c.toast} events={c.events} agents={c.agents} />,
  memory: (c) => <v.Memory toast={c.toast} />,
  decisions: (c) => <v.Decisions toast={c.toast} />,

  projects: (c) => <v.Projects user={c.user} activeId={c.activeProject?.id} events={c.events} onSwitch={c.switchProject} onNavigate={c.go} toast={c.toast} />,
  campaigns: (c) => <v.Campaigns toast={c.toast} />,
  context: (c) => <v.Context toast={c.toast} events={c.events} />,
  explorer: (c) => full(<v.Explorer proposals={c.proposals} onOpenProposal={c.openProposal} toast={c.toast} />),
  services: (c) => full(<v.Services managers={c.managers} />),

  security: (c) => <v.Security toast={c.toast} />,
  compliance: (c) => <v.Compliance codeStats={c.codeStats} events={c.events} toast={c.toast} />,
  governance: (c) => <v.Governance toast={c.toast} user={c.user} />,

  health: (c) => <v.Health toast={c.toast} />,
  debt: (c) => <v.Debt toast={c.toast} />,
  analytics: (c) => <v.Analytics metrics={c.metrics} iteration={c.iteration} plans={c.plans} />,
  telemetry: (c) => <v.Telemetry metrics={c.metrics} runs={c.runs} />,
  kpi: (c) => <v.KPI iteration={c.iteration} actions={c.actions} />,

  runtime: () => full(<v.Runtime />),
  workbench: (c) => full(<v.Workbench iteration={c.iteration} managers={c.managers} events={c.events} toast={c.toast} />),
  repair: (c) => <v.Repair toast={c.toast} />,
  deploy: (c) => <v.Deploy deploy={c.deploy} repo={c.repo} actions={c.actions} toast={c.toast} />,
  cloud: (c) => <v.Cloud toast={c.toast} />,

  system: (c) => <v.System toast={c.toast} user={c.user} wsStatus={c.wsStatus} onNavigate={c.go} />,
  reliability: (c) => <v.Reliability managers={c.managers} toast={c.toast} />,
  logs: (c) => full(<v.Logs logs={c.logs} />),
  settings: (c) => <v.Settings orchestrator={c.control} iteration={c.iteration} actions={c.actions} theme={c.theme} setTheme={c.setTheme} toast={c.toast} />,
  admin: (c) => (anyRight(c.user)
    ? <v.Admin user={c.user} toast={c.toast} onConfigSaved={c.reloadConfig} onNavigate={c.go} />
    : <p className="p-8 text-center text-slate-500">{tr('This page is for who looks after ISL.')}</p>),
};

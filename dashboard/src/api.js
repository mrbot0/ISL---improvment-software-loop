import { say } from './serverText.js';
import { addressOf, shownTeam } from './team.js';
import { talkOver } from './looking.js';
import { passwordAgain } from './passwordAgain.js';
import { signInAgain } from './signInAgain.js';
import { saveAllTheSame } from './meanwhile.js';
import { lookingAs, saysAsWho, stopLooking } from './lookingAs.js';
import { sending } from './unsaved.js';
import { keep } from './failures.js';
import { refused } from './fieldErrors.js';
import { timed } from './browserReports.js';
import { serverSays, t as tr } from './i18n.js';

const json = async (res) => {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Who is not in yet has nothing to be told: the words of the server are many, and this answer is the one of every first visit.
    if (body.error !== 'Not authenticated') await serverSays().catch(() => {});
    const err = new Error(say(body.error || body.reason) || `HTTP ${res.status}`);
    err.raw = body.error; // as the server wrote it, for the code that has to recognise it
    err.status = res.status;
    err.code = res.headers?.get?.('x-isl-request') ?? null; // in the log of ISL, beside what happened
    if (body.field) err.field = body.field;
    if (Array.isArray(body.errors)) err.errors = body.errors;
    if (body.needsCode) err.needsCode = true;
    if (body.needsPassword) err.needsPassword = true;
    if (res.status === 401 && body.error === 'Not authenticated') err.ended = true;
    if (body.meanwhile) err.meanwhile = body.meanwhile;
    // The role that was put on is gone, or is no longer theirs to give: they are themselves again.
    if (body.notAs) stopLooking();
    // The rule changed while the page was open: whoever holds the session shows the way to set it up.
    if (body.mustEnrol || body.mustChangePassword) window.dispatchEvent(new Event('isl:enrol'));
    // The team this page was looking at went home: where it can be opened again is what is left to show.
    if (body.noTeam && shownTeam()) location.replace(addressOf(null, '#/projects'));
    throw keep(err);
  }
  return body;
};

/** What the browser says when nobody answers is in its own words, and different in each. */
const ask = (url, options) => timed(url, options, () => fetch(url, options)).catch((e) => { throw e.name === 'AbortError' ? e : keep(Object.assign(new Error(tr('ISL does not answer')), { unreachable: true, cause: e })); });

/** The project the page is showing: a click on its rows is about that one, whatever was opened meanwhile. */
let shown = null;
export const showing = (project) => { shown = project ?? null; };
const about = () => { const id = shown || shownTeam(); return id ? { 'x-isl-project': id } : {}; };

/** As it is: also when the session has ended, for who has to know just that. */
const look = (url) => ask(url, { headers: { ...(shownTeam() && { 'x-isl-project': shownTeam() }), ...saysAsWho() } }).then(json);
/** The session ended with the page open: the page stays, they sign in again over it, and what was asked is asked again. */
const get = (url) => look(url).catch(async (e) => { if (e.ended && (await signInAgain())) return look(url); throw e; });

const A_TRIAL = /\/(preview|simulate|check|look|try|validate-path)$/; // it sends what is written, and saves nothing
const send = (method) => async (url, body) => {
  const from = sending();
  let { writing } = from;
  const go = () => ask(url, {
    method,
    headers: { 'content-type': 'application/json', ...about(), ...saysAsWho(), ...(writing && { 'x-isl-writing': writing }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).then(json);
  /** What the server wants first, asked to the person: true when it can be tried again. */
  const settled = async (e) => {
    if (e.needsPassword) return passwordAgain(); // it weighs, and the password was typed a while ago
    if (e.ended) return signInAgain();
    if (!e.meanwhile) return false;
    writing = null;
    const theirs = from.same(e.meanwhile); // somebody else changed the page, but not what is being saved
    return !theirs.length || saveAllTheSame(theirs);
  };
  for (let times = 0; ; times++) {
    try {
      const answer = await go();
      if (!A_TRIAL.test(url)) from.arrived();
      return answer;
    } catch (e) {
      if (times <= 3 && await settled(e)) continue;
      if (e.field && refused(from.form, body, e.field, e.message)) e.there = Date.now(); // under the field it is about
      throw e;
    }
  }
};

const post = send('POST');
const put = send('PUT');
const patch = send('PATCH');
const del = send('DELETE');

/** The query of a page of a list, with only what was asked for. */
const page = (of = {}) => {
  const q = new URLSearchParams(Object.entries(of).filter(([, v]) => v)).toString();
  return q && `?${q}`;
};

export const api = {
  state: () => get('/api/state'),
  health: () => get('/api/health'),
  inbox: () => get('/api/inbox'),
  inboxPeople: (id) => get('/api/inbox/people?' + new URLSearchParams({ id })),
  putOff: (id, until) => post('/api/inbox/later', { id, until }),
  giveItem: (id, body) => post('/api/inbox/give', { id, ...body }),
  comments: (about) => get('/api/comments?' + new URLSearchParams({ about })),
  commentCounts: (kind) => get('/api/comments/counts?' + new URLSearchParams({ kind })),
  addComment: (body) => post('/api/comments', body),
  changeComment: (id, body) => put(`/api/comments/${id}`, body),
  removeComment: (id) => del(`/api/comments/${id}`),
  teamViews: () => get('/api/team-views'),
  shareView: (body) => post('/api/team-views', body),
  removeTeamView: (id) => del(`/api/team-views/${id}`),
  accessRequests: () => get('/api/access-requests'),
  askForAccess: (body) => post('/api/access-requests', body),
  answerAccess: (id, body) => post(`/api/access-requests/${id}/answer`, body),
  historySince: (about, ms) => get('/api/history?' + new URLSearchParams({ about, since: ms })), // what the others did in the last `ms`
  history: (about, before) => get('/api/history' + page({ about, before })),
  setIsolation: (body) => put('/api/isolation', body),
  managers: () => get('/api/managers'),
  managersHistory: (during) => get('/api/managers/history' + page(during)),
  manager: (name) => get(`/api/managers/${encodeURIComponent(name)}`),
  askManager: (name, question) => get(`/api/managers/${encodeURIComponent(name)}/answer?` + new URLSearchParams({ question })),
  managerSettings: () => get('/api/managers/settings'),
  saveManagerSettings: (patch) => post('/api/managers/settings', patch),
  tryThreshold: (key, value) => get('/api/managers/try?' + new URLSearchParams({ key, value })),
  decideAdvice: (id, body) => post(`/api/managers/advice/${id}`, body),
  today: () => get('/api/managers/today'),
  setManagerEnabled: (name, enabled) => post(`/api/managers/${encodeURIComponent(name)}/enabled`, { enabled }),
  logs: (q = {}) => get('/api/logs?' + new URLSearchParams(q)),

  updateAgent: (id, body) => patch(`/api/agents/${id}`, body),
  // What it is told to be, version by version, and how sure it says it is next to how it went.
  agentPrompts: (id) => get(`/api/agents/${id}/prompts`),
  agentInstructions: (id) => get(`/api/agents/${id}/instructions`),
  tryAgentPrompt: (id, systemPrompt) => post(`/api/agents/${id}/prompts/trial`, { systemPrompt }),
  endAgentTrial: (id, keep) => post(`/api/agents/${id}/prompts/trial/end`, { keep }),
  restoreAgentPrompt: (id, version) => post(`/api/agents/${id}/prompts/${version}/restore`, {}),
  calibration: () => get('/api/calibration'),
  // What was said during a run, word for word.
  conversations: (of) => get('/api/conversations?' + new URLSearchParams(of)),
  conversation: (id) => get(`/api/conversations/${id}`),
  writingLanguage: () => get('/api/writing-language'),
  languages: () => get('/api/languages'),
  languageWords: (code) => get(`/api/languages/${code}`),
  saveLanguage: (code, words) => put(`/api/languages/${code}`, words),
  translateLanguage: (code, sentences) => post(`/api/languages/${code}/translate`, sentences),
  stopLanguage: (code) => post(`/api/languages/${code}/stop`),
  removeLanguage: (code) => del(`/api/languages/${code}`),
  look: () => get('/api/look'),
  saveLook: (look) => put('/api/look', look),
  companyNotices: () => get('/api/company-notices'), // { list, changesIn }
  allCompanyNotices: () => get('/api/company-notices/all'),
  writeNotice: (body) => post('/api/company-notices', body),
  changeNotice: (id, body) => put(`/api/company-notices/${id}`, body),
  removeNotice: (id) => del(`/api/company-notices/${id}`),
  setWritingLanguage: (language) => post('/api/writing-language', { language }),
  runAgent: (id, instruction) => post(`/api/agents/${id}/run`, { instruction }),

  // The single control plane — one loop, one switch.
  control: () => get('/api/control'),
  controlStart: () => post('/api/control/start'),
  controlStop: () => post('/api/control/stop'),
  controlCancel: () => post('/api/control/cancel'),
  controlForgetWaiting: () => post('/api/control/waiting/clear'),
  controlRestartLoop: () => post('/api/control/restart-loop'),
  // Arresto completo: ferma il loop, chiude il server e impedisce al supervisore di riavviarlo.
  controlShutdown: () => post('/api/control/shutdown'),
  // Albero di lavoro: GET classifica senza toccare, POST agisce solo sui percorsi scelti.
  treeAnalyse: () => get('/api/tree/clean'),
  treeClean: (paths) => post('/api/tree/clean', { paths }),
  controlRun: () => post('/api/control/run'),
  runEstimate: () => get('/api/control/estimate'),
  controlRestart: (id) => post(`/api/control/restart/${id}`),
  controlConfig: (body) => post('/api/control/config', body),

  // Failed-runs board: error / interrupted / empty / rolled_back runs to triage.
  problemRuns: (status) => get('/api/runs/problems' + (status ? '?' + new URLSearchParams({ status }) : '')),
  restartAllRuns: (ids) => post('/api/runs/restart-all', ids ? { ids } : {}),
  dismissRun: (id) => post(`/api/runs/${id}/dismiss`),
  dismissAllRuns: () => post('/api/runs/dismiss-all'),

  services: () => get('/api/services'),
  tryServices: () => post('/api/services/try'), // only requests that change nothing
  surveyBacklog: () => post('/api/backlog/survey'),
  resetBacklog: (body) => post('/api/backlog/reset', body),
  backlogClaims: () => get('/api/backlog/claims'),
  reclaimBacklog: (body) => post('/api/backlog/reclaim', body || {}),

  proposal: (id) => get(`/api/proposals/${id}`),
  approve: (id, note) => post(`/api/proposals/${id}/approve`, { note }),
  reject: (id, reason) => post(`/api/proposals/${id}/reject`, { reason }),
  reverify: (id) => post(`/api/proposals/${id}/reverify`),

  chatThreads: (q = '') => get('/api/chat/threads?' + new URLSearchParams({ q })),
  chatThread: (id) => get(`/api/chat/threads/${id}`),
  renameChat: (id, title) => patch(`/api/chat/threads/${id}`, { title }),
  deleteChat: (id) => del(`/api/chat/threads/${id}`),

  // iteration engine
  // The path stays a literal and the query is built beside it: an endpoint hidden inside a
  // template interpolation cannot be checked against the server's routes.
  events: (limit, before) => get('/api/events' + page({ limit, before })),
  iterations: (limit, before, during) => get('/api/iterations' + page({ limit, before, ...during })),
  proposals: (of = {}) => get('/api/proposals' + page(of)),
  iteration: (id) => get(`/api/iterations/${id}`),
  iterationEvents: (id) => get(`/api/iterations/${id}/events`),
  backlog: () => get('/api/backlog'),
  setKpi: (body) => post('/api/kpi', body),
  // Per-user preferences: scoped to the session server-side, never by a user id in the request.
  preferences: () => get('/api/preferences'),
  savePreferences: (body) => put('/api/preferences', body),
  boards: () => get('/api/boards'),
  createBoard: (body) => post('/api/boards', body),
  saveBoard: (id, body) => put(`/api/boards/${id}`, body),
  deleteBoard: (id) => del(`/api/boards/${id}`),
  readNotifications: () => post('/api/notifications/read'),
  markNotifications: (ids, mark) => post('/api/notifications/mark', { ids, mark }), // 'away', 'unread', or null to take the mark away
  pushDevices: () => get('/api/notifications/devices'),
  addPushDevice: (body) => post('/api/notifications/devices', body),
  changePushDevice: (id, body) => put(`/api/notifications/devices/${id}`, body),
  removePushDevice: (id) => del(`/api/notifications/devices/${id}`),
  tryPushDevice: (id) => post(`/api/notifications/devices/${id}/try`),
  promote: (upTo, opts = {}) => post('/api/deploy/promote', { ...(upTo ? { upTo } : {}), ...opts }),
  filesTree: (p = '', ref = 'main') => get('/api/files/tree?' + new URLSearchParams({ path: p, ref })),
  fileRead: (p, ref = 'main') => get('/api/files/read?' + new URLSearchParams({ path: p, ref })),
  fileWrite: (p, content) => post('/api/files/write', { path: p, content }),
  filesSearch: (q, ref = 'main') => get('/api/files/search?' + new URLSearchParams({ q, ref })),
  filesStatus: () => get('/api/files/status'),
  fileDiff: (p) => get('/api/files/diff?' + new URLSearchParams({ path: p })),
  runtime: () => get('/api/runtime'),
  runtimeTarget: (target) => post('/api/runtime/target', { target }),
  runtimeUp: () => post('/api/runtime/up'),
  runtimeDown: () => post('/api/runtime/down'),
  runtimeRestart: () => post('/api/runtime/restart'),
  runtimeHeal: () => post('/api/runtime/heal'),
  runtimeAutoHeal: (on) => post('/api/runtime/autoheal', { on }),
  // Per-container controls. The server refuses any compose flag that would delete a volume, so
  // none of these can reach the database.
  runtimeService: (name, action) => post(`/api/runtime/service/${encodeURIComponent(name)}/${action}`),
  runtimeServiceLogs: (name, lines = 200) => get(`/api/runtime/service/${encodeURIComponent(name)}/logs?lines=${lines}`),
  runtimeSchema: () => get('/api/runtime/schema'),
  runtimeSchemaIntegrity: () => get('/api/runtime/schema/integrity'),
  runtimeSetCompose: (file) => post('/api/runtime/compose', { file }),
  runtimeBrowse: (dir = '') => get('/api/runtime/browse?' + new URLSearchParams({ dir })),
  addFeature: (body) => post('/api/backlog/features', body),
  repairFromError: (body) => post('/api/backlog/from-error', body),
  libraries: () => get('/api/backlog/libraries'),
  planUpgrade: (body) => post('/api/backlog/upgrade', body),
  createAgent: (body) => post('/api/agents', body), // `from`: the one it starts from
  agentToCopy: (id) => get(`/api/agents/${id}/copy`),
  deleteAgent: (id) => del(`/api/agents/${id}`),
  lookAtPlugin: (folder) => post('/api/agents/plugins/look', { folder }),
  importPlugin: (folder) => post('/api/agents/plugins', { folder }),
  skills: () => get('/api/skills'),
  skillText: (name) => get(`/api/skills/text?name=${encodeURIComponent(name)}`),
  createSkill: (body) => post('/api/skills', body),
  updateSkill: (name, change) => put(`/api/skills/${encodeURIComponent(name)}`, change),
  deleteSkill: (name) => del(`/api/skills/${encodeURIComponent(name)}`),
  handbook: () => get('/api/handbook'),
  handbookPage: (name) => get(`/api/handbook/page?name=${encodeURIComponent(name)}`),
  searchHandbook: (q) => get(`/api/handbook/search?q=${encodeURIComponent(q)}`),
  setHandbook: (change) => put('/api/handbook', change),
  lookAtSkills: (folder) => post('/api/skills/look', { folder }),
  importSkills: (folder, names) => post('/api/skills/import', { folder, names }),
  removePlugin: (name) => del(`/api/agents/plugins/${encodeURIComponent(name)}`),
  updateFeature: (id, body) => patch(`/api/backlog/features/${id}`, body),
  updateFeatures: (ids, body) => patch('/api/backlog/features', { ids, ...body }),
  deleteFeature: (id) => del(`/api/backlog/features/${id}`),
  report: () => get('/api/report'),

  /* ------------------------------- auth -------------------------------- */
  login: (email, password, more = {}) => post('/api/auth/login', { email, password, ...more }),
  logout: () => post('/api/auth/logout'),
  me: () => get('/api/auth/me'),
  /** Without waiting for anybody to sign in: it is what tells whether they have. */
  whoIsIn: () => look('/api/auth/me'),
  // Is it still them: `{password}`, or `{code}` for who came in through the company. `proof`: did they show it there.
  confirmItIsMe: (body) => post('/api/auth/confirm', body),
  proof: () => get('/api/auth/proof'),
  signInOptions: () => get('/api/auth/options'),
  finishSignIn: (code) => post('/api/auth/sso/code', { code }),
  mySessions: () => get('/api/auth/sessions'),
  endMySession: (id) => del(`/api/auth/sessions/${id}`),
  changePassword: (currentPassword, newPassword) => post('/api/auth/password', { currentPassword, newPassword }),
  secondFactor: () => get('/api/auth/second-factor'),
  // Keys for scripts. The new one is in the answer, and nowhere else.
  keys: () => get('/api/auth/keys'),
  makeKey: (body) => post('/api/auth/keys', body),
  connectEditor: (body) => post('/api/auth/editor', body), // { challenge, name } → the code that connects it
  removeKey: (id) => del(`/api/auth/keys/${id}`),
  startSecondFactor: (password) => post('/api/auth/second-factor/start', { password }),
  turnOnSecondFactor: (code) => post('/api/auth/second-factor/on', { code }),
  renewRecoveryCodes: (password, code) => post('/api/auth/second-factor/codes', { password, code }),
  turnOffSecondFactor: (password, code) => post('/api/auth/second-factor/off', { password, code }),

  /* ----------------------------- projects ------------------------------ */
  projects: () => get('/api/projects'),
  projectsOverview: () => get('/api/projects/overview'),
  economics: (during) => get('/api/projects/economics' + page(during)),
  campaigns: () => get('/api/projects/campaigns'),
  startCampaign: (body) => post('/api/projects/campaigns', body),
  /** pause | resume | stop | again | separate | release | undo */
  steerCampaign: (id, what) => post(`/api/projects/campaigns/${id}/${what}`),
  campaignPart: (id, part) => get(`/api/projects/campaigns/${id}/parts/${part}`),
  decideCampaignPart: (id, part, verdict, note) => post(`/api/projects/campaigns/${id}/parts/${part}/decide`, { verdict, note }),
  setCompanyFigures: (figures) => put('/api/admin/company-figures', figures),
  switchProject: (id) => post('/api/projects/active', { id }),
  startTeam: (id) => post(`/api/projects/${encodeURIComponent(id)}/team`),
  stopTeam: (id) => del(`/api/projects/${encodeURIComponent(id)}/team`),
  createProject: (body) => post('/api/projects', body),
  updateProject: (id, body) => patch(`/api/projects/${id}`, body),
  archiveProject: (id) => post(`/api/projects/${id}/archive`),
  changeSource: (id, codePath) => post(`/api/projects/${id}/source`, { codePath }),
  validatePath: (path, fresh = false) => post('/api/projects/validate-path', { path, fresh }),
  projectQuestions: () => get('/api/projects/questions'),
  projectFolders: () => get('/api/admin/project-folders'),
  saveProjectFolders: (folders) => put('/api/admin/project-folders', { folders }),
  browseFolders: (dir = '') => get('/api/projects/browse?' + new URLSearchParams({ dir })),

  /* ------------------------------ admin -------------------------------- */
  companyRules: () => get('/api/admin/company-rules'), // { rules, outcomes, conditions }
  saveCompanyRules: (body) => put('/api/admin/company-rules', body),
  approvedModels: () => get('/api/admin/approved-models'), // { on, models, inUse, known }
  saveApprovedModels: (body) => put('/api/admin/approved-models', body),
  spendingLimits: () => get('/api/admin/limits'), // { limits, usedBy, who, currency, anyPrice }
  saveSpendingLimits: (limits) => put('/api/admin/limits', { limits }),
  adminOverview: () => get('/api/admin/overview'),
  users: () => get('/api/admin/users'),
  person: (id) => get(`/api/admin/users/${id}`),
  endPersonSession: (id, session) => del(`/api/admin/users/${id}/sessions/${session}`),
  removePersonKey: (id, key) => del(`/api/admin/users/${id}/keys/${key}`),
  givePersonRole: (id, project, role, until = null) => put(`/api/admin/users/${id}/roles/${encodeURIComponent(project)}`, { role, until }),
  takePersonRole: (id, project) => del(`/api/admin/users/${id}/roles/${encodeURIComponent(project)}`),
  closeProject: (id, closed) => put(`/api/projects/${encodeURIComponent(id)}/closed`, { closed }),
  adminRoles: () => get('/api/admin/roles'),
  createRole: (body) => post('/api/admin/roles', body),
  updateRole: (id, body) => patch(`/api/admin/roles/${id}`, body),
  deleteRole: (id) => del(`/api/admin/roles/${id}`),
  createUser: (body) => post('/api/admin/users', body),
  updateUser: (id, body) => patch(`/api/admin/users/${id}`, body),
  deleteUser: (id) => del(`/api/admin/users/${id}`),
  inviteAgain: (id) => post(`/api/admin/users/${id}/invite`),
  resetSecondFactor: (id) => del(`/api/admin/users/${id}/second-factor`),
  untieCompany: (id) => del(`/api/admin/users/${id}/company`),
  erasePerson: (id, email) => post(`/api/admin/users/${id}/erase`, { email }),
  // Every change to the groups answers with all of them.
  groups: () => get('/api/admin/groups'),
  createGroup: (body) => post('/api/admin/groups', body),
  updateGroup: (id, body) => patch(`/api/admin/groups/${id}`, body),
  deleteGroup: (id) => del(`/api/admin/groups/${id}`),
  joinGroup: (id, user) => put(`/api/admin/groups/${id}/members/${user}`),
  leaveGroup: (id, user) => del(`/api/admin/groups/${id}/members/${user}`),
  giveGroupRole: (id, project, role) => put(`/api/admin/groups/${id}/roles/${encodeURIComponent(project)}`, { role }),
  takeGroupRole: (id, project) => del(`/api/admin/groups/${id}/roles/${encodeURIComponent(project)}`),
  sso: () => get('/api/admin/sso'),
  saveSso: (body) => put('/api/admin/sso', body),
  tieMeToTheCompany: () => post('/api/admin/sso/me'),
  scim: () => get('/api/admin/scim'),
  renewScimKey: () => post('/api/admin/scim/key'),
  setScimRole: (role) => put('/api/admin/scim', { role }),
  turnOffScim: () => del('/api/admin/scim'),
  adminSecurity: () => get('/api/admin/security'),
  setAdminSecurity: (body) => put('/api/admin/security', body),
  secrets: () => get('/api/admin/secrets'),
  readSecrets: () => post('/api/admin/secrets/read'),
  machines: () => get('/api/admin/machines'),
  handOver: () => post('/api/admin/machines/hand-over'),
  vault: () => get('/api/vault'),
  forwarding: () => get('/api/admin/forwarding'),
  addForwarding: (body) => post('/api/admin/forwarding', body),
  changeForwarding: (id, body) => put(`/api/admin/forwarding/${id}`, body),
  removeForwarding: (id) => del(`/api/admin/forwarding/${id}`),
  tryForwarding: (id) => post(`/api/admin/forwarding/${id}/try`),
  auditPage: (of) => get('/api/admin/audit/page' + page(of)), // { rows, total, next }
  adminSessions: () => get('/api/admin/sessions'),
  revokeUserSessions: (id) => post(`/api/admin/users/${id}/revoke-sessions`),
  adminSystem: () => get('/api/admin/system'),
  slowRequests: () => get('/api/admin/slow-requests'),
  /** Apart from the others: it is the page that speaks and not the person, so it asks nobody to sign in, and it arrives also while the page closes. */
  tellReports: (reports, leaving) => fetch('/api/browser-reports', { method: 'POST', keepalive: leaving, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reports }) }).then((r) => (r.ok ? r.json() : null)),
  browserReports: () => get('/api/admin/browser-reports'),
  wantReports: (on) => put('/api/admin/browser-reports', { on }),
  forgetReports: (ids) => post('/api/admin/browser-reports/forget', { ids }),

  // Copies of the databases, and how long things are kept
  backups: () => get('/api/admin/backups'),
  createBackup: () => post('/api/admin/backups'),
  setBackupSettings: (body) => put('/api/admin/backups/settings', body),
  deleteBackup: (name) => del(`/api/admin/backups/${encodeURIComponent(name)}`),
  restoreBackup: (name) => post(`/api/admin/backups/${encodeURIComponent(name)}/restore`),
  setRetention: (body) => put('/api/admin/retention', body),
  cleanNow: () => post('/api/admin/retention/clean'),

  // Database explorer (admin, read-only)
  databases: () => get('/api/admin/databases'),
  dbTables: (db) => get('/api/admin/db/tables?' + new URLSearchParams({ db })),
  dbRows: (db, table, limit = 50, offset = 0) => get('/api/admin/db/rows?' + new URLSearchParams({ db, table, limit, offset })),
  dbQuery: (db, sql) => post('/api/admin/db/query', { db, sql }),

  // Dashboard control (menus / default view)
  dashboardConfig: () => get('/api/dashboard-config'),
  adminDashboardConfig: () => get('/api/admin/dashboard-config'),
  saveDashboardConfig: (cfg) => put('/api/admin/dashboard-config', cfg),

  /* ----------------------------- context ------------------------------- */
  context: () => get('/api/context'),
  contextBuild: (force = false) => post('/api/context/build', { force }),
  glossary: () => get('/api/context/glossary'),
  defineTerm: (term, definition) => post('/api/context/glossary', { term, definition }),
  forgetTerm: (term) => post('/api/context/glossary/forget', { term }),
  contextIngest: () => post('/api/context/ingest'),
  contextVerify: () => post('/api/context/verify'),
  answerQuestion: (id, answer) => post(`/api/context/questions/${id}`, { answer }),
  contextDocuments: () => get('/api/context/documents'),
  contextDocument: (id) => get(`/api/context/documents/${id}`),
  contextFindings: () => get('/api/context/findings'),
  resolveFinding: (id) => post(`/api/context/findings/${id}/resolve`),
  contextSituation: () => get('/api/context/situation'),
  decisions: () => get('/api/decisions'),
  healthIndex: (during) => get('/api/health-index' + page(during)),
  timeline: (during) => get('/api/timeline' + page(during)), // what changed meanwhile: releases, models, instructions, rules
  healthSnapshot: () => post('/api/health-index/snapshot', {}),
  debt: (during) => get('/api/debt' + page(during)),
  debtToBacklog: (area) => post('/api/debt/backlog', { area }),
  // Models & LLM
  models: () => get('/api/models'),
  detectModels: () => post('/api/models/detect', {}),
  setModelConfig: (body) => post('/api/models/config', body),
  // Which model each agent works with, who decided it, and the operator's own choice.
  modelAssignments: () => get('/api/models/assignments'),
  looks: () => get('/api/looks'),
  lookPicture: (id) => `/api/looks/${id}/picture`,
  setLookPages: (pages) => post('/api/looks/pages', { pages }),
  modelsBench: () => get('/api/models/bench'),
  startBench: (models) => post('/api/models/bench', { models }),
  stopBench: () => post('/api/models/bench/stop'),
  compareModels: (during) => get('/api/models/compare' + page(during)),
  setModelDuels: (enabled) => post('/api/models/assignments/duels', { enabled }),
  setModelAuto: (enabled) => post('/api/models/assignments/auto', { enabled }),
  chooseModels: (choice) => post('/api/models/assignments', choice), // { agents, way: manager | among | fixed, models }
  resetModelConfig: () => post('/api/models/reset', {}),
  testModel: (model, embedding = false) => post('/api/models/test', { model, embedding }),
  // Obtaining a model, and handing it to the agents once it has proved it answers.
  modelPulls: () => get('/api/models/pulls'),
  pullModel: (model, opts = {}) => post('/api/models/pull', { model, ...opts }),
  cancelPull: (model) => post('/api/models/pull/cancel', { model }),
  adoptModel: (model, opts = {}) => post('/api/models/adopt', { model, ...opts }),

  // Repair: diagnose the app as it stands, and produce a change that would fix it.
  repairState: () => get('/api/repair'),
  repairDiagnose: () => post('/api/repair/diagnose', {}),
  repairRun: (commit) => post('/api/repair/run', commit ? { commit } : {}),
  // Try to make a commit that is blocking a promotion promotable.
  autofixCommit: (sha) => post('/api/deploy/autofix', { sha }),
  // The authoritative check: does the code actually work at the commit being promoted TO?
  verifyCommit: (sha) => post('/api/deploy/verify', { sha }),
  // The promote agent: work out what can land without the broken commits (planning touches nothing),
  // then apply exactly what was approved.
  planPromotion: (exclude = []) => post('/api/deploy/plan', { exclude }),
  applyPromotionPlan: (shas, opts = {}) => post('/api/deploy/apply-plan', { shas, ...opts }),
  structural: () => get('/api/structural'),
  seedStructural: (max = 5) => post('/api/structural/seed', { max }),
  dependencies: () => get('/api/dependencies'),
  scanDependencies: () => post('/api/dependencies/scan', {}),
  allowDependencyLookup: (on) => post('/api/dependencies/lookup', { on }),
  remediation: () => get('/api/dependencies/remediate'),
  startRemediation: (projectDir) => post('/api/dependencies/remediate', projectDir ? { projectDir } : {}),
  blastRadius: (file) => get('/api/blast-radius?' + new URLSearchParams({ file })),
  refactorPlan: (file) => get('/api/refactor/plan?' + new URLSearchParams({ file })),
  coverage: () => get('/api/coverage'),
  seedCoverage: (max = 5) => post('/api/coverage/seed', { max }),
  // Real per-line coverage: `measureCoverage` only STARTS the run (it is a full test suite);
  // `measuredCoverage` is polled for its state and its result.
  measuredCoverage: () => get('/api/coverage/measured'),
  measureCoverage: () => post('/api/coverage/measure', {}),
  impact: () => get('/api/impact'),
  projectMap: () => get('/api/project-map'),
  dependencyGraph: () => get('/api/dependency-graph'),
  backlogDuplicates: () => get('/api/backlog/duplicates'),
  dedupBacklog: () => post('/api/backlog/dedup', {}),
  frontendAudit: () => get('/api/frontend-audit'),
  seedFrontendAudit: (max = 5) => post('/api/frontend-audit/seed', { max }),
  knowledge: (q) => get('/api/knowledge?' + new URLSearchParams({ q })),
  buildEmbeddings: () => post('/api/knowledge/embed', {}),
  schedule: () => get('/api/schedule'),
  setSchedule: (body) => post('/api/schedule', body),
  runScheduleNow: () => post('/api/schedule/run-now', {}),
  crossProject: () => get('/api/cross-project'),
  applyCrossProject: (from, to, max = 10) => post('/api/cross-project/apply', { from, to, max }),
  flaky: () => get('/api/flaky'),
  setFlakyRetries: (retries) => post('/api/flaky/retries', { retries }),
  scanFlaky: (body = {}) => post('/api/flaky/scan', body),
  setFlakyQuarantine: (on) => post('/api/flaky/quarantine', { on }),
  releaseFlakyTest: (id) => post('/api/flaky/release', { id }),
  regressionCommits: () => get('/api/regression/commits'),
  bisectResult: () => get('/api/regression/bisect'),
  startBisect: (body = {}) => post('/api/regression/bisect', body),
  revertCommit: (sha) => post('/api/regression/revert', { sha }),
  digest: (of = { hours: 24 }) => get('/api/digest' + page(of)),
  digestSince: (since) => get(`/api/digest?since=${since}`),
  changelog: () => get('/api/changelog'),
  reviewQueue: (status = '') => get('/api/review-queue' + (status ? '?' + new URLSearchParams({ status }) : '')),
  decideReview: (id, verdict, note) => post(`/api/review-queue/${id}/decide`, note ? { verdict, note } : { verdict }),
  giveReview: (id, body) => post(`/api/review-queue/${id}/assign`, body), // { to, hours }, or { to: null } to take it back
  setReviewDuty: (body) => post('/api/review-queue/duty', body), // { automatic?, hours? }
  autoPromote: () => get('/api/auto-promote'),
  setAutoPromote: (enabled) => post('/api/auto-promote/enabled', { enabled }),
  runAutoPromote: () => post('/api/auto-promote/run', { force: true }),
  dora: (during) => get('/api/dora' + page(during)),
  doraCheck: () => post('/api/dora/check', {}),
  setDoraBakeWindow: (minutes) => post('/api/dora/bake-window', { minutes }),
  setDoraAutoRevert: (mode) => post('/api/dora/auto-revert', { mode }),
  askForChange: (upTo) => post('/api/deploy/change-request', { upTo }),
  lookAtChangeRequest: () => post('/api/deploy/change-request/look', {}),
  undoRelease: (id) => post(`/api/dora/${id}/undo`, {}),
  resolveDoraBreach: (id) => post(`/api/dora/${id}/resolve`, {}),
  changeBudget: () => get('/api/change-budget'),
  setChangeBudget: (body) => post('/api/change-budget', body),
  // Governance (enterprise controls)
  // Cost governance. The hard cap here is what stops iterations starting, so the screen that
  // shows it is the one an operator reaches from the "iterations stopped" notification.
  costGovernance: (during) => get('/api/governance/cost' + page(during)),

  // ── the rules a change has to pass, and how much the fleet may do alone ─────
  coverageGate: () => get('/api/coverage-gate'), // { mode, minPct, modes, defaultMinPct }
  setCoverageGate: (body) => post('/api/coverage-gate', body), // { mode?, minPct? }
  scopeGate: () => get('/api/scope-gate'), // { mode, modes }
  setScopeGate: (mode) => post('/api/scope-gate', { mode }),
  mutationCheck: () => get('/api/mutation-check'), // { mode, modes }
  setMutationCheck: (mode) => post('/api/mutation-check', { mode }),
  copiedCode: () => get('/api/copied-code'), // { mode, modes }
  setCopiedCode: (mode) => post('/api/copied-code', { mode }),
  autonomy: () => get('/api/autonomy'), // { mode, health, guardDrop, … }
  setAutonomy: (guardDrop) => post('/api/autonomy', { guardDrop }),
  modelRouting: () => get('/api/models/routing'), // { config }
  setModelRouting: (body) => post('/api/models/routing', body), // a partial config, or { reset: true }
  policy: () => get('/api/governance/policy'), // { policy, outcomes, conditions }
  setPolicy: (policy) => post('/api/governance/policy', policy),
  simulatePolicy: (policy) => post('/api/governance/policy/simulate', { policy }),
  roles: () => get('/api/governance/roles'), // { roles, capabilities, grants, you }
  grantRole: (userId, role, until = null) => post('/api/governance/roles', { userId, role, until }),
  revokeRole: (userId) => del(`/api/governance/roles/${encodeURIComponent(userId)}`),
  evalSet: () => get('/api/governance/eval'), // { set, baseline }
  freezeEvalSet: () => post('/api/governance/eval/freeze', {}),
  compareConfigs: (candidate) => post('/api/governance/eval/compare', { candidate }),
  checkProtected: (files) => post('/api/governance/protected/check', { files }),
  sealAudit: (note) => post('/api/governance/audit/seal', { note }),
  verifyEvidence: (pack) => post('/api/governance/evidence/verify', { pack }),
  signing: () => get('/api/governance/signing'), // { commits, keys, mayChange }
  signCommits: (on) => post('/api/governance/signing/commits', { on }),
  newSigningKey: () => post('/api/governance/signing/key'),
  attestations: () => get('/api/governance/attestations'),
  attestation: (id) => get(`/api/governance/attestations/${id}`),
  verifyAttestation: (attestation) => post('/api/governance/attestations/verify', { attestation }),
  controls: (period = {}) => get('/api/governance/controls?' + new URLSearchParams(period)),

  // ── what consumers outside the repository depend on ─────────────────────────
  contract: () => get('/api/contract'), // { counts, … }
  /** Without `head`, `base` is compared with the files on disk. */
  contractDiff: (base = 'HEAD', head) => get('/api/contract/diff?' + new URLSearchParams(head ? { base, head } : { base })),
  similarChanges: (q) => get('/api/similar-changes?' + new URLSearchParams({ q })), // { query, changes }

  // ── the pull request of the agents ──────────────────────────────────────────
  request: () => get('/api/deploy/request'),
  lookAtRequest: () => post('/api/deploy/request/look', {}),
  openRequest: () => post('/api/deploy/request/open', {}),
  bringIn: () => post('/api/deploy/request/bring', {}),
  mergeRequest: () => post('/api/deploy/request/merge', {}),
  keepRequest: (keep) => post('/api/deploy/request/mode', { keep }), // look | bring | merge
  joinedDiff: (sha) => get(`/api/deploy/request/joined/${sha}`),

  // ── the application tried out ───────────────────────────────────────────────
  previews: () => get('/api/previews'),
  openPreview: (commit) => post('/api/previews', { commit }),
  closePreview: (id) => del(`/api/previews/${id}`),
  attacks: () => get('/api/attacks'),
  runAttacks: () => post('/api/attacks/run', {}),
  setAttacksMode: (mode) => post('/api/attacks/mode', mode), // { runs, writes }
  attacksToWork: (kinds) => post('/api/attacks/work', { kinds }),

  // ── work that never reached the main branch ─────────────────────────────────
  unlanded: (branch) => get('/api/deploy/unlanded' + (branch ? '?' + new URLSearchParams({ branch }) : '')),
  recoveryPatch: (branch) => get('/api/deploy/recovery-patch' + (branch ? '?' + new URLSearchParams({ branch }) : '')),
  parkBranch: (body) => post('/api/deploy/park', body), // { dryRun?, force? }
  setCostBudget: (body) => post('/api/governance/cost/budget', body),
  setCostRates: (body) => post('/api/governance/cost/rates', body),
  qualityGates: () => get('/api/governance/gates'),
  setQualityGates: (body) => post('/api/governance/gates', body),
  protectedPaths: () => get('/api/governance/protected'),
  setProtectedPaths: (paths) => post('/api/governance/protected', { paths }),
  repoSecrets: () => get('/api/governance/secrets'),
  scanRepoSecrets: () => post('/api/governance/secrets/scan', {}),
  licences: () => get('/api/governance/licences'),
  scanLicences: () => post('/api/governance/licences/scan', {}),
  copiedInProject: () => get('/api/governance/copied'),
  scanCopied: () => post('/api/governance/copied/scan', {}),
  billOfMaterials: () => get('/api/governance/bill-of-materials'),
  apiDescription: () => get('/api/openapi.json'),
  settingsFile: () => get('/api/governance/settings-file'),
  previewSettingsFile: (file) => post('/api/governance/settings-file/preview', { file }),
  importSettingsFile: (file, parts) => post('/api/governance/settings-file', { file, parts }),
  // Data egress: which models ISL may talk to, and the tamper-evident record of what it sent.
  egress: () => get('/api/governance/egress'),
  setEgress: (body) => post('/api/governance/egress', body),
  egressLedger: (of) => get('/api/governance/egress/ledger' + page(of)), // { entries, total, next, chain, checkpoints }
  egressPreview: (text) => post('/api/governance/egress/preview', { text }),
  sealEgress: (note) => post('/api/governance/egress/seal', { note }),
  // Audit trail + compliance evidence packs.
  auditTrail: (of) => get('/api/governance/audit' + page(of)), // { entries, total, next, chain }
  evidenceList: () => get('/api/governance/evidence'),
  evidencePack: (id) => get(`/api/governance/evidence/${id}`),
  evidenceHtmlUrl: (id) => `/api/governance/evidence/${id}?format=html`,
  webhooks: () => get('/api/governance/webhooks'),
  addWebhook: (body) => post('/api/governance/webhooks', body),
  deleteWebhook: (id) => del(`/api/governance/webhooks/${id}`),
  updateWebhook: (id, patch) => put(`/api/governance/webhooks/${id}`, patch),
  testWebhook: (id) => post(`/api/governance/webhooks/${id}/test`),
  webhookDeliveries: (id) => get(`/api/governance/webhooks/${id}/deliveries`),
  resendDelivery: (id) => post(`/api/governance/deliveries/${id}/again`),
  trackers: () => get('/api/governance/trackers'),
  addTracker: (body) => post('/api/governance/trackers', body),
  updateTracker: (id, patch) => put(`/api/governance/trackers/${id}`, patch),
  deleteTracker: (id) => del(`/api/governance/trackers/${id}`),
  lookAtTracker: (id) => post(`/api/governance/trackers/${id}/look`),
  letOutsidePage: (id, version) => post(`/api/governance/trackers/pages/${id}/let`, { version }),
  takeOutsideItem: (id) => post(`/api/governance/trackers/items/${id}/take`),
  setMailServer: (body) => put('/api/governance/webhooks/mail', body),
  setDigestSending: (body) => put('/api/governance/webhooks/digest', body),
  setInsideHosts: (hosts) => put('/api/governance/webhooks/inside', { hosts }),
  injections: () => get('/api/governance/injections'),
  dismissInjection: (id) => del(`/api/governance/injections/${id}`),
  toolchain: () => get('/api/toolchain'),
  scope: () => get('/api/scope'),
  setScope: (body) => post('/api/scope', body),
  resetScope: () => post('/api/scope/reset', {}),
  goal: () => get('/api/goal'),
  setGoal: (text, area = '', figure = {}) => post('/api/goal', { text, area, ...figure }),

  /* --------------------------- cloud / deploy -------------------------- */
  cloudReport: () => get('/api/deploy/cloud'),
  defineStrategy: (cloud) => post('/api/deploy/strategy', { cloud }),
  terraformCheck: () => post('/api/deploy/terraform-check'),
  resolveTerraform: (id) => post(`/api/deploy/terraform-findings/${id}/resolve`),

  /* ------------------------------ summary ------------------------------ */
  summaryCommits: () => get('/api/summary/commits'),
  commitDetail: (id) => get(`/api/summary/commits/${id}`),
  describeCommits: (ids) => post('/api/summary/describe', { ids }),

  /* -------------------------- best practices --------------------------- */
  bestPractices: (q = {}) => get('/api/bestpractices?' + new URLSearchParams(q)),
  addPractice: (body) => post('/api/bestpractices', body),
  deletePractice: (id) => del(`/api/bestpractices/${id}`),

  /* ---------------------------- compliance ----------------------------- */
  compliance: () => get('/api/compliance'),
  complianceCheck: (languages) => post('/api/compliance/check', languages ? { languages } : {}),
  resolveCompliance: (id) => post(`/api/compliance/findings/${id}/resolve`),

  /* --------------------------- shared memory --------------------------- */
  memory: (scope) => get('/api/memory' + (scope ? '?' + new URLSearchParams({ scope }) : '')),
  addMemory: (body) => post('/api/memory', body),
  editMemory: (id, body) => patch(`/api/memory/${id}`, body),
  search: (q) => get(`/api/search?q=${encodeURIComponent(q)}`),
  undo: (token) => post(`/api/undo/${token}`),
  pinMemory: (id, pinned) => post(`/api/memory/${id}/pin`, { pinned }),
  deleteMemory: (id) => del(`/api/memory/${id}`),

  /* ----------------------------- research ------------------------------ */
  research: () => post('/api/research'),
  researchDesk: () => get('/api/research/desk'),
  setResearchDesk: (body) => put('/api/research/desk', body),
  askOnline: (body) => post('/api/research/ask', body),
  stopResearch: (id) => post(`/api/research/notes/${id}/stop`),
  researchToBacklog: (id) => post(`/api/research/notes/${id}/backlog`),
  deleteResearch: (id) => del(`/api/research/notes/${id}`),

  /* ------------------------- export data sets -------------------------- */
  agentsList: () => get('/api/agents'),
  proposalsAll: () => get('/api/proposals?limit=200'),

  /* --------------------------- reliability ----------------------------- */
  reliability: () => get('/api/reliability'),
  reliabilityDistill: () => post('/api/reliability/distill'),
  reliabilitySignal: (id, action) => post(`/api/reliability/signals/${id}/${action}`),
};

/**
 * Streams one chat turn. Yields `{type:'start'|'token'|'tool'|'done'|'error', ...}`.
 * `thread`: the conversation, or none for a new one. `instead`: the message this one takes the place of, with what
 * came after it. `view`: what is open on the page.
 * The server speaks NDJSON so partial lines must be buffered across chunks.
 */
export async function* chatStream(message, { signal, images = [], thread, instead, view } = {}) {
  const res = await ask('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...about(), ...saysAsWho() },
    body: JSON.stringify({ message, images, thread, instead, view }),
    signal,
  });
  if (!res.ok) await json(res); // which throws

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line);
    }
  }
}

/** Auto-reconnecting event socket. Returns an unsubscribe function. */
export function connectEvents(onEvent, onStatus) {
  let ws;
  let closed = false;
  let retry = 500;
  // How far this page has read, so that after a break it gets what it missed and not only what comes next.
  let read = null; // { boot, seq }

  const open = () => {
    if (closed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const asks = new URLSearchParams({ ...(shownTeam() && { project: shownTeam() }), ...(lookingAs() && { as: lookingAs() }), ...(read && { boot: read.boot, after: read.seq }) }).toString();
    ws = new WebSocket(`${proto}://${location.host}/ws${asks && `?${asks}`}`);

    ws.onopen = () => {
      talkOver(ws);
      retry = 500;
      onStatus?.('online');
    };
    ws.onmessage = (e) => {
      const event = JSON.parse(e.data);
      if (event.type === 'hello') read = event.boot ? { boot: event.boot, seq: event.seq } : null;
      else if (read && event.seq) read.seq = event.seq;
      onEvent(event);
    };
    ws.onclose = () => {
      onStatus?.('offline');
      if (closed) return;
      setTimeout(open, retry);
      retry = Math.min(retry * 2, 8000); // back off, but stay responsive
    };
    ws.onerror = () => ws.close();
  };

  open();
  return () => {
    closed = true;
    ws?.close();
  };
}

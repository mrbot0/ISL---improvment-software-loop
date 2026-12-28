import { accessOf, can, grantRole } from './rbac.js';
import fs from 'node:fs';
import { resolveProjectConfig } from '../config.js';
import { log } from '../logger.js';
import { emit } from '../bus.js';
import { survey } from '../iteration/surveyor.js';
import { buildContext } from '../context/contextManager.js';
import { countActiveSessions, listSessions, listUsers } from './users.js';
import { ollama } from '../config.js';
import { countPractices } from '../bestpractices/bestPracticesDb.js';
import { projectsOverview } from './projectsOverview.js';
import { branchName, listProjects, getProject, createProject, updateProject, archiveProject } from './projects.js';
import { activateProject, findFiles, getActiveProject, whetherItCanOpen } from './activeProject.js';
import { browseFor, mayMakeFolder, mayMoveTo, mayUseFolder, projectFolders, setProjectFolders } from './projectFolders.js';
import { checkedBrief } from './projectBrief.js';
import { KINDS } from './projectQuestions.js';
import { emptyOrNew, firstCommit, historyOf, startFromNothing } from './projectStart.js';
import { listTeams, shownBy, startTeam, stopTeam, teamsWorking } from './teams.js';
import { listAudit, getPlatformSetting, setPlatformSetting, audit } from './platformDb.js';
import { slowRequests } from './slowRequests.js';
import { listDatabases, listTables, readTable, runQuery } from './dbExplorer.js';
import { requireAuth, requireAdmin, requireRight } from './authMiddleware.js';
import { hasRight } from './rights.js';
import { languageWords, listLanguages, removeLanguage, saveLanguage, stopTranslating, translateLanguage } from './languages.js';
import { gone } from './undo.js';
import { listLimit } from './limits.js';
import { mountAuthRoutes } from './routes/authRoutes.js';
import { mountDataRoutes } from './routes/dataRoutes.js';
import { mountDeviceRoutes } from './routes/deviceRoutes.js';
import { mountCompanyRoutes } from './routes/companyRoutes.js';
import { mountCompanyRulesRoutes } from './routes/companyRulesRoutes.js';
import { mountForwardingRoutes } from './routes/forwardingRoutes.js';
import { mountPortfolioRoutes } from './routes/portfolioRoutes.js';
import { mountCampaignRoutes } from './routes/campaignRoutes.js';
import { campaignAtWork } from '../iteration/campaignPart.js';
import { keepTeam } from './campaigns.js';
import { asNobody } from '../core/whoAsks.js';
import { VERSION } from '../core/version.js';
import { mountPeopleRoutes } from './routes/peopleRoutes.js';

/** The version that is running, from the one place that states it. */

const wrap = (fn) => (req, res) => {
  new Promise((resolve) => resolve(fn(req, res))).catch((err) => {
    res.status(err.status ?? 400).json({ error: err.message, ...(err.needsPassword ? { needsPassword: true } : {}) });
  });
};

/**
 * Mount the platform control surface: authentication, the project registry and
 * the admin panel. `ctx` gives the routes the two process singletons they must
 * coordinate with when the active project changes — the control loop (paused
 * before a DB swap) and the managers (re-primed after).
 */
export function mountPlatformRoutes(app, ctx = {}) {
  const { controller, reanalyzeManagers, restart } = ctx;

  mountAuthRoutes(app, { wrap });
  mountPeopleRoutes(app, { wrap });
  mountCompanyRulesRoutes(app, { wrap });
  mountForwardingRoutes(app, { wrap });
  mountPortfolioRoutes(app, { wrap });
  mountCampaignRoutes(app, { wrap });
  mountCompanyRoutes(app, { wrap });
  mountDataRoutes(app, { wrap, controller, restart });
  mountDeviceRoutes(app, { wrap });

  /* ------------------------------ languages ------------------------------ */

  // Reading them needs no account: the page to sign in is written in a language too.
  app.get('/api/languages', wrap((req, res) => res.json({ languages: listLanguages({ detailed: hasRight(req.user, 'platform.settings') }) })));
  app.get('/api/languages/:code', wrap((req, res) => res.json(languageWords(req.params.code))));
  app.put('/api/languages/:code', requireRight('platform.settings'), wrap((req, res) => {
    const saved = saveLanguage(req.params.code, req.body ?? {});
    audit('language.saved', { actor: req.user.email, target: req.params.code, detail: { sentences: saved.language.sentences } });
    res.json(saved);
  }));
  app.post('/api/languages/:code/translate', requireRight('platform.settings'), wrap((req, res) => {
    const started = translateLanguage(req.params.code, req.body ?? {});
    audit('language.translated', { actor: req.user.email, target: req.params.code, detail: started });
    res.json(started);
  }));
  app.post('/api/languages/:code/stop', requireRight('platform.settings'), wrap((req, res) => res.json(stopTranslating(req.params.code))));
  app.delete('/api/languages/:code', requireRight('platform.settings'), wrap((req, res) => {
    audit('language.removed', { actor: req.user.email, target: req.params.code });
    res.json(gone(req, removeLanguage(req.params.code)));
  }));

  /* ------------------------------ projects ------------------------------ */

  app.get(
    '/api/projects',
    requireAuth,
    wrap((req, res) => {
      const active = getProject(shownBy(req)) ?? getActiveProject()?.project ?? null;
      // `active`: the one the page is showing. `open`: the one this server has open, that opening another one replaces.
      // A closed project is not even named to who has no role in it, in any of these.
      const sees = (id) => !!id && can(id, req.user, 'project.read');
      const manages = hasRight(req.user, 'projects.manage');
      const list = listProjects({ includeArchived: true }).filter((p) => sees(p.id)).map((p) => ({ ...p, mayChange: manages && can(p.id, req.user, 'governance.write') }));
      const open = getActiveProject()?.project?.id;
      res.json({ list, active: sees(active?.id) ? active : null, access: active ? accessOf(active.id, req.user) : null, open: sees(open) ? open : null, teams: listTeams().filter((t) => sees(t.id)) });
    }),
  );

  app.get('/api/projects/overview', requireAuth, wrap((req, res) => {
    res.json({ projects: projectsOverview(req.user, { working: [...teamsWorking(), ...(controller?.state?.().running ? [getActiveProject().project.id] : [])] }) });
  }));

  app.get(
    '/api/projects/active',
    requireAuth,
    wrap((_req, res) => res.json(getActiveProject() ?? {})),
  );

  // Switching the active project changes the runtime for everyone (one loop, one
  // DB handle). Refuse mid-iteration; pause the loop, swap, re-prime managers.
  app.post(
    '/api/projects/active',
    requireAuth,
    wrap((req, res) => {
      const { id } = req.body ?? {};
      const project = getProject(id);
      if (!project) return res.status(404).json({ error: `Unknown project: ${id}` });
      if (project.archived) return res.status(409).json({ error: 'This project is archived: bring it back before you open it' });
      if (!can(id, req.user, 'loop.run')) {
        audit('access.denied', { actor: req.user.email, target: `open project ${id}`, detail: { needs: 'loop.run' } });
        return res.status(403).json({ error: 'your role in that project does not allow opening it for the fleet' });
      }
      if (controller?.state?.().running) {
        return res.status(409).json({ error: 'An iteration is running — cancel it before switching projects.' });
      }
      if (campaignAtWork()) return res.status(409).json({ error: 'A campaign is at work in the open project. Try again in a moment.' });
      whetherItCanOpen(project);
      // Switching is an incidental stop (we must swap DB handles), NOT the operator
      // turning the loop off — don't persist it as "off", and re-arm on the new project
      // if it was running, so the loop keeps going.
      const wasRunning = controller?.desiredRunning === true || controller?.state?.().looping;
      controller?.stop?.({ persist: false });
      // What begins now goes on by itself: it is not on the account of whoever opened the project.
      const active = asNobody(() => {
        const opened = activateProject(id);
        controller?.projectChanged?.();
        reanalyzeManagers?.();
        if (wasRunning) controller?.start?.();
        return opened;
      });
      res.json({ active });
    }),
  );

  // A team of its own for one more project, next to the one that is open: see `teams.js`.
  const mayRun = (req) => {
    if (can(req.params.id, req.user, 'loop.run')) return;
    audit('access.denied', { actor: req.user.email, target: `team of ${req.params.id}`, detail: { needs: 'loop.run' } });
    throw Object.assign(new Error('your role in that project does not allow opening it for the fleet'), { status: 403 });
  };
  app.post('/api/projects/:id/team', requireAuth, wrap(async (req, res) => { mayRun(req); if (!teamsWorking().includes(req.params.id)) keepTeam(req.params.id); res.json(await startTeam(req.params.id, req.user.email)); }));
  app.delete('/api/projects/:id/team', requireAuth, wrap(async (req, res) => { mayRun(req); await stopTeam(req.params.id, req.user.email); res.json({ stopped: true }); }));

  /** The list of projects is on pages other people have open too. */
  const changed = (res, project) => { emit('project.changed'); res.json(project); };
  /** The right is to look after projects, not after all of them: changing one is for who sets its rules. */
  const mayChange = (req) => {
    const project = getProject(req.params.id);
    if (!project || !can(project.id, req.user, 'project.read')) throw Object.assign(new Error(`Unknown project: ${req.params.id}`), { status: 404 });
    if (can(project.id, req.user, 'governance.write')) return project;
    audit('access.denied', { actor: req.user.email, target: `change project ${project.id}`, detail: { needs: 'governance.write' } });
    throw Object.assign(new Error('your role in that project does not allow changing it'), { status: 403 });
  };
  app.post(
    '/api/projects',
    requireRight('projects.manage'),
    wrap(async (req, res) => {
      const { name, baseBranch, description, color, kind = null, brief, startGit } = req.body ?? {};
      if (!String(name ?? '').trim()) throw new Error('Project name is required');
      // Everything that can be wrong is found before a folder is made.
      const branch = branchName(baseBranch);
      const said = kind && checkedBrief(kind, brief);
      const fresh = kind === 'new';
      const codePath = fresh ? mayMakeFolder(req.user, req.body?.codePath) : mayUseFolder(req.user, req.body?.codePath);
      let git = null;
      if (fresh) git = await startFromNothing(codePath, { name: String(name), branch, answers: said.answers });
      else if (startGit === true && (await historyOf(codePath)) !== 'ready') git = await firstCommit(codePath, { branch });
      const project = createProject({
        name, codePath, baseBranch: branch || (git && 'main'), color, createdBy: req.user.email, kind, brief: said,
        description: String(description ?? '').trim() || String(said?.answers.what ?? '').split('\n')[0].slice(0, 200),
      });
      if (req.user.role !== 'admin') grantRole(project.id, req.user.id, 'owner', 'system'); // whoever starts it looks after it
      changed(res, { ...project, git });
    }),
  );

  /** What to ask to whoever adds a project, for a new software and for one that exists. */
  app.get('/api/projects/questions', requireRight('projects.manage'), wrap((_req, res) => res.json(KINDS)));

  app.patch(
    '/api/projects/:id',
    requireRight('projects.manage'),
    wrap((req, res) => {
      const project = mayChange(req);
      const { name, baseBranch, description, color, archived, contextReady } = req.body ?? {};
      const codePath = req.body?.codePath && String(req.body.codePath).trim();
      const asked = Object.entries({ name, baseBranch, description, color, archived, contextReady, ...(codePath && codePath !== project.codePath ? { codePath: mayMoveTo(req.user, project.id, codePath) } : {}) });
      changed(res, updateProject(project.id, Object.fromEntries(asked.filter(([, v]) => v !== undefined)), req.user.email));
    }),
  );

  app.post(
    '/api/projects/:id/archive',
    requireRight('projects.manage'),
    wrap((req, res) => changed(res, archiveProject(mayChange(req).id, req.user.email))),
  );

  // Change a project's source folder. This is destructive: the backlog is reset
  // and the project is re-analysed from scratch against the new code. The client
  // confirms and warns before calling. Refused mid-iteration.
  app.post(
    '/api/projects/:id/source',
    requireRight('projects.manage'),
    wrap((req, res) => {
      const { id } = mayChange(req);
      const asked = String(req.body?.codePath || '').trim();
      if (!asked) throw new Error('codePath is required');
      const codePath = mayMoveTo(req.user, id, asked);
      if (!fs.existsSync(codePath) || !fs.statSync(codePath).isDirectory()) throw new Error(`Not a directory: ${codePath}`);

      const isActive = getActiveProject()?.project?.id === id;
      if (isActive && controller?.state?.().running) {
        return res.status(409).json({ error: 'An iteration is running — cancel it before changing the source folder.' });
      }

      updateProject(id, { codePath }, req.user.email);

      if (!isActive) {
        // Inactive project: the reset + fresh analysis happen automatically when
        // it is next activated (the path-change is detected then).
        return res.json({ updated: true, reanalyzing: false, activeReset: false });
      }

      controller?.stop?.({ persist: false }); // heavy re-analysis follows; don't disarm the loop's intent
      const active = activateProject(id); // detects the path change → resets backlog + clears context
      reanalyzeManagers?.();
      // Fresh analysis from scratch, in the background.
      Promise.resolve()
        .then(async () => {
          await survey({}).catch((e) => log.warn('project', `resurvey failed: ${e.message}`));
          await buildContext({ force: true }).catch((e) => log.warn('project', `context rebuild failed: ${e.message}`));
          reanalyzeManagers?.();
        })
        .catch(() => {});
      res.json({ updated: true, reanalyzing: true, activeReset: !!active.sourceChanged });
    }),
  );

  // Choosing that folder without typing it: the folders of this machine, one at a time.
  app.get('/api/projects/browse', requireRight('projects.manage'), wrap(async (req, res) => res.json(await browseFor(req.user, String(req.query.dir ?? '').trim()))));
  // Where who is not an administrator can add one.
  app.get('/api/admin/project-folders', requireAdmin, wrap((_req, res) => res.json({ folders: projectFolders() })));
  app.put('/api/admin/project-folders', requireAdmin, wrap((req, res) => res.json({ folders: setProjectFolders(req.body?.folders, req.user.email) })));

  app.get('/api/files/search', requireAuth, wrap(async (req, res) => res.json(await findFiles(req.query.q, req.query.ref))));

  // Inspect a candidate folder for the create form: does it exist, and what
  // layout does ISL detect there? Lets the admin see what they'll get.
  app.post(
    '/api/projects/validate-path',
    requireRight('projects.manage'),
    wrap(async (req, res) => {
      const typed = String(req.body?.path || '').trim();
      if (!typed) return res.status(400).json({ error: 'path is required' });
      if (req.body?.fresh === true) { emptyOrNew(mayMakeFolder(req.user, typed)); return res.json({ fresh: true }); }
      const p = mayUseFolder(req.user, typed);
      if (!fs.existsSync(p)) return res.json({ exists: false });
      if (!fs.statSync(p).isDirectory()) return res.json({ exists: true, isDirectory: false });
      const r = resolveProjectConfig({ id: 'probe', codePath: p });
      res.json({
        exists: true,
        isDirectory: true,
        productDirs: r.productDirs,
        language: r.repoFacts.language,
        services: r.repoFacts.services,
        baseBranch: r.baseBranch,
        history: await historyOf(p),
      });
    }),
  );

  /* -------------------------------- admin -------------------------------- */

  app.get(
    '/api/admin/audit',
    requireRight('audit.view'),
    wrap((req, res) => res.json(listAudit(listLimit(req.query.limit, 200, 1000)))),
  );

  app.get('/api/admin/sessions', requireRight('audit.view'), wrap((_req, res) => res.json(listSessions())));

  app.get('/api/admin/system', requireRight('audit.view'), wrap((_req, res) => {
    const users = listUsers();
    res.json({
      version: VERSION,
      node: process.version,
      uptimeSec: Math.round(process.uptime()),
      memoryMB: Math.round(process.memoryUsage().rss / 1048576),
      activeSessions: countActiveSessions(),
      users: users.length,
      projects: listProjects({ includeArchived: true }).length,
      bestPractices: countPractices(),
      activeProject: getActiveProject()?.project?.name ?? null,
      ollama: { model: ollama.model, chatModel: ollama.chatModel, host: ollama.host },
    });
  }));

  app.get('/api/admin/slow-requests', requireRight('audit.view'), wrap((_req, res) => res.json(slowRequests())));

  /* --------------------------- database explorer ------------------------- */
  // Read-only inspection of every ISL database. Admin-only, SELECT-only.
  app.get('/api/admin/databases', requireAdmin, wrap((_req, res) => res.json({ databases: listDatabases() })));
  app.get('/api/admin/db/tables', requireAdmin, wrap((req, res) => res.json({ tables: listTables(String(req.query.db || 'platform')) })));
  app.get('/api/admin/db/rows', requireAdmin, wrap((req, res) => {
    res.json(readTable(String(req.query.db || 'platform'), String(req.query.table || ''), { limit: req.query.limit, offset: req.query.offset }));
  }));
  app.post('/api/admin/db/query', requireAdmin, wrap((req, res) => {
    const { db = 'platform', sql = '' } = req.body ?? {};
    audit('db.query', { actor: req.user.email, target: db, detail: String(sql).slice(0, 300) });
    res.json(runQuery(db, sql));
  }));

  /* --------------------------- dashboard control ------------------------- */
  // The admin owns the shape of the dashboard: which menu items everyone sees,
  // their labels, and the default landing view. Stored platform-wide.
  const DASHBOARD_DEFAULTS = { hidden: [], labels: {}, defaultView: 'overview' };
  const readDashCfg = () => ({ ...DASHBOARD_DEFAULTS, ...(getPlatformSetting('dashboard.config', {}) || {}) });
  // Everyone reads it (their nav reflects the admin's choices)…
  app.get('/api/dashboard-config', requireAuth, wrap((_req, res) => res.json(readDashCfg())));
  // …only an admin writes it.
  app.get('/api/admin/dashboard-config', requireRight('platform.settings'), wrap((_req, res) => res.json(readDashCfg())));
  app.put('/api/admin/dashboard-config', requireRight('platform.settings'), wrap((req, res) => {
    const body = req.body ?? {};
    const cfg = {
      hidden: Array.isArray(body.hidden) ? body.hidden.map(String).slice(0, 100) : [],
      labels: body.labels && typeof body.labels === 'object' ? body.labels : {},
      defaultView: typeof body.defaultView === 'string' ? body.defaultView : 'overview',
    };
    setPlatformSetting('dashboard.config', cfg);
    audit('dashboard.config', { actor: req.user.email, detail: `${cfg.hidden.length} hidden, default=${cfg.defaultView}` });
    res.json(cfg);
  }));

  app.get(
    '/api/admin/overview',
    requireRight('any'),
    wrap((_req, res) => {
      const users = listUsers();
      res.json({
        users: {
          total: users.length,
          admins: users.filter((u) => u.role === 'admin').length,
          pending: users.filter((u) => u.status === 'pending').length,
          disabled: users.filter((u) => u.status === 'disabled').length,
        },
        projects: listProjects({ includeArchived: true }).length,
      });
    }),
  );
}

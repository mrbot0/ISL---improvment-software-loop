import { gitBin } from './core/resolveBin.js';
import 'dotenv/config';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CODE_EXTENSIONS, LANGUAGES, codeGlobsUnder, isCodeLanguage, languageOf } from './languages.js';
import { GENERATED_DIRS, isTestPath } from './core/projectRoots.js';
import { openEnvironment } from './core/vault.js';

await openEnvironment(); // what .env says is in the vault: everything below, and every other file, reads the value

const here = path.dirname(fileURLToPath(import.meta.url));

const bool = (v, dflt) => (v === undefined ? dflt : /^(1|true|yes|on)$/i.test(String(v)));
const int = (v, dflt) => (v === undefined || v === '' ? dflt : Number.parseInt(v, 10));

/* ═══════════════════════════════════════════════════════════════════════════
 * ISL — Improvement Software Loop
 *
 * A multi-project evolution of the single-project agent control plane it grew out
 * of. The single biggest architectural change from the original is that NOTHING
 * about the code being improved is a boot-time constant any more. The original
 * detected one repo root, one base branch and one product layout at import and
 * baked them in.
 *
 * Here, every one of those is a property of the *active project* and is resolved
 * on demand. `setActiveProjectConfig(project)` reassigns the exported live
 * bindings below; because ES modules expose live bindings, every consumer that
 * references e.g. REPO_ROOT at call-time follows the active project for free.
 * ═══════════════════════════════════════════════════════════════════════════ */

/* ------------------------- static, project-agnostic ----------------------- */

export const AGENTS_ROOT = path.resolve(here, '..');
/**
 * Whether this is a test. `node --test` says so; a test file started by itself (`node test/x.test.js`) does not, and wrote
 * its rows in the real records. What such a file starts is told with a word of ours.
 */
function isTest() {
  if (process.env.NODE_TEST_CONTEXT || process.env.ISL_TEST_ALONE) return true;
  if (!/\.test\.[cm]?js$/.test(process.argv[1] || '')) return false;
  process.env.ISL_TEST_ALONE = '1';
  return true;
}

/**
 * Where ISL keeps its own state (platform DB, per-project DBs, coverage, PR drafts).
 *
 * `ISL_DATA_DIR` exists so a SECOND instance can run next to the real one — an end-to-end test, a
 * demo, a dry run of an upgrade — without ever opening the operator's databases. Before it, the
 * only data directory was `<repo>/.data`, so "start a throwaway server to check the UI" meant
 * starting it on the live projects, with the loop free to resume on a real repository.
 */
export const DATA_DIR = process.env.ISL_DATA_DIR
  ? path.resolve(process.env.ISL_DATA_DIR)
  : isTest() ? testDataDir() : path.join(AGENTS_ROOT, '.data');

/**
 * A test never opens the operator's databases, whoever starts it and however. Merely importing most
 * modules opens the platform DB, so the suite was writing its audit entries into the real one — and
 * so was the loop, when the project it improves is ISL itself. One folder for each run of a test file: two runs
 * at the same time never meet, and what the earlier ones left behind goes away here.
 */
function testDataDir() {
  const name = path.basename(process.argv[1] || 'test').replace(/[^\w.-]/g, '_');
  const home = path.join(os.tmpdir(), 'isl-test-data', name);
  const running = (pid) => { try { process.kill(pid, 0); return pid !== process.pid; } catch { return false; } };
  let earlier = [];
  try { earlier = fsSync.readdirSync(home); } catch { /* the first run */ }
  for (const run of earlier) if (!running(Number(run))) try { fsSync.rmSync(path.join(home, run), { recursive: true, force: true }); } catch { /* held: next time */ }
  return path.join(home, String(process.pid));
}
/**
 * The project this process works on when it is the team of one project, started by the main server (`platform/teams.js`),
 * and the word only the two of them know. Taken out of the environment: what is started from here is not part of a team.
 */
const taken = (name) => { const v = process.env[name]; delete process.env[name]; return v || null; };
export const TEAM_OF = taken('ISL_TEAM_OF');
export const TEAM_KEY = taken('ISL_TEAM_KEY');

/** Platform DB holds projects, users and sessions — one, shared across projects. */
export const PLATFORM_DB_PATH = path.join(DATA_DIR, 'platform.db');
/** Per-project data directory (its own SQLite DB lives here). */
export const projectDataDir = (projectId) => path.join(DATA_DIR, 'projects', String(projectId));
export const projectDbPath = (projectId) => path.join(projectDataDir(projectId), 'agents.db');

/** The model ISL suggests to who has none. What is used is what is there: see `standInFor`. */
export const SUGGESTED_MODEL = 'qwen3.6:latest';

export const ollama = {
  host: (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, ''),
  /** The model of who has none of their own, and the one of the assistant: the ones that answer now. */
  get model() { return standInFor(writtenModel('default').model); },
  get chatModel() { return standInFor(writtenModel('chat').model); },
  keepAlive: process.env.OLLAMA_KEEP_ALIVE || '30m',
  numCtx: int(process.env.OLLAMA_NUM_CTX, 32768),
  // Embedding model for the knowledge index's vector retrieval. Empty string disables vectors
  // (the index falls back to pure lexical BM25).
  embedModel: process.env.OLLAMA_EMBED_MODEL ?? 'nomic-embed-text',
};

/**
 * PER-ROLE model choice (ISL_IMPROVE §2): a cheap/fast model for triage (catalog, survey,
 * planning) and a stronger one for the work that decides quality (implement, review,
 * security). Configure with env vars ISL_MODEL_IMPLEMENT / _REVIEW / _SECURITY / _PLAN /
 * _RESEARCH; each defaults to OLLAMA_MODEL, so behaviour is unchanged until you set them.
 * This is the seam where a strong cloud/local model plugs into the phases that matter.
 */
const ROLE_MODELS = {
  implement: process.env.ISL_MODEL_IMPLEMENT,
  review: process.env.ISL_MODEL_REVIEW,
  security: process.env.ISL_MODEL_SECURITY,
  plan: process.env.ISL_MODEL_PLAN,
  research: process.env.ISL_MODEL_RESEARCH,
};
export const ROLE_KEYS = Object.keys(ROLE_MODELS);

/**
 * Runtime model overrides chosen by the operator in Settings. These are LIVE BINDINGS filled by
 * `core/models.js` at boot and whenever the choice changes, so a new model takes effect on the next
 * call with no restart. Precedence: operator setting → environment variable → built-in default.
 * (Kept here, rather than importing the DB into config, to avoid a circular import — the same
 * pattern the active-project config uses.)
 */
let _modelOverrides = { default: '', chat: '', embed: '', roles: {} };
export function setModelOverrides(o = {}) {
  _modelOverrides = { default: o.default || '', chat: o.chat || '', embed: o.embed || '', roles: o.roles || {} };
  ollama.embedModel = writtenModel('embed').model;
}

/**
 * The model written for a use (`default`, `chat`, `embed` or one of `ROLE_KEYS`) and who wrote it: `setting`, `env`, or
 * `default` when it is the one everybody has. Written, not there: whether it is installed is another question.
 */
export function writtenModel(use) {
  const first = (...from) => { const [model, who] = from.find(([m]) => m); return { model, from: who }; };
  const { default: base, chat, embed, roles } = _modelOverrides;
  const usual = [[base, 'setting'], [process.env.OLLAMA_MODEL, 'env'], [SUGGESTED_MODEL, 'default']];
  if (use === 'default') return first(...usual);
  if (use === 'embed') return embed ? { model: embed, from: 'setting' } : process.env.OLLAMA_EMBED_MODEL != null ? { model: process.env.OLLAMA_EMBED_MODEL, from: 'env' } : { model: 'nomic-embed-text', from: 'default' };
  const everybodys = usual.map(([m]) => [m, 'default']);
  if (use === 'chat') return first([chat, 'setting'], everybodys[0], [process.env.OLLAMA_CHAT_MODEL, 'env'], ...everybodys.slice(1));
  return first([roles?.[use], 'setting'], [ROLE_MODELS[use], 'env'], ...everybodys);
}

/*
 * A name written here, in the environment or in the Settings says what somebody wanted, not what this computer has.
 * Only the agents that write used to notice: the assistant, the plan, the research and the reviews went on asking for a
 * model that was not there, and failed. Now the name is looked at in one place, on the way out, and what is written
 * stays written: the day that model is installed, it is used. `core/models.js` knows what is there.
 */
const _there = { standIn: (id) => id, look: async () => {}, isForAgents: () => false };
export const knowWhatIsThere = (who) => { Object.assign(_there, who); };
export const standInFor = (id) => _there.standIn(id);
export const lookAgain = () => _there.look();
/** Only a model of the Settings has somebody in its place. One that a person named for an agent says also what must not be used. */
export const mayBeReplaced = (id) => ['default', 'chat', ...ROLE_KEYS].some((use) => writtenModel(use).model === id) && !_there.isForAgents(id);

/** The model named for this role, by the operator or in the environment, or '' when nobody chose one. */
export const chosenModelFor = (role) => _modelOverrides.roles?.[role] || ROLE_MODELS[role] || '';
export const modelFor = (role) => standInFor(writtenModel(role).model);

/**
 * LLM PROVIDER abstraction (ISL_IMPROVE §2). Default is local Ollama. Set
 * ISL_LLM_PROVIDER=openai to route to ANY OpenAI-compatible chat-completions API —
 * OpenAI, Anthropic-compat gateways, OpenRouter, Groq, Together, vLLM, or Ollama's own
 * /v1 endpoint — by giving ISL_LLM_BASE_URL and ISL_LLM_API_KEY. When unset, nothing
 * changes: the local Ollama path is used exactly as before.
 */
export const llm = {
  provider: (process.env.ISL_LLM_PROVIDER || 'ollama').toLowerCase(),
  baseUrl: (process.env.ISL_LLM_BASE_URL || '').replace(/\/$/, ''),
  apiKey: process.env.ISL_LLM_API_KEY || '',
};

export const server = {
  port: int(process.env.PORT, 7878),
  // Empty: every network interface. 127.0.0.1: only this machine can reach ISL.
  host: (process.env.ISL_HOST || '').trim() || undefined,
};

export const authCfg = {
  // The first administrator. No password is set here: at the first start ISL writes an invitation code in its
  // window and in `first-sign-in.txt` next to the databases, and whoever has it chooses the password.
  seedAdminEmail: (process.env.ADMIN_EMAIL || 'admin@example.com').toLowerCase(),
  sessionTtlMs: int(process.env.SESSION_TTL_HOURS, 24 * 7) * 3600_000,
};

export const autonomy = {
  loopIntervalSeconds: int(process.env.LOOP_INTERVAL_SECONDS, 900),
  autostartLoop: bool(process.env.AUTOSTART_LOOP, false),
  applyMode: process.env.APPLY_MODE === 'direct' ? 'direct' : 'branch',
  maxPendingProposals: int(process.env.MAX_PENDING_PROPOSALS, 20),
};

/**
 * Default code folder for the very first project seeded on a fresh install.
 * ISL improves OTHER codebases, so it cannot assume which one: unless
 * DEFAULT_PROJECT_PATH names a folder, the seeded project points at the
 * directory ISL was started from, and the operator repoints it from the
 * dashboard. A hardcoded path here seeded a project that does not exist on any
 * machine but the one it was written on.
 */
const defaultProjectPath = path.resolve(process.env.DEFAULT_PROJECT_PATH || process.cwd());
export const DEFAULT_PROJECT = {
  name: process.env.DEFAULT_PROJECT_NAME || path.basename(defaultProjectPath) || 'Default project',
  codePath: defaultProjectPath,
};

/**
 * Git identity ISL commits with INSIDE the project it improves. It must not name
 * the product ISL was first built against: those commits land in someone else's
 * history. Overridable so an operator can attribute them however they wish.
 */
export const AGENT_IDENTITY = {
  name: process.env.ISL_GIT_AUTHOR_NAME || 'ISL Agents',
  email: process.env.ISL_GIT_AUTHOR_EMAIL || 'agents@isl.local',
};

/* -------------------------- resolution primitives ------------------------- */

const exists = (root, rel) => {
  try {
    return fsSync.existsSync(path.join(root, rel));
  } catch {
    return false;
  }
};

/** The two sides of the best known layout, with the folders each one is known to keep its code in. */
const SIDES = {
  backend: ['backend/server', 'backend/src', 'backend/tests'],
  frontend: ['frontend/app', 'frontend/src'],
};
/** What each side was always read for, also before a file of it exists. */
const SIDE_EXTENSIONS = { backend: ['.js'], frontend: ['.jsx', '.js'] };

/** Folders that help to build, show or document a product. They hold code and are not the product. */
const HELPERS = /^(_.*|scripts?|tools?|docs?|examples?|samples?|demos?|bench(marks?)?|e2e|cypress|playwright|fixtures?|mocks?|public|static|assets|migrations?)$/i;
/** Languages of tooling and of the database: they never make a folder a product folder, or a project "a shell project". */
const isTooling = (key) => LANGUAGES[key].family === 'ops' || ['sql', 'plsql', 'tsql', 'prisma'].includes(key);

const subfolders = (root, rel) => {
  try {
    return fsSync.readdirSync(path.join(root, rel), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !GENERATED_DIRS.has(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
};

/**
 * The code files under a folder, nearest first, tests left out. It gives up after `maxDirs` folders: it
 * runs at every start, and the repository may be of any size.
 */
function* codeUnder(root, rel, maxDirs) {
  const queue = [rel === '.' ? '' : `${rel}/`];
  for (let i = 0; i < queue.length && i < maxDirs; i++) {
    let entries;
    try { entries = fsSync.readdirSync(path.join(root, queue[i]), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const file = queue[i] + e.name;
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && !GENERATED_DIRS.has(e.name)) queue.push(`${file}/`);
      } else if (e.isFile()) {
        const key = languageOf(e.name);
        if (key && isCodeLanguage(key) && !isTestPath(file)) yield { key, ext: path.extname(e.name).toLowerCase() };
      }
    }
  }
}
const holdsProduct = (root, rel) => codeUnder(root, rel, 1000).some((f) => !isTooling(f.key));

/** The folders git is told to ignore: reports, exports, a local copy of something. */
function ignoredByGit(root, dirs) {
  if (!dirs.length) return new Set();
  try {
    const out = execFileSync(gitBin(), ['check-ignore', ...dirs.map((d) => `${d}/`)], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return new Set(out.split('\n').map((l) => l.trim().replace(/\/$/, '')).filter(Boolean));
  } catch {
    return new Set(); // none is ignored, or this is not a git repository
  }
}

/**
 * The folders the product is in. `['.']` unless the repository has the backend/frontend layout: there the
 * known folders come first, in the order they always had, then whatever else holds product code. Naming
 * only the known ones left a Python `backend/app` or a `mobile/` beside them out of every agent's sight.
 */
function detectProductDirs(root) {
  const known = Object.values(SIDES).flat().filter((d) => exists(root, d));
  if (!known.length) return ['.'];

  const beside = (dirs) => dirs.filter((d) => !HELPERS.test(path.posix.basename(d)) && holdsProduct(root, d));
  const sides = Object.entries(SIDES).map(([side, names]) => {
    const here = names.filter((d) => known.includes(d));
    // Only tests in the usual places, or nothing at all: the whole side is one project.
    if (!here.some((d) => d !== 'backend/tests')) return holdsProduct(root, side) ? [side] : here;
    return [...here, ...beside(subfolders(root, side).map((n) => `${side}/${n}`).filter((d) => !names.includes(d)))];
  });
  const others = beside(subfolders(root, '.').filter((d) => !SIDES[d] && d !== 'services' && d !== 'docs'));
  const found = [...sides.flat(), ...['services', 'docs'].filter((d) => exists(root, d)), ...others];
  const ignored = ignoredByGit(root, found.filter((d) => !known.includes(d) && d !== 'services' && d !== 'docs'));
  return found.filter((d) => !ignored.has(d));
}

function detectBaseBranch(root, override) {
  if (override) return override;
  try {
    const branch = execFileSync(gitBin(), ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return branch && branch !== 'HEAD' ? branch : 'main';
  } catch {
    return 'main';
  }
}

const inSide = (side) => (d) => d === side || d.startsWith(`${side}/`);
const isTestDir = (d) => d.includes('tests');

function detectRepoFacts(root, productDirs, samples) {
  const count = new Map();
  for (const f of samples) count.set(f.key, (count.get(f.key) || 0) + 1);
  const byUse = [...count.keys()].sort((a, b) => isTooling(a) - isTooling(b) || count.get(b) - count.get(a));
  const language = byUse[0] ?? null;
  return {
    language,
    extensions: language ? LANGUAGES[language].exts : [],
    services: subfolders(root, 'services'),
    prismaSchema: ['backend/prisma_new/schema.prisma', 'backend/prisma/schema.prisma', 'prisma/schema.prisma'].find((r) => exists(root, r)) || null,
    frontendDir: productDirs.find(inSide('frontend')) || null,
    backendDirs: productDirs.filter((d) => inSide('backend')(d) && !isTestDir(d)),
    productDirs,
  };
}

/**
 * Resolve the full project-specific config for a code folder. Pure — takes a
 * root and an optional base-branch override, returns everything the runtime
 * needs. `setActiveProjectConfig` applies the result to the live bindings.
 */
export function resolveProjectConfig({ id = 'default', codePath, baseBranch: baseBranchOverride } = {}) {
  const root = path.resolve(codePath || DEFAULT_PROJECT.codePath);
  const productDirs = detectProductDirs(root);
  // Any other layout (a Python service, a Go monolith, a single package): the WHOLE repository is the
  // product surface.
  const wholeRepo = productDirs[0] === '.';
  const codeDirs = productDirs.filter((d) => d !== 'docs' && !isTestDir(d));
  const samples = new Map(codeDirs.map((d) => [d, [...codeUnder(root, d, 300)]]));

  // Every code file, in every known language, under the product surface — the
  // scope that makes an agent language-agnostic.
  const allCodeGlobs = wholeRepo
    ? CODE_EXTENSIONS.map((e) => `**/*${e}`)
    : productDirs.flatMap((d) => codeGlobsUnder(d));

  // The usual extensions of a side, then the ones its files really have.
  const globsOf = (dirs, usual) => dirs.flatMap((d) => {
    const found = (samples.get(d) || []).filter((f) => !isTooling(f.key)).map((f) => f.ext);
    return [...new Set([...usual, ...found])].map((e) => `${d}/**/*${e}`);
  });
  const backendDirs = codeDirs.filter(inSide('backend'));
  const servicesDirs = !wholeRepo && exists(root, 'services') ? ['services'] : [];
  const surface = {
    backend: globsOf(backendDirs, SIDE_EXTENSIONS.backend),
    frontend: globsOf(codeDirs.filter(inSide('frontend')), SIDE_EXTENSIONS.frontend),
    services: globsOf(servicesDirs, ['.js']),
    // Empty in a repository that is one product: a test goes where that project keeps its tests.
    tests: [
      ...productDirs.filter(isTestDir).map((d) => `${d}/**`),
      ...backendDirs.flatMap((d) => (d === 'backend' ? ['__tests__', 'tests', 'test', 'spec'] : ['__tests__']).map((t) => `${d}/**/${t}/**`)),
      ...servicesDirs.map((d) => `${d}/**/__tests__/**`),
    ],
    all: allCodeGlobs, // all code files, all languages
  };

  return {
    id,
    repoRoot: root,
    baseBranch: detectBaseBranch(root, baseBranchOverride),
    workBranch: process.env.WORK_BRANCH || 'agents/auto-improve',
    productDirs,
    codeDirs,
    productWriteGlobs: wholeRepo ? ['**'] : productDirs.map((d) => `${d}/**`),
    surfaceGlobs: surface,
    repoFacts: detectRepoFacts(root, productDirs, [...samples.values()].flat()),
    worktreeDir: path.join(os.tmpdir(), 'isl-agent-worktrees', String(id)),
  };
}

/* --------------------- live, active-project bindings ---------------------- */
// Reassigned by setActiveProjectConfig(). Consumers reference these at call
// time and therefore always see the active project's values (ES live bindings).

export let ACTIVE_PROJECT_ID = null;
export let REPO_ROOT = DEFAULT_PROJECT.codePath;
export let BASE_BRANCH = 'main';
export let WORK_BRANCH = process.env.WORK_BRANCH || 'agents/auto-improve';
export let PRODUCT_DIRS = [];
export let CODE_DIRS = [];
export let PRODUCT_WRITE_GLOBS = [];
export let SURFACE_GLOBS = { backend: [], frontend: [], services: [], tests: [], all: [] };
export let REPO_FACTS = {
  language: null,
  extensions: [],
  services: [],
  prismaSchema: null,
  frontendDir: null,
  backendDirs: [],
  productDirs: [],
};
export let WORKTREE_DIR = path.join(os.tmpdir(), 'isl-agent-worktrees', 'default');

/** Apply a resolved project config to the live bindings. */
export function setActiveProjectConfig(resolved) {
  ACTIVE_PROJECT_ID = resolved.id;
  REPO_ROOT = resolved.repoRoot;
  BASE_BRANCH = resolved.baseBranch;
  WORK_BRANCH = resolved.workBranch;
  PRODUCT_DIRS = resolved.productDirs;
  CODE_DIRS = resolved.codeDirs;
  PRODUCT_WRITE_GLOBS = resolved.productWriteGlobs;
  SURFACE_GLOBS = resolved.surfaceGlobs;
  REPO_FACTS = resolved.repoFacts;
  WORKTREE_DIR = resolved.worktreeDir;
  DENY_GLOBS = denyGlobs();
  return resolved;
}

/**
 * The autonomous iteration engine's runtime knobs. `baseBranch` / `workBranch`
 * are getters so they track the active project after a switch.
 */
export const iteration = {
  get baseBranch() {
    return BASE_BRANCH;
  },
  get workBranch() {
    return WORK_BRANCH;
  },
  intervalSeconds: int(process.env.ITERATION_INTERVAL_SECONDS, 120),
  autostart: bool(process.env.ITERATION_AUTOSTART, false),
  // Effectively unlimited by default — the loop is meant to run continuously. The cap
  // exists only as an opt-in throttle (set MAX_ITERATIONS_PER_DAY) and, when reached,
  // the loop skips cleanly rather than erroring or pausing.
  maxPerDay: int(process.env.MAX_ITERATIONS_PER_DAY, 100000),
  // Watchdog: abort an iteration that runs longer than this, so a hung LLM call
  // can never freeze the loop (it would sit "running" forever and never tick again).
  maxMinutes: int(process.env.ITERATION_MAX_MINUTES, 30),
};

/* ------------------------------- guardrails ------------------------------- */

/** What no agent may read or write, in any project: dependencies, output, binaries, ISL's own data. */
const ALWAYS_DENIED = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/build/**',
  '**/coverage/**',
  '**/.data/**',
  '**/.claude/**',
  '**/*.log',
  '**/*.bundle',
  '**/uploads/**',
  '**/package-lock.json',
  '**/*.png',
  '**/*.jpg',
  '**/*.jpeg',
  '**/*.gif',
  '**/*.pdf',
  '**/*.pptx',
  '**/*.ico',
  '**/*.woff*',
];

/** The list for the active project. ISL can improve itself, and its databases may be anywhere in its folder. */
function denyGlobs() {
  const data = path.relative(REPO_ROOT, DATA_DIR).split(path.sep).join('/');
  return data && !data.startsWith('..') && !path.isAbsolute(data) ? [...ALWAYS_DENIED, `${data}/**`] : ALWAYS_DENIED;
}
export let DENY_GLOBS = denyGlobs();

export const SECRET_GLOBS = ['**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/id_rsa*'];

export const MAX_READ_BYTES = 16_000;
export const TOOL_HISTORY_BUDGET = 48_000;
export const MAX_AGENT_STEPS = 24;
// 14 was too tight: a task that reads a couple of files, writes, and runs tests can
// legitimately need ~10 steps, and a model that re-reads before committing exhausted
// the budget and finished with nothing. 20 gives the margin without letting a truly
// stuck task run forever (the iteration watchdog still bounds total wall time).
export const IMPLEMENTER_MAX_STEPS = int(process.env.IMPLEMENTER_MAX_STEPS, 20);

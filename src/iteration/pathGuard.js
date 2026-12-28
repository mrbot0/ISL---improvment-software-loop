import fs from 'node:fs';
import path from 'node:path';
import { isSchema, notForThisAgent } from '../agents/specialists.js';
import { PRODUCT_DIRS, REPO_FACTS, REPO_ROOT } from '../config.js';
import { offLimits } from '../core/offLimits.js';
import { describeShape, isTestPath, repoShape } from '../core/projectRoots.js';
import { LANGUAGES, isCodeLanguage, languageOf } from '../languages.js';

/**
 * Path reality check.
 *
 * The planner, left to its own training prior, plans against an architecture that isn't here: a
 * TypeScript file in a JavaScript project, a `backend/` in a Python library, a `services/inventory`
 * nobody wrote. Every one of those tasks reaches an implementer that reads the named file, finds
 * nothing, and gives up — a failure with no useful explanation.
 *
 * This module does two things before a task ever runs:
 *   1. REPAIR the paths it can (wrong root, wrong extension) into the real ones.
 *   2. JUDGE what's left — does the file exist? is its directory even real? — so a
 *      task that is doomed can be reported with a concrete reason instead of a shrug.
 *
 * What is real is read from the active project at call time, never assumed.
 */

const exists = (rel) => {
  try {
    return fs.existsSync(path.join(REPO_ROOT, rel));
  } catch {
    return false;
  }
};
const shape = () => repoShape(REPO_ROOT);
/** A software nobody has written yet: there is no layout to respect, the first files make it. */
const nothingYet = () => !shape().languages.some((l) => !TOOLING.has(LANGUAGES[l.key].family));

/** Folders models imagine for one common layout, each valid only if the project has the real one. */
function rootRemap() {
  const ui = REPO_FACTS.frontendDir;
  const schema = REPO_FACTS.prismaSchema;
  return [
    ui && !exists('frontend/src') && [/^frontend\/src\//, `${ui}/`],
    ui && !exists('src') && [/^src\/(?=hooks|components|pages|store|lib|app)/, `${ui}/`],
    schema && [/^(?:backend\/)?prisma\//, `${path.posix.dirname(schema)}/`],
  ].filter(Boolean);
}

/** Extensions that are the same module written another way: the usual slip between JavaScript and TypeScript. */
const TWINS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts'];
const withTwins = (p) => {
  const ext = path.posix.extname(p);
  return TWINS.includes(ext) ? [p, ...TWINS.filter((e) => e !== ext).map((e) => p.slice(0, -ext.length) + e)] : [p];
};

/** Whether the folder a path names could hold it: it is there, or it is one new folder inside a real one. */
const placed = (p) => {
  const parent = path.posix.dirname(p);
  const above = path.posix.dirname(parent);
  return exists(parent) || (above !== '.' && exists(above));
};

/** Folder names that say nothing: the only ones that may be dropped when looking for the real path. */
const HOLLOW = /^(backend|frontend|server|client|src|source|lib|app|apps|web|www|api|ui|packages|modules|project|code)$/;

/**
 * The one real place a path with an imagined root can mean, or null.
 * An existing file is recognised by its folder and name; a new one only when the whole path is the
 * end of a real folder. Two candidates are no answer: a guess would edit somebody else's file. Nor is
 * a path whose own name was dropped: `services/refunds/src/server.js` is not the server of `pay`.
 */
function relocate(p) {
  const { files } = shape();
  const parts = p.split('/');
  for (let i = 0; i < parts.length - 1 && (i === 0 || HOLLOW.test(parts[i - 1])); i++) {
    for (const tail of withTwins(parts.slice(i).join('/'))) {
      const hits = files.filter((f) => f === tail || f.endsWith(`/${tail}`));
      if (hits.length) return hits.length === 1 ? hits[0] : null;
    }
  }
  const parent = path.posix.dirname(p);
  const dirs = new Set(files.map((f) => path.posix.dirname(f)).filter((d) => d.endsWith(`/${parent}`)));
  return dirs.size === 1 ? `${[...dirs][0]}/${path.posix.basename(p)}` : null;
}

/** Normalise a single declared path: fix separators, remap roots, fix extension. */
export function repairPath(raw) {
  let p = String(raw).replace(/\\/g, '/').replace(/^\.?\//, '').trim();
  const notes = [];
  if (!p || exists(p)) return { path: p, notes };
  const move = (to, why) => {
    notes.push(`${why}${p} → ${to}`);
    p = to;
  };

  const remap = rootRemap().find(([re]) => re.test(p));
  if (remap) move(p.replace(remap[0], remap[1]), 'remapped ');
  else if (!placed(p)) {
    const real = relocate(p);
    if (real) move(real, 'remapped ');
  }

  if (!exists(p)) {
    const twin = withTwins(p).find(exists);
    const has = (key) => shape().languages.some((l) => l.key === key);
    if (twin) move(twin, 'the file has another extension — ');
    else if (/\.tsx?$/.test(p) && has('javascript') && !has('typescript')) {
      move(p.replace(/\.tsx$/, '.jsx').replace(/\.ts$/, '.js'), 'this is a JavaScript project — ');
    }
  }
  return { path: p, notes };
}

/** First folders a project may gain without anyone having guessed wrong about its structure. */
const CONVENTIONAL_DIR = /^(docs?|examples?|scripts|bench(marks)?|e2e|cmd|\.github)\//;
/** Languages of tooling: a first SQL file or shell script says nothing about the stack. */
const TOOLING = new Set(['ops', 'data']);

/**
 * Why a new file is in a language this project does not use, or null. Judged by family, because a
 * family is written together: a C header among C++ files, a first Kotlin class in a Java project.
 */
function foreignLanguage(p) {
  const key = languageOf(path.posix.basename(p));
  if (!key || !isCodeLanguage(key) || key === 'graphql') return null;
  const { files, languages } = shape();
  const { name, family } = LANGUAGES[key];
  const own = languages.filter((l) => !TOOLING.has(LANGUAGES[l.key].family));
  if (TOOLING.has(family) || !own.length || own.some((l) => LANGUAGES[l.key].family === family)) return null;
  if (family === 'web' && files.some((f) => /\.html?$/.test(f))) return null; // pages may gain a script
  return `would be ${name}, which this project does not use — it is written in ${own.slice(0, 4).map((l) => l.name).join(', ')}`;
}

/**
 * Judge a repaired path against the real tree.
 * @returns {{path, ok, reason?, isNew?}}
 */
function judge(p, { kind, agent }) {
  // The database schema is a real file, and one agent may change it: with a new migration, never by editing one that
  // exists. Say so precisely rather than pretending the path is unreal.
  const isThere = exists(p);
  const refused = notForThisAgent(agent, p, { isNew: !isThere });
  if (refused) return { path: p, ok: false, reason: refused };
  if (offLimits(REPO_ROOT, p)) {
    return { path: p, ok: false, reason: 'is on the list of paths no agent may touch (dependencies, generated output, secrets)' };
  }

  // A services/<name>/… path that names a service which doesn't exist.
  const [top, svc, ...rest] = p.split('/');
  if (!isThere && top === 'services' && rest.length && REPO_FACTS.services.length && !REPO_FACTS.services.includes(svc)) {
    return {
      path: p,
      ok: false,
      reason: `names a service "${svc}" that does not exist — the real services are: ${REPO_FACTS.services.join(', ')}`,
    };
  }

  // Not under any real product root at all. `.` is the whole repository.
  const underRealRoot = PRODUCT_DIRS.some((r) => r === '.' || p === r || p.startsWith(`${r}/`)) || p.startsWith('docker') || /\.ya?ml$/.test(p);
  if (!underRealRoot) {
    return {
      path: p,
      ok: false,
      reason: `is not under any real source directory (${PRODUCT_DIRS.join(', ')})`,
    };
  }

  if (isThere) return { path: p, ok: true, isNew: false };

  // Doesn't exist. For an improvement task that's fatal (you can't refactor a file
  // that isn't there). For a feature it may be a legitimately new file — but only if
  // its parent directory is real.
  if (kind === 'improvement' && !(agent === 'database' && isSchema(p))) {
    return { path: p, ok: false, reason: `target file does not exist (cannot improve what isn't there)` };
  }
  const foreign = foreignLanguage(p);
  if (foreign) return { path: p, ok: false, reason: foreign };

  const parent = path.posix.dirname(p);
  if (exists(parent)) return { path: p, ok: true, isNew: true };
  if (nothingYet()) return { path: p, ok: true, isNew: true, newDir: parent };
  /*
   * A new file may create ONE new directory, provided its grandparent is real.
   *
   * Requiring the parent to already exist refused the most ordinary thing in a codebase: adding a
   * `__tests__/` next to the module it tests, or a `lib/` for a new one. Every such directory had to
   * be created by someone, once.
   *
   * One level, not two: `server/src/routes/orders.js` where the project has `server/routes/` is not a
   * new directory, it is a wrong guess about the project's shape, and it stays refused. So does a new
   * folder at the top of the repository, unless it is one any project may add.
   */
  const above = path.posix.dirname(parent);
  if (above === '.' ? CONVENTIONAL_DIR.test(p) || isTestPath(p) : exists(above)) {
    return { path: p, ok: true, isNew: true, newDir: parent };
  }
  if (above === '.') {
    const real = shape().folders.map((f) => `${f.dir}/`).join(', ');
    return { path: p, ok: false, reason: `there is no "${parent}/" at the top of this repository — ${real ? `its folders are ${real}` : 'its code is at the root'}` };
  }
  return { path: p, ok: false, reason: `new file's directory "${parent}" does not exist, and neither does its parent "${above}" — check the real layout before inventing a path` };
}

/**
 * Repair + judge every file a task declares.
 *
 * @returns {{ files, newFiles, existingFiles, problems, viable, reason }}
 *   `viable` is false when the task cannot be done as planned; `reason` says why in
 *   plain language, ready to store on the task and show in the UI.
 */
export function vetTaskPaths(task) {
  const raw = Array.isArray(task.files) ? task.files : [];
  if (!raw.length) {
    return { files: [], newFiles: [], existingFiles: [], problems: [], viable: true, reason: null };
  }

  const files = [];
  const problems = [];
  const newFiles = [];
  const existingFiles = [];

  for (const r of raw) {
    const { path: repaired, notes } = repairPath(r);
    const verdict = judge(repaired, { kind: task.kind, agent: task.agent });
    files.push(verdict.path);
    if (!verdict.ok) {
      problems.push(`${r} — ${verdict.reason}`);
    } else {
      if (verdict.isNew) newFiles.push(verdict.path);
      else existingFiles.push(verdict.path);
      if (notes.length) problems.push(`${r} — ${notes.join('; ')} (repaired, ok)`);
    }
  }

  // A task is viable if at least one declared file is real or a plausible new file.
  const usable = newFiles.length + existingFiles.length;
  const viable = usable > 0;

  const hard = problems.filter((p) => !p.includes('(repaired, ok)'));
  const reason = viable
    ? null
    : hard.length
      ? `The planner targeted files that don't fit this repository: ${hard.join(' · ')}.`
      : 'No usable target file.';

  return {
    files: [...new Set([...existingFiles, ...newFiles])],
    newFiles,
    existingFiles,
    problems,
    viable,
    reason,
  };
}

/** What is inside each of these folders, so that a prompt names folders that exist. */
const contents = (dirs) => dirs
  .map((d) => {
    const inside = [...new Set(shape().files.filter((f) => f.startsWith(`${d}/`)).map((f) => f.slice(d.length + 1).split('/')).filter((s) => s.length > 1).map((s) => s[0]))];
    return `${d}${inside.length ? ` (${inside.slice(0, 10).map((s) => `${s}/`).join(', ')})` : ''}`;
  })
  .join(', ');

/** A compact repo-facts brief for the planner prompt. */
export function repoFactsBrief() {
  const f = REPO_FACTS;
  const s = shape();
  const has = (key) => s.languages.some((l) => l.key === key);
  const absent = has('javascript') && !has('typescript') ? 'TypeScript (.ts/.tsx)' : has('typescript') && !has('javascript') ? 'plain JavaScript (.js/.jsx)' : null;
  const exts = [...new Set(s.files.filter((p) => isCodeLanguage(languageOf(p))).map((p) => path.posix.extname(p)))].filter(Boolean).slice(0, 12);
  const schemas = s.files.filter((p) => p.endsWith('.prisma'));
  return [
    `REPOSITORY FACTS (this is the ground truth — do NOT plan against anything else):`,
    describeShape(s),
    exts.length ? `- Source files end in ${exts.join(' / ')}.${absent ? ` There are NO ${absent} files — never name one.` : ''}` : '',
    f.backendDirs.length ? `- Backend lives in: ${contents(f.backendDirs)}.` : '',
    f.frontendDir ? `- Frontend lives in: ${contents([f.frontendDir])}.${exists('frontend/src') ? '' : ' There is no "frontend/src".'}` : '',
    f.services.length ? `- Services, under services/<name>/: ${f.services.join(', ')}. There are no others; do not invent one.` : '',
    schemas.length ? `- Prisma schema: ${schemas.slice(0, 6).join(', ')}, and nowhere else.` : '',
    PRODUCT_DIRS.includes('.') ? '' : `- Changes are accepted only under: ${PRODUCT_DIRS.join(', ')}.`,
    nothingYet()
      ? 'NOTHING IS WRITTEN YET. You decide the layout: name every file to create, in the one language and structure that fits what the operator asked for, the usual ones for it. The tasks of this run build on each other: declare what comes before what.'
      : `Every file you name in a task MUST use these real paths. A task that targets a path that doesn't exist is a wasted iteration.`,
  ]
    .filter(Boolean)
    .join('\n');
}

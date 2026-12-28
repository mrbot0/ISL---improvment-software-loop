import { gitBin, isPlaceholder, resolveBin } from '../core/resolveBin.js';
import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { projectRoots } from '../core/projectRoots.js';
import { projectEnv } from '../core/projectEnv.js';
import { signHead } from './signHead.js';
import { AGENT_IDENTITY, BASE_BRANCH, PRODUCT_DIRS, REPO_ROOT, WORKTREE_DIR } from '../config.js';

export function git(args, cwd = REPO_ROOT) {
  return once([cwd, ...args], () => execFileSync(gitBin(), args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim());
}

/**
 * The same without stopping the server while git works. For what can take seconds on a big project: a checkout, the
 * state of the tree, a search. The output is as git wrote it; a failure carries git's exit code in `status`.
 */
export const gitAsync = (args, cwd = REPO_ROOT) => new Promise((resolve, reject) => {
  execFile(gitBin(), args, { cwd, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
    if (!err) return resolve(stdout);
    if (typeof err.code === 'number') err.status = err.code;
    return reject(Object.assign(err, { stdout, stderr }));
  });
});

const madeFrom = new Map(); // checkout → the repository it belongs to

/** Checkouts are made and removed one at a time: they share the list git keeps of them. */
let checkouts = Promise.resolve();
const inTurn = (job) => {
  const mine = checkouts.then(job);
  checkouts = mine.catch(() => {});
  return mine;
};

/*
 * Starting git takes about a tenth of a second on Windows, and the whole server waits for it. The state of a
 * release asked it the same few things over and over: more than thirty starts, four seconds in which no page
 * answered. Everything a view asks is asked in one go, so nothing can change between two equal questions.
 */
let answers = null;
function once(question, ask) {
  if (!answers) return ask();
  const key = question.join('\0');
  if (!answers.has(key)) {
    try { answers.set(key, { value: ask() }); } catch (error) { answers.set(key, { error }); }
  }
  const known = answers.get(key);
  if (known.error) throw known.error;
  return known.value;
}

/** Works out a view asking git each thing once. Only for what reads: after a write, git has to be asked again. */
export function askingGitOnce(view) {
  if (answers) return view();
  answers = new Map();
  try { return view(); } finally { answers = null; }
}

export const headCommit = () => {
  try {
    return git(['rev-parse', 'HEAD']);
  } catch {
    return '';
  }
};

/** The same for who only shows it: asked to git every few seconds at most, because each question stops everything else. */
let shown = { root: null, at: 0, sha: '' };
export function headToShow() {
  if (shown.root !== REPO_ROOT || Date.now() - shown.at > 3000) shown = { root: REPO_ROOT, at: Date.now(), sha: headCommit() };
  return shown.sha;
}

export const currentBranch = () => {
  try {
    return git(['rev-parse', '--abbrev-ref', 'HEAD']);
  } catch {
    return '';
  }
};

/**
 * Are there uncommitted changes? Only TRACKED files count — and that restriction is
 * not just semantic, it is a performance necessity. Plain `git status --porcelain`
 * walks the entire working tree, which here includes every `node_modules` in the
 * repo and its microservices (tens of thousands of files). On the hot `/api/state`
 * path that single command was costing the better part of a second per request.
 * `--untracked-files=no` skips all of that.
 */
export const isDirty = () => {
  try {
    return git(['status', '--porcelain', '--untracked-files=no']).length > 0;
  } catch {
    return false;
  }
};

/** Branch, commit and "are there changes" of a checkout, for the pages that ask for them all the time. */
export async function repoState(root = REPO_ROOT) {
  const ask = (...args) => gitAsync(args, root).then((out) => out.trim(), () => '');
  const [branch, head, changes] = await Promise.all([ask('rev-parse', '--abbrev-ref', 'HEAD'), ask('rev-parse', 'HEAD'), ask('status', '--porcelain', '--untracked-files=no')]);
  return { branch, head: head.slice(0, 8), dirty: changes.length > 0 };
}

/**
 * node_modules are not tracked by git, so a fresh worktree cannot run the test
 * suite. Link them from the main checkout instead of reinstalling (~1s vs ~60s).
 * Windows junctions work without elevation; everything else gets a symlink.
 */
function linkNodeModules(worktreePath, root) {
  for (const project of projectRoots(root)) {
    const src = path.join(root, project, 'node_modules');
    const dst = path.join(worktreePath, project, 'node_modules');
    if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
    // A project that exists only in the checkout, not in this commit, gets no folder of its own here.
    if (!fs.existsSync(path.dirname(dst))) continue;
    try {
      fs.symlinkSync(src, dst, process.platform === 'win32' ? 'junction' : 'dir');
    } catch (err) {
      throw new Error(`Could not link ${project}/node_modules into the sandbox: ${err.message}`);
    }
  }
}

/**
 * Remove the links, by looking for them in the worktree itself. They point at the operator's real
 * dependencies, and `git worktree remove` walks into them: one that is missed is a node_modules deleted
 * from the project. A list of names, or the active project's folders, can be out of date; this cannot.
 */
async function unlinkNodeModules(dir, depth = 0) {
  let entries;
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if ((await fs.promises.lstat(p)).isSymbolicLink()) {
      if (e.name === 'node_modules') await fs.promises.unlink(p);
    } else if (e.isDirectory() && e.name !== 'node_modules' && e.name !== '.git' && depth < 6) {
      await unlinkNodeModules(p, depth + 1);
    }
  }
}

/**
 * Create a detached worktree at `commit`, apply `files`, and return its path.
 * The caller must always `await removeWorktree()` in a finally block.
 *
 * @param {Array<{path:string,newContent:string}>} files
 * @returns {Promise<string>}
 */
export async function createSandbox(files, commit = 'HEAD') {
  if (String(commit).startsWith('-')) throw new Error(`"${commit}" is not a commit`); // git would read an option
  fs.mkdirSync(WORKTREE_DIR, { recursive: true });
  const dir = path.join(WORKTREE_DIR, `wt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const root = REPO_ROOT; // while it waits for its turn, another project may be opened
  madeFrom.set(dir, root);

  await inTurn(() => gitAsync(['worktree', 'add', '--detach', '--quiet', dir, commit], root));
  try {
    linkNodeModules(dir, root);
    for (const f of files) {
      const target = path.join(dir, f.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, f.newContent, 'utf8');
    }
  } catch (err) {
    await removeWorktree(dir);
    throw err;
  }
  return dir;
}

export async function removeWorktree(dir) {
  const root = madeFrom.get(dir) ?? REPO_ROOT;
  madeFrom.delete(dir);
  // If a link cannot be removed the folder stays: a leftover worktree costs disk, the other mistake
  // costs somebody their dependencies.
  try { await unlinkNodeModules(dir); } catch { return; }
  await inTurn(async () => {
    try {
      await gitAsync(['worktree', 'remove', '--force', dir], root);
    } catch {
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
        await gitAsync(['worktree', 'prune'], root);
      } catch {
        /* best effort — a stale worktree is not worth crashing the server over */
      }
    }
  });
}

/* ---------------------- iteration engine git helpers ---------------------- */

export const revParse = (ref) => {
  try {
    return git(['rev-parse', ref]);
  } catch {
    return '';
  }
};

export const branchExists = (branch) => !!revParse(`refs/heads/${branch}`);

/**
 * Ensure the work branch exists and is cut from the CURRENT baseline.
 *
 * The base used to be hard-coded to `main`. That silently pointed the whole fleet at
 * a stale lane: if the branch you actually ship from isn't called `main`, every
 * iteration was built on code you'd long since moved past. So the base is now
 * `BASE_BRANCH` — the branch you have checked out.
 *
 * We also refuse to keep a work branch that no longer descends from that baseline.
 * A work branch cut from an obsolete base can never fast-forward into the real one,
 * so its commits could never be promoted — it would accumulate work forever and land
 * none of it. Better to notice, say so, and re-cut it.
 *
 * The branch is never checked out in the main repo — iterations advance it by
 * committing in a detached worktree and force-moving the ref, so your working tree
 * is never disturbed.
 */
export function ensureWorkBranch(branch, baseBranch = BASE_BRANCH) {
  const base = revParse(baseBranch) || headCommit();

  if (!branchExists(branch)) {
    git(['branch', branch, base]);
    return base;
  }

  // Does the existing work branch still descend from the baseline?
  try {
    git(['merge-base', '--is-ancestor', base, branch]);
    return revParse(branch); // yes — carry on, its commits can still be promoted
  } catch {
    // No. It was cut from a different (usually stale) base. Its commits cannot
    // fast-forward into the baseline, so keeping it would be a slow-motion data loss:
    // work would pile up on a branch that can never land. Park it under a dated name
    // — nothing is deleted — and re-cut the work branch from the real baseline.
    // It can happen twice in a day: the second one must not take the place of the first.
    const name = `${branch}-orphaned-${new Date().toISOString().slice(0, 10)}`;
    let parked = name;
    for (let n = 2; branchExists(parked); n++) parked = `${name}-${n}`;
    git(['branch', parked, branch]);
    git(['branch', '-f', branch, base]);
    return base;
  }
}

/**
 * Point a branch ref at a commit. Safe because the branch is not checked out here. `from` is the commit the new one
 * was built on: if the branch has moved since, moving it again would silently throw away what somebody else landed.
 */
export function moveBranch(branch, sha, from) {
  const tip = revParse(`refs/heads/${branch}`);
  if (tip !== from) throw new Error(`${branch} moved while this was being made (it was at ${String(from).slice(0, 8)}, it is at ${tip.slice(0, 8) || 'nothing'}), so the change does not apply as it was checked`);
  git(['branch', '-f', branch, sha]);
}

/**
 * Stage the product files an implementer is allowed to touch, and return the
 * resulting diff + line stats. Nothing is committed yet — this feeds the graders.
 */
export async function stageProductAndDiff(dir) {
  // The product dirs this branch actually has (detected at boot), filtered again
  // against the sandbox — a missing pathspec aborts `git add` outright.
  const specs = PRODUCT_DIRS.filter((p) => fs.existsSync(path.join(dir, p)));
  // The dependency links are not part of anybody's change. A `node_modules/` line in .gitignore matches
  // folders only, and a link is not one.
  await gitAsync(['add', '-A', '--', ...specs, ':(exclude,glob)**/node_modules', ':(exclude,glob)**/node_modules/**'], dir);
  // Not through `git()`. It trims, and a patch that ends with an empty line of context does not apply once
  // it has lost it; it stops at 1 MB, and a big change died there. `-z` gives the names as they are: an
  // accented one came back quoted, and every check that looked for that file did not find it.
  // Whoever uses git here may have other prefixes, colours or tools for it: every check reads this text, so it is always the same.
  // A file that changed place is shown whole where it is now: what was allowed among the tests may not be in the product.
  const read = (...args) => gitAsync(['-c', 'core.quotePath=off', 'diff', '--cached', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', ...args], dir);
  const [diff, names, sizes] = await Promise.all([read('--no-renames'), read('--no-renames', '--name-only', '-z'), read('-M', '--numstat')]);
  const files = names.split('\0').filter(Boolean);
  // How big the change is: there, a file that only changed place counts for nothing.
  const sum = (at) => sizes.split('\n').reduce((n, l) => n + (Number(l.split('\t')[at]) || 0), 0);
  return { diff, files, additions: sum(0), deletions: sum(1) };
}

/**
 * What `git status` says, as `{ code, path }`.
 *
 * Six places used to parse the text themselves, and five of them got the first file wrong. `git()`
 * trims its output, and the line of a modified file STARTS with a space (` M src/a.js`): with that space
 * gone, cutting the three-character prefix also cut the first letter of the name. The file `rc/a.js`
 * does not exist, so it was skipped: a parallel task lost one of its files when the wave was merged,
 * coverage and repair ignored one local change, and a promotion did not see one conflict.
 *
 * `-z` also gives the names as they are, with no quoting for spaces or accents.
 */
const statusArgs = (untracked) => ['status', '--porcelain', '-z', '--no-renames', `--untracked-files=${untracked ? 'all' : 'no'}`];
const entriesOf = (out) => out.split('\0').filter(Boolean).map((e) => ({ code: e.slice(0, 2), path: e.slice(3) }));

export function statusEntries({ cwd = REPO_ROOT, untracked = false } = {}) {
  const args = statusArgs(untracked);
  const out = once([cwd, ...args], () => execFileSync(gitBin(), args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }));
  return entriesOf(out);
}

/**
 * Every file a worktree has modified relative to its checkout, added or not.
 * This is how a parallel wave knows what to carry between sandboxes.
 */
export const changedFiles = async (dir) =>
  entriesOf(await gitAsync(statusArgs(true), dir)).map((e) => e.path).filter((p) => !/(^|\/)node_modules(\/|$)/.test(p));

/**
 * Mirror the checkout's uncommitted changes into a sandbox.
 *
 * The sandbox is created at a commit, which is reproducible but not what the operator is looking at.
 * Untracked files stay out: finding them means walking every node_modules in the repository.
 */
export async function overlayWorkingTree(sandbox) {
  let entries;
  try { entries = entriesOf(await gitAsync(statusArgs(false))); } catch { return { dirty: false, applied: 0 }; }
  const applied = copyFiles(REPO_ROOT, sandbox, entries.map((e) => e.path)).length;
  return { dirty: applied > 0, applied };
}

/**
 * Copy a set of files from one worktree into another, creating directories as
 * needed. Used to seed a task sandbox with the work of previous waves, and to
 * fold a finished task's edits back into the accumulator.
 */
export function copyFiles(fromDir, toDir, files) {
  const copied = [];
  for (const rel of files) {
    const src = path.join(fromDir, rel);
    const dst = path.join(toDir, rel);
    try {
      if (!fs.existsSync(src)) {
        // The task deleted it — mirror that.
        if (fs.existsSync(dst)) {
          fs.rmSync(dst, { force: true });
          copied.push(rel);
        }
        continue;
      }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      copied.push(rel);
    } catch {
      /* a file we cannot carry across is reported by the diff, not by throwing here */
    }
  }
  return copied;
}

/**
 * Replay a unified diff into a worktree. This is what makes a failed iteration
 * restartable: the edits it had produced are re-applied to a fresh sandbox so the
 * run resumes from the work already done rather than from nothing.
 *
 * `--3way` lets a patch still land when the base has drifted slightly underneath it.
 */
export function applyDiff(dir, diff) {
  if (!diff?.trim()) return { applied: false, reason: 'empty diff' };
  const patch = path.join(dir, '.agent-restart.patch');
  fs.writeFileSync(patch, diff.endsWith('\n') ? diff : `${diff}\n`, 'utf8');
  try {
    git(['apply', '--3way', '--whitespace=nowarn', patch], dir);
    return { applied: true };
  } catch (err) {
    // Fall back to a tolerant apply — better a partial replay than none. The first try may have left files
    // with conflict marks in them, so it starts again from the commit. `--reject` fails when a piece did not
    // fit, which is the very case it is here for: what counts is whether something did.
    const reason = err.message.split('\n')[0];
    try {
      git(['reset', '--hard', '--quiet', 'HEAD'], dir);
      try { git(['apply', '--reject', '--whitespace=nowarn', patch], dir); } catch { /* some pieces did not fit */ }
      const changes = statusEntries({ cwd: dir, untracked: true }).filter((e) => e.path !== path.basename(patch));
      const leftovers = changes.filter((e) => e.code === '??' && e.path.endsWith('.rej'));
      for (const e of leftovers) fs.rmSync(path.join(dir, e.path), { force: true });
      return changes.some((e) => !leftovers.includes(e) && !/(^|\/)node_modules(\/|$)/.test(e.path)) ? { applied: true, partial: true } : { applied: false, reason };
    } catch {
      return { applied: false, reason };
    }
  } finally {
    fs.rmSync(patch, { force: true });
  }
}

/** Commit the already-staged changes in a worktree. Returns the new SHA. */
export async function commitStaged(dir, message) {
  await gitAsync(['-c', `user.name=${AGENT_IDENTITY.name}`, '-c', `user.email=${AGENT_IDENTITY.email}`, 'commit', '--quiet', '-m', message], dir);
  signHead(dir);
  return git(['rev-parse', 'HEAD'], dir);
}

const HEAD_CHARS = 4_000;
const TAIL_CHARS = 20_000;

/**
 * Run a command, capture combined output, never throw on non-zero exit.
 *
 * Deliberately no `shell: true` — on Windows that concatenates argv into a cmd.exe
 * string (DEP0190) and makes quoting a correctness problem. Callers invoke tool
 * entrypoints through `process.execPath` instead of the .cmd shims.
 */
export function run(command, args, { cwd, timeoutMs = 300_000 } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    // `spawnError` is the ONLY way to say "the program never ran". Callers skip a check on that and on
    // nothing else: words in the output can be printed by the very code being checked.
    const notStarted = (why) => resolve({ exitCode: -1, spawnError: true, output: why, ms: Date.now() - started });
    const bin = resolveBin(command, { scripts: true });
    if (!bin || isPlaceholder(bin)) return notStarted(`${command} is not installed on this machine`);
    let child;
    try {
      const env = projectEnv({ FORCE_COLOR: '0' });
      if (/\.(cmd|bat)$/i.test(bin)) {
        // Windows runs these only through cmd.exe (gradlew.bat, mvnw.cmd, npm.cmd). Its quoting is not
        // argv's, so anything beyond a plain flag or path is refused rather than guessed at.
        const plain = args.map(String);
        if (plain.some((x) => !/^[\w@+:.,/\\=-]+$/.test(x))) return notStarted(`unsafe argument for ${path.basename(bin)}`);
        child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${bin}" ${plain.join(' ')}"`], { cwd, env, windowsVerbatimArguments: true });
      } else {
        child = spawn(bin, args, { cwd, env });
      }
    } catch (err) {
      return notStarted(err.message);
    }

    let head = '';
    let tail = '';
    let trimmed = false;
    const cap = (buf) => {
      let text = buf.toString();
      const room = HEAD_CHARS - head.length;
      if (room > 0) { head += text.slice(0, room); text = text.slice(room); }
      tail += text;
      if (tail.length > TAIL_CHARS) { tail = tail.slice(-TAIL_CHARS); trimmed = true; }
    };
    // Without colours: ISL reads this, and `\x1b[1mSyntaxError` is not a word. FORCE_COLOR=0 is not enough, Python takes it for a yes.
    const captured = () => stripVTControlCharacters(head + (trimmed ? '\n[… output trimmed …]\n' : '') + tail);
    child.stdout.on('data', cap);
    child.stderr.on('data', cap);

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      tail += `\n[killed after ${timeoutMs}ms]`;
    }, timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      // 'error' also fires when a running process could not be killed: only one without a pid never ran.
      resolve({ exitCode: -1, ...(child.pid ? {} : { spawnError: true }), output: `${captured()}\n${err.message}`, ms: Date.now() - started });
    });
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode: exitCode ?? -1, output: captured().trim(), ms: Date.now() - started });
    });
  });
}

import { execFileSync } from 'node:child_process';
import { isUtf8 } from 'node:buffer';
import { REPO_ROOT, iteration as cfg } from '../config.js';
import { gitBin } from '../core/resolveBin.js';
import { git, revParse, branchExists } from '../sandbox/worktree.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';
import { backlogClaims, notify } from '../db_iteration.js';

/**
 * PARK THE WORK BRANCH AND START AGAIN — without deleting anything.
 *
 * A work branch accumulates commits that will never land: ones whose content already reached the
 * base by another route, ones that conflict, ones a gate refused. Measured on a real branch: **49
 * commits "ahead" with six files of actual difference** — 32 already applied, 17 stuck. The page
 * says there are 49 things to promote, none of them promote, and the operator reasonably concludes
 * the tool is broken.
 *
 * The obvious fix is "delete the broken commits", and it is the wrong one. **102 iteration records
 * and 58 deployment rows reference those SHAs**: dropping them orphans the link between a commit and
 * the run that produced it, its scores, and the gates it passed — exactly the provenance that makes
 * any of this auditable.
 *
 * So the branch is *parked*, not pruned. Its tip is kept under a dated name, the work branch is
 * re-cut from the base, and every SHA remains reachable. This is the same decision `ensureWorkBranch`
 * already makes when it finds a branch cut from a stale base; this just makes it reachable for the
 * case where the branch is fine but its contents have been superseded.
 */

const lg = log.for('park');
const base = () => cfg.baseBranch;

/** What git prints, byte for byte. `git()` trims it and stops at 1 MB, and a patch survives neither. */
const raw = (args) => execFileSync(gitBin(), args, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 512 * 1024 * 1024 });
// The `--` says that what comes before are branches: a project can have a folder called like one of them.
const names = (args) => raw(['diff', '--name-only', '-z', '--no-renames', ...args, '--']).toString('utf8').split('\0').filter(Boolean);

/**
 * The files a branch changed since it left the base (`changed`) and, of those, the ones the base has not
 * got (`files`).
 *
 * Neither comparison is enough alone. `base...branch` starts from where they parted, so it still lists
 * what has arrived by another road: 92 files, on a real branch, where 6 were missing. `base branch`
 * compares the two ends, so it also lists what the BASE changed since — and a patch made from it undoes
 * that newer work. Renames are off: a renamed file is two paths, and a list with one of them loses half.
 */
function addedBy(branch) {
  let changed;
  try {
    changed = names([`${base()}...${branch}`]);
  } catch (err) {
    throw /no merge base/i.test(String(err.stderr)) ? new Error(`${branch} and ${base()} have no commit in common`) : err;
  }
  const different = new Set(names([base(), branch]));
  return { changed, files: changed.filter((f) => different.has(f)) };
}

/** What a branch did that has not reached the base yet. */
export function unlandedWork(branch = null) {
  const b = base();
  // Defaults to the work branch, but any parked branch can be asked the same question — and after a
  // re-cut that is the ONLY place the unlanded work still exists, so a recovery that could not
  // target one would be unable to recover the thing it was built for.
  const w = branch || cfg.workBranch;
  if (!branchExists(w)) return { ok: false, reason: `no such branch (${w})` };
  try {
    const { files } = addedBy(w);
    const ahead = git(['log', '--oneline', `${b}..${w}`]).split('\n').filter(Boolean).length;
    return {
      ok: true,
      baseBranch: b,
      workBranch: w,
      ahead,
      files,
      stat: files.length ? `${files.length} file(s) changed` : '',
      identical: files.length === 0,
      // The gap between these two numbers IS the confusion this exists to resolve.
      summary: files.length === 0
        ? `${ahead} commit(s) ahead by identity, but everything they did is already on ${b} — none of it is unlanded work`
        : `${ahead} commit(s) ahead by identity; ${files.length} file(s) carry work that is not on ${b} yet`,
    };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/** The settings of whoever uses git here (colours, prefixes, external tools) must not reach the patch. */
const PATCH = ['diff', '--binary', '--no-renames', '--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/', '-U3'];

/** One patch for these files, asked in groups: Windows allows about 32,000 characters in a command. */
function patchOf(range, files, whole) {
  if (whole) return raw([...PATCH, range, '--']);
  const groups = [[]];
  let size = 0;
  for (const f of files) {
    if (size + f.length > 20_000) { groups.push([]); size = 0; }
    groups.at(-1).push(`:(top,literal)${f}`);
    size += f.length + 20;
  }
  return Buffer.concat(groups.map((g) => raw([...PATCH, range, '--', ...g])));
}

/**
 * The patch for whatever has not landed, so it can be salvaged before the branch is parked. It holds what
 * the branch added since it left the base, so applying it does not undo what the base did meanwhile.
 *
 * A patch that cannot be given whole is not a patch: then `truncated` is true, `reason` says why, `diff`
 * is only a beginning to read, and `command` writes all of it to a file.
 */
export function recoveryDiff({ branch = null, maxBytes = 400_000 } = {}) {
  const from = branch || cfg.workBranch;
  const state = unlandedWork(from);
  if (!state.ok) return state;
  if (state.identical) return { ok: true, empty: true, branch: from, diff: '', files: [], summary: `nothing unlanded on ${from} — no patch to recover` };
  try {
    const { changed, files } = addedBy(from);
    const range = `${base()}...${from}`;
    const patch = patchOf(range, files, changed.length === files.length);
    const kb = Math.max(1, Math.round(patch.length / 1024));
    const why = patch.length > maxBytes ? 'size' : !isUtf8(patch) ? 'encoding' : null;
    return {
      ok: true,
      branch: from,
      files,
      bytes: patch.length,
      truncated: !!why,
      why,
      reason: why === 'size' ? `the patch is ${kb} KB: too long to give whole here, and a cut one cannot be applied`
        : why === 'encoding' ? 'some of these files are not written in UTF-8, and their text would be damaged here' : null,
      command: `git diff --binary --output=recovery.patch "${range}"`,
      diff: patch.length > maxBytes ? patch.subarray(0, patch.lastIndexOf(10, maxBytes - 1) + 1).toString('utf8') : patch.toString('utf8'),
      summary: `${files.length} file(s), ${kb} KB from ${from} — ${why ? 'not whole: use the command to write it to a file' : 'apply with: git apply --3way <this patch>'}`,
    };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/** Keeps a commit under a dated name. The same day it can happen twice, and the second must not take the place of the first. */
export function setAside(branch, sha) {
  const name = `isl-parked/${branch.replace(/[^\w.-]+/g, '-')}-${new Date().toISOString().slice(0, 10)}`;
  let parked = name;
  for (let n = 2; branchExists(parked); n++) parked = `${name}-${n}`;
  git(['branch', parked, sha]);
  return parked;
}

/**
 * Move the work branch aside and re-cut it from the base.
 *
 * @param {object}  opts
 * @param {boolean} opts.force  park even when unlanded work would be left behind on the parked
 *   branch. Off by default: parking a branch that still carries the only copy of six files' worth
 *   of change is not "cleaning up", it is hiding work where nobody will look for it.
 */
export function parkAndRecut({ force = false, dryRun = false } = {}) {
  // A run commits on this branch when it ends: moved away under it, the commit would land on nothing.
  if (backlogClaims().running) return { ok: false, busy: true, error: 'a run is in progress and works on this branch — wait for it to end, or stop it, then try again' };

  const state = unlandedWork();
  if (!state.ok) return { ok: false, error: state.reason };

  /*
   * A real preview, because "call it and see what it says" is not one.
   *
   * Written after doing exactly that: calling this to find out what it *would* do, and parking a
   * branch. It was harmless only because that branch happened to be empty. An operation that
   * rewrites a ref needs a way to be asked without being performed.
   */
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      wouldPark: cfg.workBranch,
      commits: state.ahead,
      unlanded: state.identical ? [] : state.files,
      blocked: !state.identical && !force,
      summary: state.ahead === 0
        ? `${cfg.workBranch} already starts from ${base()} — parking it would achieve nothing`
        : `would park ${state.ahead} commit(s) and re-cut ${cfg.workBranch} from ${base()}`
          + (state.identical ? '' : `; ${state.files.length} unlanded file(s) would remain only on the parked branch`),
    };
  }

  // Parking a branch that is already at the base creates a ref pointing at nothing new — noise that
  // looks like an archive and holds no archive.
  if (state.ahead === 0 && !force) {
    return { ok: false, noop: true, error: `${cfg.workBranch} already starts from ${base()} — there is nothing to park` };
  }

  if (!state.identical && !force) {
    return {
      ok: false,
      needsForce: true,
      unlanded: state.files,
      error: `${state.files.length} file(s) have not landed — they would stay only on the parked branch. `
        + 'Take the recovery patch first, or park anyway if you mean to abandon them.',
    };
  }

  const w = cfg.workBranch;
  const from = revParse(w);
  const to = revParse(base());
  if (!from) return { ok: false, error: `${w} does not exist` };

  let parked;
  try {
    parked = setAside(w, from);
  } catch (err) {
    return { ok: false, error: `could not park the branch (${err.message}) — nothing was changed` };
  }

  try {
    git(['branch', '-f', w, to]);
  } catch (err) {
    // The parked ref is left in place: it is now the only name pointing at the old tip.
    return { ok: false, error: `parked as ${parked} but could not re-cut ${w} (${err.message})`, parked };
  }

  lg.info(`parked ${w} (${from.slice(0, 8)}) as ${parked} and re-cut it from ${base()} (${to.slice(0, 8)})`);
  emit('deploy.parked', { branch: w, parked, from: from.slice(0, 8), to: to.slice(0, 8), ahead: state.ahead });
  notify({
    kind: 'promotion',
    severity: 'info',
    title: `Work branch re-cut from ${base()}`,
    body: `${state.ahead} superseded commit(s) parked on ${parked} — nothing was deleted, every commit is still reachable from there.`,
  });

  return {
    ok: true,
    parked,
    from: from.slice(0, 8),
    to: to.slice(0, 8),
    parkedCommits: state.ahead,
    unlanded: state.identical ? [] : state.files,
    summary: `${state.ahead} commit(s) parked on ${parked}; ${w} now starts from ${base()} at ${to.slice(0, 8)}`,
  };
}

/**
 * Parked branches, newest first — so nothing is quietly forgotten.
 *
 * BOTH naming schemes. `ensureWorkBranch` has parked branches as `<name>-orphaned-<date>` since long
 * before this module existed, and it is the one that fires automatically — on this repo it is what
 * actually holds the operator's 49 archived commits. Listing only `isl-parked/` would have shown an
 * empty archive while the real one sat next to it, which is the worst possible answer: it reads as
 * "your work is gone".
 */
export function listParked() {
  const out = [];
  /*
   * Every local ref, filtered here rather than by a glob.
   *
   * `refs/heads/*-orphaned-*` looks right and matches nothing: git's ref patterns do not let `*`
   * cross a `/`, so the branch that actually held the archived work —
   * `agents/auto-improve-orphaned-2026-08-07` — was invisible. An archive listing that reports
   * "empty" while the archive sits next to it is the worst possible answer, because it reads as
   * "your work is gone".
   */
  const PARKED = /(^isl-parked\/)|(-orphaned-\d{4}-\d{2}-\d{2})/;
  let lines = [];
  try {
    lines = git(['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)\x1f%(committerdate:iso8601)\x1f%(objectname:short)', 'refs/heads/'])
      .split('\n').filter(Boolean);
  } catch { return []; }

  {
    for (const line of lines) {
      const [name, date, sha] = line.split('\x1f');
      if (!name || !PARKED.test(name)) continue;
      let ahead = 0;
      let files = 0;
      try { ahead = git(['log', '--oneline', `${base()}..${name}`]).split('\n').filter(Boolean).length; } catch { /* unreadable */ }
      // How much of it is genuinely unlanded, not just carrying a different SHA. A parked branch
      // with 49 commits and zero file differences holds nothing worth recovering.
      try { files = addedBy(name).files.length; } catch { /* unreadable */ }
      out.push({ branch: name, parkedAt: date, sha, ahead, unlandedFiles: files, auto: !name.startsWith('isl-parked/') });
    }
  }
  return out.sort((a, b) => String(b.parkedAt).localeCompare(String(a.parkedAt)));
}

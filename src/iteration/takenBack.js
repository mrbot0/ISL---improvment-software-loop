import { readDiff, unshown } from '../core/readDiff.js';
import { db } from '../db.js';
import { git, gitAsync } from '../sandbox/worktree.js';

/**
 * WHAT WAS TAKEN BACK, AND WHAT WOULD COME BACK.
 *
 * A change somebody rejected stops holding a release when another commit undoes it, and a release is not undone when that
 * would put a rejected change out again. Which commit undoes which is written in messages, by git, by the page of a
 * service, or by hand. A message is what somebody wrote and no proof, so where it matters the lines are looked at too.
 */
const plain = (title) => title.replace(/\s*\(#\d+\)$/, '').trim();

/**
 * What a commit says it undoes. `shas` as they are written, often short; `titles` where a service wrote only those.
 * `vague`: it undoes something, and does not say what.
 */
export function saysItUndoes(message) {
  const text = String(message);
  const lines = text.split('\n').map((l) => l.replace(/^[\s>*-]+/, '').trim()); // whoever joined the commits may have quoted or listed them
  const shas = [...text.matchAll(/\breverts? commits?\b([^\n]*)/gi)].flatMap((m) => m[1].match(/\b[0-9a-f]{7,40}\b/gi) ?? []).map((s) => s.toLowerCase());
  const titles = lines.flatMap((l, i) => {
    const m = /^revert\b[:\s]*"(.+)"\s*(?:\(#\d+\))?$/i.exec(l) ?? (i ? null : /^revert\b(?:\([^)]*\))?!?:?\s+(.+)$/i.exec(l));
    return m ? [plain(m[1])] : [];
  });
  return { shas, titles, vague: !shas.length && !titles.length && lines.some((l) => /^reverts?\s+\S*[#!]\d+/i.test(l)) };
}

/** Whether one of these commits undoes something that is not among them. Anything unclear counts. @param {{sha:string, message:string}[]} commits */
export function undoesOthers(commits) {
  const titles = new Set(commits.map((c) => plain(c.message.split('\n')[0])));
  return commits.some((c) => {
    const says = saysItUndoes(c.message);
    return says.vague || says.titles.some((t) => !titles.has(t)) || says.shas.some((s) => !commits.some((o) => o.sha.startsWith(s)));
  });
}

/**
 * The commits of a stretch of history that another one in it undoes, the newest first: one that undoes an undoing
 * brings it back. When it is not clear what one of them undoes, none counts as undone.
 */
export function undoneAmong(commits) {
  const gone = new Set();
  for (const c of commits) {
    if (gone.has(c.sha)) continue;
    const { shas, titles, vague } = saysItUndoes(c.message);
    if (vague) return new Set();
    for (const s of shas) {
      const meant = commits.filter((o) => o.sha.startsWith(s));
      if (meant.length > 1) return new Set();
      if (meant.length) gone.add(meant[0].sha); // otherwise it is about something older than this stretch
    }
    if (shas.length) continue;
    for (const t of titles) {
      const meant = commits.filter((o) => o !== c && plain(o.message.split('\n')[0]) === t);
      if (meant.length !== 1) return new Set();
      gone.add(meant[0].sha);
    }
  }
  return gone;
}

/* ------------------------------ the lines themselves ----------------------------- */

const patch = (...what) => ['-c', 'core.quotePath=false', ...what.slice(0, 1), '-U0', '--no-renames', '--no-ext-diff', '--summary', ...what.slice(1)];
const worth = (l) => l.length > 5 && /\w/.test(l); // a bracket is in every file
const texts = (lines) => new Set(lines.map((l) => l.text.trim()).filter(worth));

/** file → what a change does to it: the lines it puts in and takes out, and the permissions it gives. */
function doneIn(diff) {
  const files = new Map();
  const of = (f) => files.get(f) ?? files.set(f, { in: new Set(), out: new Set(), mode: null }).get(f);
  for (const f of unshown(diff)) of(f);
  for (const [, mode, f] of diff.matchAll(/^ ?(?:mode change (\d+ => \d+)|(?:create|delete) mode \d+) (.+)$/gm)) of(f).mode = mode ?? null;
  for (const f of readDiff(diff)) if (f.path) Object.assign(of(f.path), { in: texts(f.added), out: texts(f.removed) });
  return files;
}
const shares = (a, b) => [...a].some((l) => b.has(l));
const dark = (x) => !x.in.size && !x.out.size; // a picture, or lines too short to tell: nothing to compare, so it may be the same
/** Whether `all` does, in the same file, something that `one` does: a check that was taken away counts like a line that was added. */
const does = (all, one) => [...one].some(([file, mine]) => {
  const theirs = all.get(file);
  return !!theirs && (dark(mine) || dark(theirs) || (mine.mode && mine.mode === theirs.mode) || shares(mine.in, theirs.in) || shares(mine.out, theirs.out));
});

/** Whether something this commit did is still done between `base` and `target`: then it is not undone, whatever is written. */
export function stillIn(sha, target, base) {
  try {
    return does(doneIn(git([...patch('diff', base, target), '--'])), doneIn(git([...patch('show', '--format=', sha), '--'])));
  } catch { return true; } // not knowing is not a yes
}

const AT_ONCE = 100;
/** The title of a rejected change that would be out again if the main branch went back from `to` to `from`, or null. */
export async function rejectedComesBack({ from, to, except = [] }) {
  const rejected = db.prepare("SELECT commit_sha AS sha, title FROM review_queue WHERE status = 'rejected' AND commit_sha IS NOT NULL ORDER BY id DESC").all().filter((r) => /^[0-9a-f]{40}$/.test(r.sha) && !except.includes(r.sha));
  if (!rejected.length) return null;
  const again = doneIn(await gitAsync([...patch('diff', to, from), '--']));
  const only = again.size < 100 ? [...again.keys()] : []; // a command can be only so long
  for (let i = 0; again.size && i < rejected.length; i += AT_ONCE) {
    const some = rejected.slice(i, i + AT_ONCE);
    const shown = await gitAsync([...patch('log', '--no-walk=unsorted', '--ignore-missing', '-p', '--format=%x1e%H', ...some.map((r) => r.sha)), '--', ...only]);
    const back = shown.split('\x1e').slice(1).find((one) => does(again, doneIn(one)));
    if (back) return some.find((r) => back.startsWith(r.sha))?.title || back.slice(0, 8);
  }
  return null;
}

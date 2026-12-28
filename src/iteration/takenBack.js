import { readDiff } from '../core/readDiff.js';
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

const SHOW = ['-c', 'core.quotePath=false'];
const worth = (text) => text.length > 5 && /\w/.test(text); // a bracket is in every file
/** file → the lines a change puts in it */
const linesIn = (diff) => new Map(readDiff(diff).filter((f) => f.path && f.added.length).map((f) => [f.path, new Set(f.added.map((l) => l.text.trim()).filter(worth))]));

/** Whether a line this commit added is in `target` and was not in `base`: then it is not undone, whatever is written. */
export function stillIn(sha, target, base) {
  try {
    const now = linesIn(git([...SHOW, 'diff', '-U0', '--no-renames', '--no-ext-diff', base, target, '--']));
    return [...linesIn(git([...SHOW, 'show', '-U0', '--no-renames', '--no-ext-diff', '--format=', sha, '--']))].some(([file, lines]) => [...lines].some((l) => now.get(file)?.has(l)));
  } catch { return true; } // not knowing is not a yes
}

/** The title of a rejected change that would be out again if the main branch went back from `to` to `from`, or null. */
export async function rejectedComesBack({ from, to, except = [] }) {
  const rejected = db.prepare("SELECT commit_sha AS sha, title FROM review_queue WHERE status = 'rejected' AND commit_sha IS NOT NULL ORDER BY id DESC LIMIT 200").all().filter((r) => /^[0-9a-f]{40}$/.test(r.sha) && !except.includes(r.sha));
  if (!rejected.length) return null;
  const again = linesIn(await gitAsync([...SHOW, 'diff', '-U0', '--no-renames', '--no-ext-diff', to, from, '--']));
  if (!again.size) return null;
  const shown = await gitAsync([...SHOW, 'log', '--no-walk=unsorted', '--ignore-missing', '-p', '-U0', '--no-renames', '--no-ext-diff', '--format=%x1e%H', ...rejected.map((r) => r.sha), '--', ...again.keys()]);
  for (const one of shown.split('\x1e').slice(1)) {
    if ([...linesIn(one)].some(([file, lines]) => [...lines].some((l) => again.get(file).has(l)))) return rejected.find((r) => one.startsWith(r.sha))?.title || one.slice(0, 8);
  }
  return null;
}

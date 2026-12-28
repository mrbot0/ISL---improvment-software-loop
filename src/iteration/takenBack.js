import { readDiff } from '../core/readDiff.js';
import { db } from '../db.js';
import { git, gitAsync } from '../sandbox/worktree.js';

/**
 * WHAT WAS TAKEN BACK, AND WHAT WOULD COME BACK.
 *
 * A change somebody rejected stops holding a release when another commit takes it away, and a release is not undone when
 * that would put a rejected change out again. A message can say anything, and lines that look alike prove nothing: so what
 * counts here is what git holds, and whatever is not certain counts against the release.
 */
const PLAIN = ['--no-renames', '--no-ext-diff', '--diff-merges=first-parent'];
const same = (a, b) => a.length === b.length && a.every((l, i) => l === b[i]);

/**
 * file → its permissions and its content before and after, and the lines that changed. What git says of the files comes
 * first, and only a line feed ends a line there: whatever a file holds cannot pass for it.
 */
function readChange(text) {
  const files = new Map();
  const at = text.indexOf('\ndiff --git ');
  for (const line of (at < 0 ? text : text.slice(0, at)).split('\n')) {
    const m = /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) [A-Z]\t([^]+)$/.exec(line);
    if (m) files.set(m[5], { was: m[1], is: m[2], from: m[3], to: m[4], added: [], removed: [] });
  }
  for (const f of at < 0 ? [] : readDiff(text.slice(at + 1))) if (files.has(f.path)) Object.assign(files.get(f.path), { added: f.added.map((l) => l.text), removed: f.removed.map((l) => l.text) });
  return files;
}

/** Whether `one` does to every file of `other` the same thing, or with `backwards` the exact contrary. */
function repeats(one, other, backwards = false) {
  return [...other].every(([file, o]) => {
    const c = one.get(file);
    if (!c) return false;
    const b = backwards ? { was: c.is, is: c.was, from: c.to, to: c.from, added: c.removed, removed: c.added } : c;
    if (b.was !== o.was || b.is !== o.is) return false;
    if (b.from === o.from && b.to === o.to) return true;
    if (o.from === o.to) return b.from === b.to; // only the permissions
    return o.added.length + o.removed.length > 0 && same(b.added, o.added) && same(b.removed, o.removed); // the same lines, in a file that changed elsewhere meanwhile
  });
}

/**
 * Whether what this commit did was taken away before `target`: a later commit has to be its exact contrary, and none after
 * that may do it again. One that does something like it is a change of its own, and is judged as such.
 */
export function isUndone(sha, target) {
  try {
    const files = git(['diff-tree', '-r', '--no-commit-id', '--name-only', '-z', '--no-renames', '--root', sha]).split('\0').filter(Boolean);
    if (!files.length) return false;
    const said = git(['-c', 'core.quotePath=false', 'log', '--reverse', '--topo-order', '--raw', '--no-abbrev', '-p', '-U0', ...PLAIN, '--format=%x1e%H', `${sha}^..${target}`, '--', ...files]);
    const later = `\n${said}`.split('\n\x1e').slice(1).map((t) => ({ sha: t.slice(0, 40), does: readChange(t.slice(40)) }));
    const mine = later.findIndex((c) => c.sha === sha);
    if (mine < 0 || later[mine].does.size !== files.length) return false;
    let gone = false;
    for (const c of later.slice(mine + 1)) {
      if (repeats(c.does, later[mine].does, true)) gone = true;
      else if (gone && repeats(c.does, later[mine].does)) gone = false;
    }
    return gone;
  } catch { return false; } // not knowing is not a yes
}

/** Those of `shas` that do exactly what one of `others` does: the same files, the same lines to the last space. To compare changes git already says look alike. */
export function sameAsOneOf(shas, others) {
  const all = git(['-c', 'core.quotePath=false', 'log', '--no-walk=unsorted', '--raw', '--no-abbrev', '-p', '-U0', ...PLAIN, '--format=%x1e%H', ...shas, ...others, '--']);
  const does = new Map(`\n${all}`.split('\n\x1e').slice(1).map((t) => [t.slice(0, 40), readChange(t.slice(40))]));
  return shas.filter((sha) => others.some((o) => { const [a, b] = [does.get(sha), does.get(o)]; return a && b && b.size > 0 && a.size === b.size && repeats(a, b); }));
}

/** Whether this change was out at `sha`, by its own name or carried there under another. */
function wasOut(change, sha) {
  let there = true;
  try { git(['merge-base', '--is-ancestor', change, sha]); } catch { there = false; } // under another name, maybe
  if (there) return !isUndone(change, sha);
  return git(['rev-list', '--cherry-pick', '--right-only', '--max-count=1', `${sha}...${change}`, `^${change}^`]) === '';
}

const AT_ONCE = 100;
/**
 * The title of a rejected change that could be out again if the main branch went back from `to` to `from`, or null: one
 * that was out then, in a file that would go back.
 */
export async function rejectedComesBack({ from, to, except = [] }) {
  const rejected = db.prepare("SELECT commit_sha AS sha, title FROM review_queue WHERE status = 'rejected' AND commit_sha IS NOT NULL ORDER BY id DESC").all().filter((r) => /^[0-9a-f]{40}$/.test(r.sha) && !except.includes(r.sha));
  if (!rejected.length) return null;
  const again = new Set((await gitAsync(['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', from, to, '--'])).split('\0').filter(Boolean));
  for (let i = 0; i < rejected.length; i += AT_ONCE) {
    const some = rejected.slice(i, i + AT_ONCE);
    const shown = await gitAsync(['log', '--no-walk=unsorted', '--ignore-missing', '--name-only', '-z', ...PLAIN, '--format=%x1e%H%x00', ...some.map((r) => r.sha)]);
    const titles = new Map(some.map((r) => [`\x1e${r.sha}`, r]));
    let r = null;
    const looked = new Set();
    for (const word of shown.split('\0').map((f) => f.replace(/^\n/, ''))) {
      if (titles.has(word)) r = titles.get(word);
      else if (r && again.has(word) && !looked.has(r)) { looked.add(r); if (wasOut(r.sha, from)) return r.title || r.sha.slice(0, 8); }
    }
  }
  return null;
}

/* ------------------------------ what a message says ----------------------------- */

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

/** Whether one of these commits says it undoes something that is not among them. Anything unclear counts. @param {{sha:string, message:string}[]} commits */
export function undoesOthers(commits) {
  const titles = new Set(commits.map((c) => plain(c.message.split('\n')[0])));
  return commits.some((c) => {
    const says = saysItUndoes(c.message);
    return says.vague || says.titles.some((t) => !titles.has(t)) || says.shas.some((s) => !commits.some((o) => o.sha.startsWith(s)));
  });
}

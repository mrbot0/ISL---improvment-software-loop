import { REPO_ROOT } from '../config.js';
import { isSecret } from '../core/offLimits.js';
import { reviewById } from '../core/reviewQueue.js';
import { gitAsync } from '../sandbox/worktree.js';

/** The files of a change that waits for a decision, before and after it: an editor shows them side by side by itself. */
const no = (message, status = 404) => Object.assign(new Error(message), { status });
const MOST = 1_000_000;

async function commitOf(id, root) {
  const item = reviewById(id);
  if (!item) throw no('not found or already decided');
  const line = item.commitSha && await gitAsync(['rev-list', '--parents', '-n', '1', item.commitSha], root).catch(() => null);
  if (!line) throw no('The commit of this change is not in the project any more.');
  const [sha, ...parents] = line.trim().split(' ');
  return { item, sha, parents };
}

const KIND = { A: 'added', D: 'deleted', R: 'renamed', C: 'added' };
async function filesOf(sha, parent, root) {
  const out = (await gitAsync(['diff', '--name-status', '-z', '-M', parent, sha], root)).split('\0');
  const files = [];
  for (let i = 0; i < out.length - 1;) {
    const status = KIND[out[i][0]] ?? 'changed';
    const moved = /^[RC]/.test(out[i]);
    const path = out[i + (moved ? 2 : 1)];
    files.push({ path, was: status === 'added' ? null : out[i + 1], status, hidden: isSecret(path) || isSecret(out[i + 1]) });
    i += moved ? 3 : 2;
  }
  return files;
}

/** @returns the files, or none with `joined` when the commit joins two branches: there is no one "before" to show */
export async function changedFiles(id) {
  const root = REPO_ROOT;
  const { item, sha, parents } = await commitOf(id, root);
  return { id: item.id, title: item.title, commit: sha, joined: parents.length > 1, files: parents.length === 1 ? await filesOf(sha, parents[0], root) : [] };
}

/** One of those files as it was before the change, or as it is after. */
export async function changedFile(id, path, side) {
  const root = REPO_ROOT;
  const { sha, parents } = await commitOf(id, root);
  const file = parents.length === 1 && (await filesOf(sha, parents[0], root)).find((f) => f.path === path);
  if (!file) throw no('This file is not in the change.');
  if (file.hidden) return { content: '', note: 'It can hold secrets, so it is not shown.' };
  const [at, name] = side === 'before' ? [parents[0], file.was] : [sha, file.status === 'deleted' ? null : file.path];
  if (!name) return { content: '', note: null };
  if (Number(await gitAsync(['cat-file', '-s', `${at}:${name}`], root)) > MOST) return { content: '', note: 'It is too big to be shown.' };
  const content = await gitAsync(['show', `${at}:${name}`], root);
  return content.includes('\0') ? { content: '', note: 'It is not a text.' } : { content, note: null };
}

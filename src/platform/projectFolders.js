import fs from 'node:fs';
import path from 'node:path';
import { AGENTS_ROOT, DATA_DIR } from '../config.js';
import { ROLE_CAPS } from './capabilities.js';
import { audit, getPlatformSetting, setPlatformSetting } from './platformDb.js';
import { browseFolders, listProjects } from './projects.js';
import { covers, lentUntil } from './rbac.js';

/**
 * WHICH FOLDERS CAN BECOME A PROJECT, AND FOR WHOM.
 *
 * Who is the owner of a project reads its files, writes them and runs its commands. So whoever chooses the folder of a
 * project chooses what of this computer they get. An administrator chooses any. Somebody who was only given the right to
 * add projects stays inside the folders an administrator named, and never takes the folder of ISL, where the databases
 * are, or the one of a project that is not theirs.
 *
 * Everything is compared as it really is on the disk: a link inside an allowed folder can lead anywhere.
 */
const no = (message, status = 403) => Object.assign(new Error(message), { status });
const NONE_NAMED = 'An administrator has to say first in which folders projects can be added.';
const OUTSIDE = 'This folder is outside the ones where you can add projects.';
const NOT_YOURS = 'You cannot use this folder: ask an administrator.';
const KEY = 'projects.folders';

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
const holds = (outer, inner) => { const way = path.relative(outer, inner); return !path.isAbsolute(way) && way.split(path.sep)[0] !== '..'; };
const meet = (a, b) => holds(a, b) || holds(b, a);

export const projectFolders = () => getPlatformSetting(KEY, []) || [];

export function setProjectFolders(list, actor = 'system') {
  const asked = [...new Set((Array.isArray(list) ? list : []).map((f) => String(f).trim()).filter(Boolean))].slice(0, 30);
  for (const folder of asked) {
    if (!path.isAbsolute(folder)) throw no('Give the full path of the folder.', 400);
    if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw no(`This folder does not exist: ${folder}`, 400);
  }
  setPlatformSetting(KEY, asked);
  audit('projects.folders', { actor, detail: { folders: asked } });
  return asked;
}

/** The folders this person chooses among, or null when it is any. */
export function foldersFor(user) {
  if (user.role === 'admin') return null;
  const named = projectFolders().map(real).filter(Boolean);
  if (!named.length) throw no(NONE_NAMED, 409);
  return named;
}

/** The repository a folder is part of, which git reads whole, and the place where it is kept: they can be elsewhere. */
function repositoryOf(folder) {
  for (let dir = folder; ; dir = path.dirname(dir)) {
    const git = path.join(dir, '.git');
    const found = fs.statSync(git, { throwIfNoEntry: false });
    if (found) {
      const elsewhere = found.isFile() && /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(git, 'utf8'))?.[1].trim();
      const kept = elsewhere ? path.resolve(dir, elsewhere) : git;
      return [dir, real(kept) ?? kept];
    }
    if (path.dirname(dir) === dir) return [];
  }
}

/** Is this folder one of those somebody chooses among? The path as it really is, or an error that says why not. */
function insideTheirs(user, folder) {
  const named = foldersFor(user);
  if (!named) return folder;
  const asked = String(folder ?? '');
  // As it is written first: only to look at `\\somebody\x` gives that computer the credentials of this one.
  const within = path.isAbsolute(asked) && [...named, ...projectFolders()].some((n) => holds(n, path.resolve(asked)));
  const at = within ? real(asked) : null;
  // One that does not exist gets the same answer: otherwise this would tell what is on the disk.
  if (!at || !named.some((n) => holds(n, at))) throw no(OUTSIDE);
  return at;
}

/** Is this project theirs, with no day when it stops being so? */
const forGood = (user, id) => covers(id, user, ROLE_CAPS.owner) && !lentUntil(id, user, ROLE_CAPS.owner);

/** The folder of ISL, the one of its data, and the ones of the projects this person is not the owner of for good. */
function closedTo(user) {
  const others = listProjects({ includeArchived: true }).filter((p) => !forGood(user, p.id));
  return [AGENTS_ROOT, DATA_DIR, ...others.map((p) => p.codePath)].map(real).filter(Boolean);
}

/** Looking for a folder: what is closed to this person is not shown, and neither is what is in it. */
export async function browseFor(user, dir) {
  const named = foldersFor(user);
  if (!named) return browseFolders(dir);
  const closed = closedTo(user);
  const shut = (p) => closed.some((c) => holds(c, p));
  const at = dir && insideTheirs(user, dir);
  if (at && shut(at)) throw no(NOT_YOURS);
  const found = await browseFolders(at, { among: named });
  return { ...found, dirs: found.dirs.filter((d) => !shut(found.cwd ? path.join(found.cwd, d) : d)) };
}

/**
 * May this person point this project at another folder? Only whose it is for good: the folder it leaves is no longer the
 * one of a project, and who had it for a while could make one of it that has no end.
 */
export function mayMoveTo(user, projectId, folder) {
  if (!forGood(user, projectId)) throw no('Only who is the owner of this project without an end date can change its folder.');
  return mayUseFolder(user, folder);
}

/**
 * May this person make a new folder here, for a software that does not exist yet? The folder it goes in may hold projects
 * of others, but not be one of them. Nobody makes one inside another repository: the outer one would take its files.
 * @returns {string} the path to make
 */
export function mayMakeFolder(user, folder) {
  const asked = String(folder ?? '').trim();
  if (!path.isAbsolute(asked)) throw no('Give the full path of the folder.', 400);
  const whole = path.resolve(asked);
  if (path.dirname(whole) === whole) throw no('Give the full path of the folder.', 400);
  const above = insideTheirs(user, path.dirname(whole));
  if (!fs.statSync(above, { throwIfNoEntry: false })?.isDirectory()) throw no(`The folder it goes in does not exist: ${path.dirname(whole)}`, 400);
  const at = path.join(above, path.basename(whole));
  if (user.role !== 'admin' && closedTo(user).some((c) => holds(c, real(at) ?? path.join(real(above), path.basename(whole))))) throw no(NOT_YOURS);
  if (repositoryOf(real(above) ?? above).length) throw no('This place is inside a git repository already. A new software needs a folder of its own, outside of it.', 409);
  // One that is there already can be a link, or keep its history elsewhere: it is judged like any other.
  return fs.lstatSync(at, { throwIfNoEntry: false }) ? mayUseFolder(user, at) : at;
}

/** May this person make a project of this folder? @returns {string} the path to keep */
export function mayUseFolder(user, folder) {
  const at = insideTheirs(user, folder);
  if (user.role === 'admin') return at;
  const places = [at, ...repositoryOf(at)];
  const named = foldersFor(user);
  if (places.some((p) => !named.some((n) => holds(n, p)))) throw no(OUTSIDE);
  if (closedTo(user).some((c) => places.some((p) => meet(p, c)))) throw no(NOT_YOURS);
  return at;
}

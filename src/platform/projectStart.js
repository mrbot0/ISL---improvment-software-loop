import fs from 'node:fs';
import path from 'node:path';
import { AGENT_IDENTITY, SECRET_GLOBS } from '../config.js';
import { isSecret } from '../core/offLimits.js';
import { GENERATED_DIRS } from '../core/projectRoots.js';
import { gitAsync } from '../sandbox/worktree.js';
import { linesOf } from './projectBrief.js';
import { ofField } from '../core/ofField.js';

/**
 * THE FOLDER OF A PROJECT, AND ITS FIRST COMMIT.
 *
 * ISL works on a branch of its own, so it needs a history to start from. A software that does not exist yet gets a
 * folder with a README and a first commit; one that was never put under git gets its first commit with what is in it,
 * dependencies, generated files and secrets left out. No file that is already there is changed.
 */
const no = (message, status = 400) => Object.assign(new Error(message), { status });
const there = (p) => fs.statSync(p, { throwIfNoEntry: false });

/** 'none': not under git; 'empty': git with no commit yet; 'ready'. */
export async function historyOf(folder) {
  try { await gitAsync(['rev-parse', '--git-dir'], folder); } catch (err) { return /not a git repository/i.test(err.stderr || '') ? 'none' : 'ready'; } // git says what is wrong when it is used
  return gitAsync(['rev-parse', '--verify', '--quiet', 'HEAD'], folder).then(() => 'ready', () => 'empty');
}

// The hooks and the signature of whoever uses this computer are for the commits of that person: one could wait for a password.
const AS_ISL = ['-c', `user.name=${AGENT_IDENTITY.name}`, '-c', `user.email=${AGENT_IDENTITY.email}`, '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=/dev/null'];

/** What git says when it cannot, without the whole command. */
const git = async (args, folder) => {
  try { return await gitAsync(args, folder); } catch (err) {
    throw no(`Git could not start a history in this folder: ${String(err.stderr || err.message).trim().split('\n')[0].slice(0, 200)}`, 500);
  }
};

/** Puts a folder under git with what is in it. @returns {{files: number, leftOut: string[]}} */
export async function firstCommit(folder, { branch = 'main', message = 'First commit' } = {}) {
  await git(['init', '-q'], folder);
  await git(['symbolic-ref', 'HEAD', `refs/heads/${branch || 'main'}`], folder);
  // Written in the folder of git: the ones of the project stay as they are.
  const where = path.resolve(folder, (await git(['rev-parse', '--git-path', 'info/exclude'], folder)).trim());
  fs.mkdirSync(path.dirname(where), { recursive: true });
  fs.appendFileSync(where, `\n# written by ISL\n${[...[...GENERATED_DIRS].map((d) => `${d}/`), ...SECRET_GLOBS].join('\n')}\n`);
  await git(['-c', 'core.safecrlf=false', 'add', '-A'], folder);
  const listed = async () => (await git(['ls-files', '-z'], folder)).split('\0').filter(Boolean);
  const secrets = (await listed()).filter((f) => isSecret(f));
  // By name too: the patterns tell .ENV from .env where the disk does, and the next `git add` would take it.
  if (secrets.length) fs.appendFileSync(where, `${secrets.filter((f) => !/[\r\n]/.test(f)).map((f) => `/${f.replace(/[\\*?[ ]/g, '\\$&')}`).join('\n')}\n`);
  for (let i = 0; i < secrets.length; i += 100) await git(['rm', '-q', '--cached', '--', ...secrets.slice(i, i + 100).map((f) => `:(literal)${f}`)], folder);
  await git([...AS_ISL, 'commit', '-q', '--allow-empty', '-m', message], folder);
  return { files: (await listed()).length, leftOut: secrets };
}

const IGNORED = `# dependencies and generated files
${[...GENERATED_DIRS].map((d) => `${d}/`).join('\n')}

# secrets
${SECRET_GLOBS.map((g) => g.replace(/^\*\*\//, '')).join('\n')}
!.env.example
`;

const readme = (name, a) => [
  `# ${name.replace(/\s+/g, ' ').trim()}`, a.what, a.who && `## Who it is for\n\n${a.who}`,
  a.first && `## First version\n\n${linesOf(a.first).map((l) => `- ${l}`).join('\n')}`, a.never && `## What must never happen\n\n${a.never}`,
].filter(Boolean).join('\n\n');

/** Is this the name of a folder on every system? The project may be moved. */
const goodName = (name) => !!name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);

/** Only what is not there yet, or a folder with nothing in it. @throws why it cannot be used */
export function emptyOrNew(folder) {
  const at = there(folder);
  if (!at) { if (!goodName(path.basename(folder))) throw ofField('codePath', no('This cannot be the name of a folder.')); return; }
  if (!at.isDirectory()) throw ofField('codePath', no('This is a file, not a folder.'));
  if (fs.readdirSync(folder).some((f) => f !== '.git')) throw ofField('codePath', no('There is already something in this folder. Choose an empty one, or a name that is not there yet; or say that the software exists already.', 409));
}

/** The folder of a software that does not exist yet, ready for its first run. `then`: what has to succeed too, or nothing is left here. */
export async function startFromNothing(folder, { name, branch, answers, then = null }) {
  emptyOrNew(folder);
  const made = !there(folder);
  const hadGit = !!there(path.join(folder, '.git'));
  if (!made && (await historyOf(folder)) === 'ready') throw no('This repository has a history already: say that the software exists already.', 409);
  if (made) fs.mkdirSync(folder);
  try {
    fs.writeFileSync(path.join(folder, 'README.md'), `${readme(name, answers)}\n`, { flag: 'wx' });
    fs.writeFileSync(path.join(folder, '.gitignore'), IGNORED, { flag: 'wx' });
    const git = await firstCommit(folder, { branch, message: `${name}: what it has to do` });
    await then?.();
    return git;
  } catch (err) {
    // A folder left half made would be refused the next time, because there is something in it.
    if (made) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    else for (const f of ['README.md', '.gitignore', ...(hadGit ? [] : ['.git'])]) fs.rmSync(path.join(folder, f), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    throw err;
  }
}

import fs from 'node:fs';
import { branchesOf, copyTo, sendCommit } from '../connect/remoteGit.js';
import { KINDS } from '../connect/trackerKinds.js';
import { checkedConnection, tried } from '../connect/trackers.js';
import { gitAsync } from '../sandbox/worktree.js';
import { grantRole } from './rbac.js';
import { checkedBrief } from './projectBrief.js';
import { mayMakeFolder, mayUseFolder } from './projectFolders.js';
import { emptyOrNew, firstCommit, historyOf, startFromNothing } from './projectStart.js';
import { branchName, createProject } from './projects.js';
import { seal } from './secretBox.js';
import { ofField } from '../core/ofField.js';

/**
 * A PROJECT IS ADDED.
 *
 * It is a software that does not exist yet, or one to improve; its code is in a folder of this computer, or in a
 * repository online that ISL copies here. What can be wrong is found first, before anything is made here or there.
 */
const no = (message, status = 400) => Object.assign(new Error(message), { status });
const NOT_YET = { projectId: null }; // in the record of what goes out: the project has no name of its own until the end

/** The repository online, as a connection of the project. @param {boolean} reads  it is copied: a public one needs no token */
async function repositoryOnline(asked, { reads }) {
  if (!asked?.kind) return null;
  if (!Object.hasOwn(KINDS, asked.kind) || !KINDS[asked.kind].git) throw no('Choose one of the services ISL knows.');
  const asks = asked.requests !== false;
  return checkedConnection({ ...asked, requests: asks, push: asks }, { tokenless: reads });
}

/** The branches there. One that does not exist is made, private, when who adds the project asked for it. */
async function branchesThere(t, make) {
  try { return await branchesOf(t, NOT_YET); } catch (err) {
    if (!make) throw err;
    await KINDS[t.kind].make(t);
    return branchesOf(t, NOT_YET);
  }
}

export async function makeProject(user, body = {}) {
  const { kind = null, color } = body;
  const name = String(body.name ?? '').trim();
  if (!name) throw ofField('name', no('Project name is required'));
  const branch = branchName(body.baseBranch);
  const said = kind && checkedBrief(kind, body.brief);
  const fresh = kind === 'new';
  const copied = kind === 'existing' && body.from === 'online';
  const codePath = fresh || copied ? mayMakeFolder(user, body.codePath) : mayUseFolder(user, body.codePath);
  if (fresh || copied) emptyOrNew(codePath);

  const t = kind ? await repositoryOnline(body.remote, { reads: copied }) : null;
  if (copied && !t) throw no('Say where the code is.');
  const there = t && await branchesThere(t, fresh && body.remote.make === true);
  if (fresh && there?.size) throw no('There is already something in that repository: use an empty one, or say that the software exists already.', 409);
  if (copied && !there.size) throw no('That repository is empty: say that this is a new software.', 409);
  if (copied && branch && !there.has(branch)) throw ofField('baseBranch', no(`There is no branch with this name there: ${branch}`));
  if (t?.token) await tried(t);

  const send = async () => {
    if (!t || copied || there.size) return;
    const main = branch || (await gitAsync(['branch', '--show-current'], codePath)).trim();
    await sendCommit(t, (await gitAsync(['rev-parse', '--verify', `refs/heads/${main}`], codePath)).trim(), main, { repo: codePath, ...NOT_YET });
  };
  let git = null;
  if (fresh) git = await startFromNothing(codePath, { name, branch, answers: said.answers, then: send });
  else if (copied) await copyHere(t, codePath, branch);
  else {
    if (body.startGit === true && (await historyOf(codePath)) !== 'ready') git = await firstCommit(codePath, { branch });
    await send();
  }

  const project = createProject({
    name, codePath, baseBranch: branch || (git && 'main'), color, createdBy: user.email, kind,
    brief: said && { ...said, ...(t?.token ? { remote: { ...t, token: t.kept ?? seal(t.token), kept: undefined } } : {}) },
    description: String(body.description ?? '').trim() || String(said?.answers.what ?? '').split('\n')[0].slice(0, 200),
  });
  if (user.role !== 'admin') grantRole(project.id, user.id, 'owner', 'system'); // whoever starts it looks after it
  return { ...project, git };
}

async function copyHere(t, folder, branch) {
  const made = !fs.existsSync(folder);
  try { await copyTo(t, folder, branch, NOT_YET); } catch (err) {
    // Half a copy would be taken for the folder of something else the next time.
    if (made) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    throw err;
  }
}

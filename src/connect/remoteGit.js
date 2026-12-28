import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { mayCall } from '../core/outbound.js';
import { gitBin } from '../core/resolveBin.js';
import { appendEgress } from '../platform/platformDb.js';
import { KINDS } from './trackerKinds.js';

/**
 * GIT, WITH A REPOSITORY ONLINE.
 *
 * The token travels in the environment of the program and never among its arguments, which every program of this machine
 * can read; it is not written in the repository either. The hooks do not run: they are files an agent may have just
 * changed, and this process carries the token. The passwords this computer knows are not used, and no redirect is
 * followed: the token goes only where who connected the project said.
 */
const WHY = [
  [/\[rejected\]|stale info|non-fast-forward|fetch first/, 'the branch there has commits that ISL did not send: they were left as they are'],
  [/authentication failed|could not read (?:username|password)|returned error: 401/i, 'the token was refused: make a new one'],
  [/returned error: (?:403|429)|permission|denied/i, 'the token may not do this, or too much was asked in a short time'],
  [/redirect/i, 'it has moved: write its new address'],
  [/not found|does not exist|returned error: 404/i, 'it is not there: check the name, and what the token may see'],
];
const whyNot = (err, otherwise) => (err.killed ? 'it took too long: git was stopped' : WHY.find(([re]) => re.test(`${err.stdout}${err.stderr}`))?.[1] ?? otherwise);

/**
 * @param {object} t        a connection: kind, site, place, user, token (none for what everybody can read)
 * @param {(url: string) => string[]} args
 * @param {string} [o.sends]  the commit that leaves this computer: it is written in the record of what went out
 */
async function remote(t, args, { cwd, timeout = 180_000, sends = null, projectId = ACTIVE_PROJECT_ID, otherwise = 'git could not reach it: check the address' } = {}) {
  const { url, authorization } = KINDS[t.kind].git(t);
  await mayCall(url);
  const settings = {
    ...(t.token ? { [`http.${new URL(url).origin}/.extraHeader`]: `Authorization: ${authorization}` } : {}),
    'http.followRedirects': 'false', 'credential.helper': '', 'core.hooksPath': '/dev/null',
    'protocol.allow': 'never', 'protocol.https.allow': 'always', 'protocol.http.allow': 'always', // a repository can name others, in ways that run programs
  };
  const env = { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_LFS_SKIP_SMUDGE: '1', GIT_CONFIG_COUNT: String(Object.keys(settings).length) };
  Object.entries(settings).forEach(([k, v], i) => { env[`GIT_CONFIG_KEY_${i}`] = k; env[`GIT_CONFIG_VALUE_${i}`] = v; });
  const record = (reason) => sends && appendEgress({ purpose: 'push', provider: t.kind, host: new URL(t.site).host, destination: 'remote', decision: 'allow', reason, bytes: 0, parts: 1, projectId, payloadSha: sends });
  try {
    const { stdout } = await promisify(execFile)(gitBin(), args(url), { cwd, env, timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    record(null);
    return stdout;
  } catch (err) {
    record('it did not arrive');
    throw Object.assign(new Error(whyNot(err, otherwise)), { status: 400 });
  }
}

/** The branches there and their commits. None: the repository is empty. */
export async function branchesOf(t, more) {
  const out = await remote(t, (url) => ['ls-remote', '--heads', url], more);
  return new Map(out.split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p[1]).map(([sha, ref]) => [ref.replace('refs/heads/', ''), sha]));
}

/** A copy of the repository in a folder that is not there, or is empty. */
export const copyTo = (t, folder, branch, more) => remote(t, (url) => ['clone', '--quiet', '--no-recurse-submodules', '-c', 'core.longpaths=true', ...(branch ? ['--branch', branch] : []), '--', url, folder], { timeout: 15 * 60_000, ...more });

/** @param {string|null} was  the commit ISL sent the last time: only that one is written over */
export const sendCommit = (t, sha, branch, { was = null, ...more }) => remote(
  t, (url) => ['push', '--porcelain', ...(was ? [`--force-with-lease=refs/heads/${branch}:${was}`] : []), url, `${sha}:refs/heads/${branch}`],
  { sends: sha, otherwise: 'the branch could not be sent: check what the token may do', ...more },
);

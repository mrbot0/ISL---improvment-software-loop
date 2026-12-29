import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { whereItLeads } from '../core/outbound.js';
import { gitBin } from '../core/resolveBin.js';
import { appendEgress } from '../platform/platformDb.js';
import { gitAsync } from '../sandbox/worktree.js';
import { KINDS } from './trackerKinds.js';

/**
 * GIT, WITH A REPOSITORY ONLINE.
 *
 * The token travels in the environment of the program and never among its arguments, which every program of this machine
 * can read; it is not written in the repository either. Git does not read the settings of the project while it carries the
 * token: an agent can change them, and they can send git elsewhere or start a program. So it works from an empty repository
 * of its own, that only reaches the commits of the project. The passwords this computer knows are not used, no redirect is
 * followed, and git connects to the address that was checked, not to what the name answers a moment later.
 */
const WHY = [
  [/\[rejected\]|stale info|non-fast-forward|fetch first/, 'the branch there has commits that ISL did not send: they were left as they are'],
  [/authentication failed|could not read (?:username|password)|returned error: 401/i, 'the token was refused: make a new one'],
  [/returned error: (?:403|429)|permission|denied/i, 'the token may not do this, or too much was asked in a short time'],
  [/redirect/i, 'it has moved: write its new address'],
  [/not found|does not exist|returned error: 404/i, 'it is not there: check the name, and what the token may see'],
];
const whyNot = (err, otherwise) => (err.killed ? 'it took too long: git was stopped' : WHY.find(([re]) => re.test(`${err.stdout}${err.stderr}`))?.[1] ?? otherwise);

/** Somewhere with no settings. @param {string} [repo]  the project whose commits it reaches */
async function apart(repo, job) {
  const at = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'isl-git-'));
  try {
    if (repo) {
      const [common, format] = (await gitAsync(['rev-parse', '--git-common-dir', '--show-object-format'], repo)).trim().split(/\r?\n/);
      const home = path.resolve(repo, common);
      await gitAsync(['init', '-q', '--bare', '--template=', `--object-format=${format}`, at], at);
      fs.mkdirSync(path.join(at, 'objects', 'info'), { recursive: true });
      fs.writeFileSync(path.join(at, 'objects', 'info', 'alternates'), `${path.join(home, 'objects').replaceAll('\\', '/')}\n`);
      if (fs.existsSync(path.join(home, 'shallow'))) fs.copyFileSync(path.join(home, 'shallow'), path.join(at, 'shallow'));
    }
    return await job(at);
  } finally {
    await fs.promises.rm(at, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); // a folder of the temporary files, empty of secrets
  }
}

/**
 * @param {object} t        a connection: kind, site, place, user, token (none for what everybody can read)
 * @param {(url: string) => string[]} args
 * @param {string} [o.repo]   the project whose commits are sent
 * @param {string} [o.sends]  the commit that leaves this computer: it is written in the record of what went out
 * @param {(at: string) => Promise<void>} [o.then]  what is done with the repository apart, before it goes
 */
async function remote(t, args, { repo = null, timeout = 180_000, sends = null, then = null, projectId = ACTIVE_PROJECT_ID, otherwise = 'git could not reach it: check the address' } = {}) {
  const { url: address, authorization } = KINDS[t.kind].git(t);
  const { url, found } = await whereItLeads(address);
  if (!found.length) throw Object.assign(new Error('git could not reach it: check the address'), { status: 400 });
  const settings = {
    ...(t.token ? { [`http.${url.origin}/.extraHeader`]: `Authorization: ${authorization}` } : {}),
    ...(net.isIP(url.hostname.replace(/^\[|\]$/g, '')) ? {} : { 'http.curloptResolve': `${url.hostname}:${url.port || (url.protocol === 'https:' ? 443 : 80)}:${found.map((a) => (net.isIPv6(a) ? `[${a}]` : a)).join(',')}` }),
    'http.followRedirects': 'false', 'credential.helper': '', 'core.askPass': '', 'core.hooksPath': '/dev/null', 'push.gpgSign': 'false', 'push.recurseSubmodules': 'no',
  };
  const record = (reason) => sends && appendEgress({ purpose: 'push', provider: t.kind, host: url.host, destination: 'remote', decision: 'allow', reason, bytes: 0, parts: 1, projectId, payloadSha: sends });
  return apart(repo, async (at) => {
    const env = {
      ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', GIT_LFS_SKIP_SMUDGE: '1',
      GIT_ALLOW_PROTOCOL: 'https:http', // whatever the settings say: there are others that run programs
      GIT_CEILING_DIRECTORIES: path.dirname(at), ...(repo ? { GIT_DIR: at } : {}), GIT_CONFIG_COUNT: String(Object.keys(settings).length),
    };
    Object.entries(settings).forEach(([k, v], i) => { env[`GIT_CONFIG_KEY_${i}`] = k; env[`GIT_CONFIG_VALUE_${i}`] = v; });
    let out;
    try {
      const { stdout } = await promisify(execFile)(gitBin(), args(address), { cwd: at, env, timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
      record(null);
      out = stdout;
    } catch (err) {
      record('it did not arrive');
      throw Object.assign(new Error(whyNot(err, otherwise)), { status: 400 });
    }
    await then?.(at); // without the token
    return out;
  });
}

/** The branches there and their commits. None: the repository is empty. */
export async function branchesOf(t, more) {
  const out = await remote(t, (url) => ['ls-remote', '--heads', url], more);
  return new Map(out.split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p[1]).map(([sha, ref]) => [ref.replace('refs/heads/', ''), sha]));
}

/** A copy of the repository in a folder that is not there, or is empty. */
export const copyTo = (t, folder, branch, more) => remote(t, (url) => ['clone', '--quiet', '--no-recurse-submodules', '-c', 'core.longpaths=true', ...(branch ? ['--branch', branch] : []), '--', url, folder], { timeout: 15 * 60_000, ...more });

/** Where the branches of the repository online are kept in the project: no branch of anybody moves. */
export const THERE = 'refs/isl/there/';
const PLAIN = /^(?!.*(?:\.\.|\/\/|\.lock(?:\/|$)))[\p{L}\p{N}_][\p{L}\p{N}_./+#-]*$/u;
const QUIET = ['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--no-auto-maintenance'];

/**
 * Copies these branches into the project, under `THERE`, and forgets the ones it had copied before.
 * @returns {Promise<{all: Map<string, string>, here: Map<string, string>}>} every branch there with its commit, and those that were copied
 */
export async function bringThere(t, branches, { repo, ...more }) {
  const all = await branchesOf(t, more);
  const wanted = [...new Set(branches)].filter((b) => all.has(b) && PLAIN.test(b));
  const copied = async () => (await gitAsync(['for-each-ref', '--format=%(refname) %(objectname)', THERE], repo)).split('\n').filter(Boolean).map((l) => l.trim().split(' '));
  const had = new Map((await copied()).map(([ref, sha]) => [ref.slice(THERE.length), sha]));
  if (wanted.some((b) => had.get(b) !== all.get(b))) { // most of the times nothing moved
    await remote(t, (url) => [...QUIET, url, ...wanted.map((b) => `+refs/heads/${b}:refs/heads/${b}`)], {
      repo, timeout: 5 * 60_000, ...more,
      then: async (at) => {
        // A branch called `a` leaves no place for one called `a/b`: the old ones go first.
        for (const [ref] of await copied()) if (!wanted.includes(ref.slice(THERE.length))) await gitAsync(['update-ref', '-d', ref], repo);
        await gitAsync([...QUIET, '--no-write-fetch-head', '--update-shallow', at, ...wanted.map((b) => `+refs/heads/${b}:${THERE}${b}`)], repo);
      },
    });
  }
  return { all, here: new Map((await copied()).map(([ref, sha]) => [ref.slice(THERE.length), sha]).filter(([b]) => wanted.includes(b))) };
}

/**
 * What was sent and did not come back in the main branch yet, each kept by name: git would throw away the work of a branch
 * that started again, and who judges what arrives has to know it.
 */
const SENT = 'refs/isl/sent/';
const sentRefs = async (repo, ...which) => (await gitAsync(['for-each-ref', '--format=%(objectname)', ...which, SENT], repo)).split('\n').map((l) => l.trim()).filter(Boolean);
export const sentTips = (repo) => sentRefs(repo);
/** What is already in this commit, or with `but` everything except that. */
export async function forgetSent(repo, { into = null, but = null }) {
  for (const sha of await sentRefs(repo, ...(into ? [`--merged=${into}`] : []), ...(but ? [`--no-merged=${but}`] : []))) await gitAsync(['update-ref', '-d', `${SENT}${sha}`], repo);
}
async function keepSent(repo, sha) {
  await forgetSent(repo, { into: sha }); // the new one holds the ones before it
  await gitAsync(['update-ref', `${SENT}${sha}`, sha], repo);
}

/** @param {string|null} was  the commit ISL sent the last time: only that one is written over */
export const sendCommit = async (t, sha, branch, { was = null, ...more }) => {
  await keepSent(more.repo, sha); // before: a line that drops does not say whether it arrived
  return pushCommit(t, sha, branch, { was, ...more });
};
const pushCommit = (t, sha, branch, { was, ...more }) => remote(
  t, (url) => ['push', '--porcelain', ...(was ? [`--force-with-lease=refs/heads/${branch}:${was}`] : []), url, `${sha}:refs/heads/${branch}`],
  { sends: sha, otherwise: 'the branch could not be sent: check what the token may do', ...more },
);

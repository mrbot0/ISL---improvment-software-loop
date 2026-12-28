import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ACTIVE_PROJECT_ID, BASE_BRANCH, DATA_DIR, REPO_ROOT, WORK_BRANCH } from '../config.js';
import { noteAnswer, notePushed, requestsTo } from '../connect/trackers.js';
import { KINDS } from '../connect/trackerKinds.js';
import { gitBin } from '../core/resolveBin.js';
import { log } from '../logger.js';
import { appendEgress } from '../platform/platformDb.js';
import { revParse } from '../sandbox/worktree.js';

/**
 * PULL-REQUEST PUBLISHER (ISL_IMPROVE §4 — plug into real dev workflows).
 *
 * ISL commits improvements to a work branch. To be useful to a real team, those changes should arrive as a
 * reviewable PR with the evidence attached, not a silent commit. This module builds that text (what changed, the plan,
 * the gates it passed, provenance), always writes it to `.data/pr-drafts/`, and when a project of GitHub, Azure DevOps or
 * Bitbucket is connected for it (`connect/trackers.js`, or GITHUB_TOKEN + GITHUB_REPO) it sends it there.
 *
 * All the changes of the agents are on one branch, so there is ONE request: the first change opens it, every other one
 * is a comment on it. What the reviewers answer comes back as work, in `connect/trackers.js`.
 */

/** Build the Markdown PR body from an iteration's outcome. */
export function buildPrBody({ iterationId, commitSha, title, total, scores = {}, provenance = '', filesChanged = 0, plan }) {
  const scoreLine = Object.entries(scores)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k} ${v}`)
    .join(' · ');
  const tasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
  return [
    `## ${title}`,
    '',
    `Autonomous improvement by **ISL** (iteration #${iterationId}). ${filesChanged} file(s) changed.`,
    '',
    `**Quality gates passed** — total ${total}/100${scoreLine ? ` (${scoreLine})` : ''}.`,
    '',
    tasks.length ? '### Tasks\n' + tasks.map((t) => `- **[${t.agent}]** ${t.title}`).join('\n') : '',
    '',
    provenance ? `### Provenance\n\`\`\`\n${provenance}\n\`\`\`` : '',
    '',
    `> Commit \`${String(commitSha).slice(0, 8)}\` on \`${WORK_BRANCH}\` → \`${BASE_BRANCH}\`.`,
    '> Every change passed regression, dead-code, security and safety vetoes before landing.',
  ]
    .filter((l) => l !== undefined)
    .join('\n');
}

/** Write the PR body to a draft file (always works). Returns the path. */
function writeDraft(iterationId, commitSha, body) {
  const dir = path.join(DATA_DIR, 'pr-drafts');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `iter-${iterationId}-${String(commitSha).slice(0, 8)}.md`);
  fs.writeFileSync(file, body, 'utf8');
  return file;
}

/**
 * Send the branch of the agents, when who connected the project asked for it.
 *
 * It overwrites only what ISL itself sent the last time: a commit somebody else added there stops it. The hooks of the
 * project do not run: they are files an agent may have just changed, and this process carries the token.
 */
async function sendBranch(to) {
  const sha = revParse(WORK_BRANCH);
  if (!to.push || !sha || sha === to.pushed) return;
  const { url, authorization } = KINDS[to.kind].git(to);
  const settings = {
    [`http.${new URL(url).origin}/.extraHeader`]: `Authorization: ${authorization}`, // never among the arguments: every program of this machine can read those
    'http.followRedirects': 'false',
    'credential.helper': '',
    'core.hooksPath': '/dev/null',
  };
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_CONFIG_COUNT: String(Object.keys(settings).length) };
  Object.entries(settings).forEach(([k, v], i) => { env[`GIT_CONFIG_KEY_${i}`] = k; env[`GIT_CONFIG_VALUE_${i}`] = v; });
  const ref = `refs/heads/${WORK_BRANCH}`;
  const record = (reason) => appendEgress({ purpose: 'push', provider: to.kind, host: new URL(to.site).host, destination: 'remote', decision: 'allow', reason, bytes: 0, parts: 1, projectId: ACTIVE_PROJECT_ID, payloadSha: sha });
  try {
    await promisify(execFile)(gitBin(), ['push', '--porcelain', ...(to.pushed ? [`--force-with-lease=${ref}:${to.pushed}`] : []), url, `${sha}:${ref}`], { cwd: REPO_ROOT, env, timeout: 180_000, windowsHide: true });
  } catch (err) {
    record('it did not arrive');
    throw new Error(/\[rejected\]|stale info|non-fast-forward/.test(`${err.stdout}${err.stderr}`) ? 'the branch there has commits that ISL did not send: they were left as they are' : 'the branch could not be sent: check what the token may do');
  }
  record(null);
  notePushed(to.id, sha);
}

/**
 * Publish the change for a committed iteration: build the body, always write a draft, and
 * open the PR, or add to the one that is open, when a project is connected. Never throws into the pipeline.
 */
export async function publishPullRequest(data) {
  let to = null;
  try {
    const title = `[ISL] ${data.title}`.slice(0, 120);
    const body = buildPrBody(data);
    const draft = writeDraft(data.iterationId, data.commitSha, body);
    to = requestsTo();
    if (!to) {
      log.info('pr', `PR draft written for iteration #${data.iterationId}: ${draft} (connect a project to open a real PR)`);
      return { opened: false, draft };
    }
    await sendBranch(to);
    const { requests } = KINDS[to.kind];
    const known = await requests.find(to, { head: WORK_BRANCH, base: BASE_BRANCH });
    if (known) await requests.say(to, known.number, body);
    const request = known || await requests.open(to, { title, body, head: WORK_BRANCH, base: BASE_BRANCH });
    log.info('pr', `${known ? 'added to' : 'opened'} the PR for iteration #${data.iterationId}: ${request.url}`);
    return { opened: !known, url: request.url, number: request.number, draft };
  } catch (err) {
    log.warn('pr', `PR publish failed: ${err.message}`);
    if (to?.id) try { noteAnswer(to.id, String(err.message).slice(0, 200)); } catch { /* the project was closed meanwhile */ }
    return { opened: false, error: err.message };
  }
}

import { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { startFakeModel } from './fakeModel.js';

export const model = await startFakeModel(); // before anything that loads the configuration
const { outside, TOKEN } = await import('../outsideServer.js');
const { db } = await import('../../src/db.js');
const { addFeature } = await import('../../src/db_iteration.js');
const { bringTeam } = await import('../../src/agents/plugins.js');
const { addTracker } = await import('../../src/connect/trackers.js');

/** The pull request, against a service that answers like GitHub and holds a real repository. */
export const w = outside('keeper');
const { git, repo, answers, commit, doneOnBranch } = w;
export const WORK = 'agents/auto-improve';
after(() => model.close?.());
bringTeam();
export const tip = (ref, cwd = repo) => git(['rev-parse', ref], cwd);
export const read = (ref, file) => git(['show', `${ref}:${file}`]);
export const by = 'ann@example.test';
/** The repository there, and the request as the service sees it. */
export const on = { there: null, pr: null };
let n = 0;
const first = tip('main');

/** One commit written straight into the repository there, as a push of somebody would leave it. */
function writeThere(branch, message, lines) {
  const at = tip('refs/heads/main', on.there);
  execFileSync('git', ['fast-import', '--quiet', '--force'], { cwd: on.there, input: [`commit refs/heads/${branch}`, 'committer Col <col@example.test> 1700000000 +0000', `data ${message.length}`, message, `from ${at}`, ...lines, ''].join('\n') });
  return tip(`refs/heads/${branch}`, on.there);
}
/** A colleague works there, on a branch or on the main one. */
export const colleague = (files, { branch = 'main', message = 'work of a colleague' } = {}) => writeThere(branch, message, Object.entries(files).flatMap(([f, text]) => [`M 100644 inline ${f}`, `data ${text.length}`, text]));
const shown = (o) => ({ number: o.number, html_url: `https://gh.example/${o.number}`, title: o.title ?? 'x', body: o.body ?? '', user: { login: 'col' }, state: 'open', draft: !!o.draft, mergeable: true, mergeable_state: 'clean', head: { ref: o.branch, sha: tip(`refs/heads/${o.branch}`, on.there), repo: { full_name: 'acme/shop' } }, base: { ref: 'main' } });
/** @param {'merge'|'squash'} how  what the button does there */
export function mergeThere(how = 'merge') {
  const [main, head] = [tip('refs/heads/main', on.there), tip(`refs/heads/${WORK}`, on.there)];
  const tree = git(['merge-tree', '--write-tree', main, head], on.there);
  const as = git(['-c', 'user.name=Host', '-c', 'user.email=host@example.test', 'commit-tree', tree, '-p', main, ...(how === 'merge' ? ['-p', head] : []), '-m', how === 'merge' ? 'Merge pull request' : 'All of it (squashed)'], on.there);
  git(['update-ref', 'refs/heads/main', as], on.there);
  Object.assign(on.pr, { merged: true, head, as });
}

/** A project of its own, sent there, with something of the agents and its request. */
export async function start({ others = [], base = {}, file = 'cart.js', text = 'export const cart = 1;\n', open = true } = {}) {
  w.fresh();
  db.exec('DELETE FROM deployments; DELETE FROM deployment_commits; DELETE FROM online_request; DELETE FROM brought_in; DELETE FROM review_queue;');
  model.requests.length = 0;
  git(['checkout', '-q', '-f', '-B', 'main', first]);
  git(['config', 'core.autocrlf', 'false']);
  for (const [f, t] of Object.entries(base)) commit(f, t, `base ${f}`);
  git(['branch', '-f', WORK, 'main']);
  const at = `acme${n++}/shop.git`;
  on.there = w.bare(at);
  git(['push', '-q', on.there, 'main']);
  const sha = doneOnBranch(addFeature({ title: `Cart ${n}` }), file, text);
  if (open) git(['push', '-q', on.there, WORK]);
  on.pr = open ? { number: 7, branch: WORK, title: '[ISL] cart', others, checks: [], extra: {} } : { others, checks: [], extra: {} };
  // The address of the repository is the one of the connection: the server keeps each test apart.
  const place = at.replace('.git', ''), P = `/api/v3/repos/${place}`;
  answers[`GET ${P}/issues`] = [];
  const mine = () => ({ ...shown({ ...on.pr }), ...on.pr.extra, ...(on.pr.merged ? { state: 'closed', merged: true, merge_commit_sha: on.pr.as, head: { ref: WORK, sha: on.pr.head } } : {}) });
  answers[`GET ${P}/pulls`] = (_, q) => (q.get('head') ? (on.pr.number && !on.pr.merged ? [mine()] : []) : [...(on.pr.number && !on.pr.merged ? [mine()] : []), ...on.pr.others.map((o) => ({ ...shown(o), head: { ...shown(o).head, repo: { full_name: place } } }))]);
  answers[`GET ${P}/pulls/7`] = () => mine();
  answers[`GET ${P}/pulls/7/reviews`] = [];
  answers[`PUT ${P}/pulls/7/merge`] = (body) => { if (on.pr.refuses) return 405; assert.equal(body.sha, tip(`refs/heads/${WORK}`, on.there)); mergeThere(body.merge_method); return { merged: true, sha: on.pr.as }; };
  answers[`POST ${P}/pulls`] = (body) => { Object.assign(on.pr, { number: 7, branch: body.head, title: body.title, body: body.body }); return mine(); };
  on.pr.checksAt = (s) => { answers[`GET ${P}/commits/${s}/check-runs`] = () => ({ check_runs: on.pr.checks }); answers[`GET ${P}/commits/${s}/status`] = { state: 'pending', statuses: [] }; };
  on.pr.checksAt(tip(WORK));
  const t = await addTracker({ kind: 'github', site: `http://${w.host}`, place, token: TOKEN, requests: true, push: true });
  db.prepare('UPDATE trackers SET pushed = ? WHERE id = ?').run(sha, t.id);
  return { t, sha, P };
}
export const ok = (r) => { assert.equal(r.ok, true, r.why ?? JSON.stringify(r)); return r; };


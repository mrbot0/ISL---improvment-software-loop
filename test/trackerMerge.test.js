import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outside, TOKEN } from './outsideServer.js';
import { KINDS } from '../src/connect/trackerKinds.js';
import { BLOCKED, CHANGES_ASKED } from '../src/connect/trackerTalk.js';

/** How a pull request is, who else has one open, and the merge: the same questions to five services that answer each in its own way. */
const w = outside('merging');
const { answers, sent } = w;
const SHA = 'a'.repeat(40), MERGED = 'b'.repeat(40);
const on = (kind, place, more = {}) => ({ kind, site: `http://${w.host}`, place, token: TOKEN, ...more });
const start = () => { w.seen.length = 0; for (const k of Object.keys(answers)) delete answers[k]; };
const colours = (s) => s.checks.map((c) => `${c.name} ${c.is}`).sort();

test('GitHub', async () => {
  start();
  const R = '/api/v3/repos/acme/shop', t = on('github', 'acme/shop'), { requests } = KINDS.github;
  const pr = (more = {}) => ({ number: 7, html_url: 'https://x/7', title: 'T', body: null, state: 'open', merged: false, draft: false, mergeable: false, mergeable_state: 'dirty', merge_commit_sha: 'c'.repeat(40), user: { login: 'col' }, head: { ref: 'work', sha: SHA, repo: { full_name: 'Acme/Shop' } }, ...more });
  answers[`GET ${R}/pulls/7`] = pr();
  answers[`GET ${R}/commits/${SHA}/check-runs`] = { total_count: 3, check_runs: [{ name: 'unit', status: 'completed', conclusion: 'success' }, { name: 'e2e', status: 'in_progress' }, { name: 'lint', status: 'completed', conclusion: 'timed_out' }] };
  answers[`GET ${R}/commits/${SHA}/status`] = { state: 'pending', statuses: [{ context: 'old-ci', state: 'success' }] };
  answers[`GET ${R}/pulls/7/reviews`] = [{ user: { login: 'a' }, state: 'CHANGES_REQUESTED' }, { user: { login: 'a' }, state: 'APPROVED' }, { user: { login: 'b' }, state: 'CHANGES_REQUESTED' }];
  const s = await requests.state(t, 7);
  assert.deepEqual([s.is, s.conflicts, s.missing, s.head, s.mergedAs, s.text], ['open', true, CHANGES_ASKED, SHA, null, '']);
  assert.deepEqual(colours(s), ['e2e running', 'lint red', 'old-ci green', 'unit green']);
  answers[`GET ${R}/pulls/7`] = pr({ state: 'closed', merged: true, merge_commit_sha: MERGED });
  assert.deepEqual([(await requests.state(t, 7)).is, (await requests.state(t, 7)).mergedAs], ['merged', MERGED]);
  answers[`GET ${R}/pulls`] = [pr({ number: 3 }), pr({ number: 4, head: { ref: 'main', sha: SHA, repo: { full_name: 'stranger/shop' } } }), pr({ number: 5, head: { ref: 'gone', sha: SHA, repo: null } })];
  assert.deepEqual((await requests.others(t, { base: 'main' })).map((o) => [o.number, o.here]), [[3, true], [4, false], [5, false]]);
  answers[`GET ${R}/pulls/3/files`] = [{ filename: 'new.js', previous_filename: 'old.js' }];
  assert.deepEqual(await requests.files(t, 3), ['new.js', 'old.js']);
  answers[`PUT ${R}/pulls/7/merge`] = {};
  await requests.merge(t, 7, { sha: SHA });
  assert.deepEqual([sent(`PUT ${R}/pulls/7/merge`)[0].body.sha, sent(`PUT ${R}/pulls/7/merge`)[0].body.merge_method], [SHA, 'merge'], 'only the commit that was looked at');
  answers[`PUT ${R}/pulls/7/merge`] = 405;
  await assert.rejects(requests.merge(t, 7, { sha: SHA }), (e) => e.http === 405);
});

test('GitLab', async () => {
  start();
  const P = '/api/v4/projects/group/shop', t = on('gitlab', 'group/shop'), { requests } = KINDS.gitlab;
  const mr = (more = {}) => ({ iid: 7, web_url: 'https://x/7', title: 'T', description: 'd', state: 'opened', draft: false, sha: SHA, has_conflicts: false, detailed_merge_status: 'not_approved', source_branch: 'work', source_project_id: 1, target_project_id: 1, head_pipeline: { status: 'running', web_url: 'https://x/p' }, ...more });
  answers[`GET ${P}/merge_requests/7`] = mr();
  let s = await requests.state(t, 7);
  assert.deepEqual([s.is, s.conflicts, s.missing, colours(s)], ['open', false, BLOCKED, ['Pipeline running']]);
  answers[`GET ${P}/merge_requests/7`] = mr({ detailed_merge_status: 'checking', head_pipeline: null });
  s = await requests.state(t, 7);
  assert.deepEqual([s.conflicts, s.missing, s.checks], [null, null, []], 'it does not know yet');
  answers[`GET ${P}/merge_requests/7`] = mr({ state: 'merged', squash_commit_sha: MERGED, merge_commit_sha: null });
  s = await requests.state(t, 7);
  assert.deepEqual([s.is, s.mergedAs], ['merged', MERGED]);
  answers[`GET ${P}/merge_requests`] = [mr({ iid: 3 }), mr({ iid: 4, source_project_id: 9 })];
  assert.deepEqual((await requests.others(t, { base: 'main' })).map((o) => [o.number, o.here]), [[3, true], [4, false]]);
  answers[`PUT ${P}/merge_requests/7/merge`] = {};
  await requests.merge(t, 7, { sha: SHA });
  const { body } = sent(`PUT ${P}/merge_requests/7/merge`)[0];
  assert.deepEqual([body.sha, body.squash], [SHA, false]);
});

test('Azure DevOps', async () => {
  start();
  const H = '/acme/Web Shop', R = `${H}/_apis/git/repositories/Web Shop`, t = on('azure', 'acme/Web Shop'), { requests } = KINDS.azure;
  const pr = (more = {}) => ({ pullRequestId: 7, title: 'T', status: 'active', isDraft: false, mergeStatus: 'conflicts', sourceRefName: 'refs/heads/work', lastMergeSourceCommit: { commitId: SHA }, lastMergeCommit: { commitId: MERGED }, reviewers: [], repository: { project: { id: 'p1' } }, ...more });
  answers[`GET ${R}/pullrequests/7`] = pr();
  answers[`GET ${R}/pullRequests/7/statuses`] = { value: [{ context: { genre: 'ci', name: 'unit' }, state: 'failed' }, { context: { genre: 'ci', name: 'unit' }, state: 'succeeded' }] };
  answers[`GET ${H}/_apis/policy/evaluations`] = { value: [
    { status: 'running', configuration: { isBlocking: true, isEnabled: true, type: { displayName: 'Build' } } }, { status: 'queued', configuration: { isBlocking: true, isEnabled: true, type: { displayName: 'Minimum number of reviewers' } } },
    { status: 'rejected', configuration: { isBlocking: false, isEnabled: true, type: { displayName: 'Optional' } } }] };
  let s = await requests.state(t, 7);
  assert.deepEqual([s.is, s.conflicts, s.missing, s.mergedAs, colours(s)], ['open', true, BLOCKED, null, ['Build running', 'unit green']]);
  answers[`GET ${H}/_apis/policy/evaluations`] = 404; // a server of some years ago
  answers[`GET ${R}/pullrequests/7`] = pr({ mergeStatus: 'succeeded', reviewers: [{ vote: -5 }] });
  s = await requests.state(t, 7);
  assert.deepEqual([s.conflicts, s.missing], [false, CHANGES_ASKED]);
  answers[`GET ${R}/pullrequests/7`] = pr({ status: 'completed' });
  s = await requests.state(t, 7);
  assert.deepEqual([s.is, s.mergedAs], ['merged', MERGED]);
  answers[`GET ${R}/pullrequests`] = { value: [pr({ pullRequestId: 9 }), pr({ pullRequestId: 3, forkSource: { repository: {} } })] };
  assert.deepEqual((await requests.others(t, { base: 'main' })).map((o) => [o.number, o.branch, o.here]).sort(), [[3, 'work', false], [9, 'work', true]]);
  answers[`PATCH ${R}/pullrequests/7`] = {};
  await requests.merge(t, 7, { sha: SHA });
  const { body } = sent(`PATCH ${R}/pullrequests/7`)[0];
  assert.deepEqual([body.status, body.lastMergeSourceCommit.commitId], ['completed', SHA]);
});

test('Bitbucket, in the cloud and on a server of the company', async () => {
  start();
  const R = '/2.0/repositories/acme/shop', t = on('bitbucket', 'acme/shop'), cloud = KINDS.bitbucket.requests;
  const pr = (more = {}) => ({ id: 7, title: 'T', state: 'OPEN', source: { branch: { name: 'work' }, commit: { hash: SHA.slice(0, 12) }, repository: { full_name: 'acme/shop' } }, destination: { branch: { name: 'main' } }, participants: [], ...more });
  answers[`GET ${R}/pullrequests/7`] = pr({ participants: [{ state: 'changes_requested' }] });
  answers[`GET ${R}/pullrequests/7/statuses`] = { values: [{ name: 'unit', state: 'INPROGRESS' }, { key: 'k', state: 'STOPPED' }] };
  let s = await cloud.state(t, 7);
  assert.deepEqual([s.is, s.conflicts, s.missing, colours(s)], ['open', null, CHANGES_ASKED, ['k red', 'unit running']]);
  answers[`GET ${R}/pullrequests/7`] = pr({ state: 'MERGED', merge_commit: { hash: MERGED.slice(0, 12) } });
  s = await cloud.state(t, 7);
  assert.deepEqual([s.is, s.mergedAs], ['merged', MERGED.slice(0, 12)]);
  answers[`GET ${R}/pullrequests`] = { values: [pr({ id: 3 }), pr({ id: 4, destination: { branch: { name: 'other' } } })] };
  assert.deepEqual((await cloud.others(t, { base: 'main' })).map((o) => [o.number, o.here]), [[3, true]]);
  answers[`GET ${R}/pullrequests/3/diffstat`] = { values: [{ new: { path: 'a.js' }, old: { path: 'a.js' } }, { new: null, old: { path: 'b.js' } }] };
  assert.deepEqual(await cloud.files(t, 3), ['a.js', 'b.js']);

  const D = '/rest/api/1.0/projects/SHOP/repos/web', dc = on('bitbucketServer', 'SHOP/web'), server = KINDS.bitbucketServer.requests;
  const ours = { slug: 'web', project: { key: 'SHOP' } };
  const pull = (more = {}) => ({ id: 7, version: 4, title: 'T', state: 'OPEN', fromRef: { id: 'refs/heads/work', displayId: 'work', latestCommit: SHA, repository: ours }, toRef: { id: 'refs/heads/main', repository: ours }, reviewers: [], ...more });
  answers[`GET ${D}/pull-requests/7`] = pull();
  answers[`GET ${D}/pull-requests/7/merge`] = { conflicted: true, vetoes: [{ summaryMessage: 'x' }] };
  answers[`GET /rest/build-status/1.0/commits/${SHA}`] = { values: [{ name: 'unit', state: 'SUCCESSFUL' }] };
  s = await server.state(dc, 7);
  assert.deepEqual([s.is, s.conflicts, s.missing, s.version, colours(s)], ['open', true, BLOCKED, 4, ['unit green']]);
  answers[`POST ${D}/pull-requests/7/merge`] = {};
  await server.merge(dc, 7, { sha: SHA, version: 4 });
  assert.equal(sent(`POST ${D}/pull-requests/7/merge`)[0].query.get('version'), '4');
});

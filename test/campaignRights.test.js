import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
await import('../src/deploy/dora.js');
const { closeProjectDb, db, openProjectDb } = await import('../src/db.js');
const { projectDbPath, resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { doPart } = await import('../src/iteration/campaignPart.js');
const { askUndo, listCampaigns, tryAgain } = await import('../src/platform/campaigns.js');
const { campaignRow, changeCampaign, changePart, partsOf, partState, writeCampaign } = await import('../src/platform/campaignsDb.js');
const { createProject } = await import('../src/platform/projects.js');
const { can, closeProject, createRole, grantRole } = await import('../src/platform/rbac.js');
const users = await import('../src/platform/users.js');

/** Who may do what in a campaign, and what each person reads of it. */
const repo = path.join(tempDir('campaign-rights'), 'repo');
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const person = (name, role = 'user') => users.createUser({ email: `${name}@example.test`, name, password: randomBytes(12).toString('hex'), role });
const p = {};
let boss;
before(() => {
  fs.mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  boss = person('boss', 'admin');
  for (const name of ['Shop', 'Secret']) p[name] = createProject({ name, codePath: name === 'Shop' ? repo : tempDir('campaign-secret') });
  closeProject(p.Secret.id, boss, true);
  setActiveProjectConfig(resolveProjectConfig(p.Shop));
  openProjectDb(projectDbPath(p.Shop.id));
});
after(() => closeProjectDb());
const campaign = (over = {}) => writeCampaign({ title: 'The new name', description: '', together: false, inTurn: true, priority: 80, by: boss.id, parts: [{ projectId: p.Secret.id, text: '' }, { projectId: p.Shop.id, text: '' }], ...over });
const shown = (user, id) => listCampaigns(user).campaigns.find((c) => c.id === id);

test('who may not look at a project does not read its name in what went wrong', () => {
  const ann = person('ann');
  const id = campaign();
  const [secret, shop] = partsOf(id);
  changePart(secret.id, { status: 'failed', reason: 'It broke.' });
  changePart(shop.id, { status: 'stopped', reason: 'It comes after one that failed.' });
  changeCampaign(id, { reason: JSON.stringify([{ project: p.Secret.id, text: 'it is not ready.' }, { project: p.Shop.id, text: 'left behind', stuck: true }]) });
  const hers = shown(ann, id);
  assert.doesNotMatch(JSON.stringify(hers), /Secret|not ready/);
  assert.deepEqual([hers.hidden, hers.parts[0].reason], [1, 'It comes after one that failed.']);
  assert.equal(hers.reason, 'In a project you may not see, something went wrong. · Shop: It went out and could not be taken back. · Shop: left behind');
  const his = shown(boss, id);
  assert.equal(his.parts[1].reason, 'It comes after Secret, which failed.');
  assert.match(his.reason, /^Secret: it is not ready\./);
  tryAgain(boss, id);
  assert.deepEqual(partsOf(id).map((x) => x.status), ['waiting', 'waiting'], 'the one that was stopped goes on too');
});

test('what is partly on the main branch comes off it only with the right to release', async () => {
  const commit = (text) => { fs.writeFileSync(path.join(repo, 'a.txt'), text); git('add', '-A'); git('commit', '-qm', text); return git('rev-parse', 'HEAD'); };
  commit('first');
  const out = commit('released');
  const deployment = Number(db.prepare("INSERT INTO deployments (ts) VALUES (0)").run().lastInsertRowid);
  const feature = Number(db.prepare("INSERT INTO features (title, status, source, created_at, updated_at) VALUES ('The new name', 'done', 'campaign', 0, 0)").run().lastInsertRowid);
  for (const sha of [out, 'f'.repeat(40)]) {
    const run = Number(db.prepare("INSERT INTO iterations (status, started_at, commit_sha) VALUES ('committed', 0, ?)").run(sha).lastInsertRowid);
    db.prepare("INSERT INTO tasks (iteration_id, feature_id, kind, title, status) VALUES (?, ?, 'feature', 't', 'done')").run(run, feature);
    if (sha === out) db.prepare('INSERT INTO deployment_commits (deployment_id, sha, iteration_id, authored_at) VALUES (?, ?, ?, 0)').run(deployment, sha, run);
  }
  assert.deepEqual([partState(db, feature).status, partState(db, feature).onMain], ['landed', true]);

  const undoes = person('undoes');
  grantRole(p.Shop.id, undoes.id, createRole({ name: 'Undoes', capabilities: ['deploy.revert', 'code.read'] }, 'test').id, 'test');
  assert.deepEqual([can(p.Shop.id, undoes, 'deploy.revert'), can(p.Shop.id, undoes, 'deploy.promote')], [true, false]);
  const id = campaign({ parts: [{ projectId: p.Shop.id, text: '' }] });
  changePart(partsOf(id)[0].id, { status: 'done', feature_id: feature });
  assert.throws(() => askUndo(undoes, id), (e) => e.status === 403 && /right to release/.test(e.message));
  assert.equal(campaignRow(id).status, 'open');
  const r = await doPart('undo', { featureId: feature, campaignId: id, by: undoes.email, asPersonId: undoes.id });
  assert.match(r.reason, /right to release/);
  assert.equal(git('rev-parse', 'main'), out);
});

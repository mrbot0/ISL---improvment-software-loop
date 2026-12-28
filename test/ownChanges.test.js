import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { openProjectDb, db } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { createProject } = await import('../src/platform/projects.js');
const { grantRole } = await import('../src/platform/rbac.js');
const { listAudit } = await import('../src/platform/platformDb.js');
const users = await import('../src/platform/users.js');
const { decideReview, ownHold } = await import('../src/core/reviewQueue.js');
const { dutyFor } = await import('../src/platform/reviewDuty.js');
const { TOPICS } = await import('../src/core/controlFacts.js');

/** Who starts a change does not decide on it, as long as there is somebody else who could. */
let ann;
let project;
const person = (email, role = 'user') => users.createUser({ email, name: email.split('@')[0], password: randomBytes(12).toString('hex'), role });
const change = (by) => Number(db.prepare("INSERT INTO review_queue (agent, title, commit_sha, risk, decision, reasons, status, created_at, authored_by) VALUES ('tests', 'A change', 'abc', 'medium', 'review', '[]', 'pending', ?, ?)").run(Date.now(), by).lastInsertRowid);
const row = (id) => db.prepare('SELECT * FROM review_queue WHERE id = ?').get(id);
before(() => {
  project = createProject({ name: 'Shop', codePath: tempDir('own') });
  setActiveProjectConfig(resolveProjectConfig(project));
  openProjectDb(path.join(tempDir('own-db'), 'project.db'));
  ann = person('ann@example.test');
  grantRole(project.id, ann.id, 'approver', 'test');
});

test('who works alone decides on their own change, and the record says so', () => {
  const id = change('Ann@example.test');
  assert.equal(ownHold(row(id), ann.email), null);
  assert.equal(dutyFor([{ id, authoredBy: 'ann@example.test', status: 'pending' }], ann).items[0].alone, true);
  assert.equal(decideReview(id, 'approve', ann.email).status, 'approved');
  assert.equal(JSON.parse(listAudit(5).find((e) => e.action === 'review.approved').detail).alone, true);
  const facts = () => TOPICS.duties({ from: 0, to: Date.now() + 1000 }).map((f) => `${f.ok} ${f.text}`);
  assert.match(facts()[0], /^false Changes approved by the same person who started them, with nobody else who could: 1$/);
});

test('as soon as somebody else could decide, it is not theirs any more, neither to approve nor to release', () => {
  const bob = person('bob@example.test');
  grantRole(project.id, bob.id, 'approver', 'test');
  const id = change(ann.email);
  assert.throws(() => decideReview(id, 'approve', ann.email), { name: 'SodViolation' });
  assert.match(ownHold(row(id), ann.email), /somebody else/);
  assert.equal(ownHold(row(id), bob.email), null);
  assert.equal(decideReview(id, 'approve', bob.email).status, 'approved');
  assert.equal(ownHold(row(id), ann.email), null, 'approved by somebody else, anybody may release it');
});

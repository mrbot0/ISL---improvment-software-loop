import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { bus } from '../src/bus.js';
import { DATA_DIR, WORK_BRANCH, resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { closeProjectDb, db, initCoreSchema, openProjectDb } from '../src/db.js';
import { addPractice } from '../src/bestpractices/bestPracticesDb.js';
import {
  announceCriticalVulnerabilities, getProtectedPaths, getQualityGates, operatorRulesBrief, protectedPathsSaved,
  protectedViolations, setProtectedPaths, setQualityGates,
} from '../src/core/governance.js';
import { budgetState, setBudget } from '../src/core/costMeter.js';
import { setPolicy, validatePolicy } from '../src/core/policy.js';
import { classifyChange, decideReview, enqueueReview, listReviewQueue, reviewRowOf } from '../src/core/reviewQueue.js';
import { plan as releasePlan, runAutoPromote } from '../src/deploy/autoPromote.js';
import { allowLookup, scanDependencies } from '../src/deploy/depScan.js';
import { startIteration, updateIteration } from '../src/db_iteration.js';
import { makeImplementerTools } from '../src/iteration/sandboxTools.js';
import { deployStatus, promoteToMain, vulnerabilityHold } from '../src/iteration/promote.js';
import { audit, listAudit, pdb, verifyAuditChain } from '../src/platform/platformDb.js';
import { mountGovernanceRoutes } from '../src/platform/routes/governanceRoutes.js';
import { openDatabase } from '../src/sqlite.js';
import { tempDir } from './tempDir.js';

/** The rules an operator saves, one by one: who applies them and what they say. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-rules-'));
const repo = path.join(dir, 'repo');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); fs.writeFileSync(path.join(repo, file), text); };
fs.mkdirSync(repo);
git('init', '-q', '-b', 'main');
for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', k, v);
write('src/a.txt', 'one\n');
git('add', '-A');
git('commit', '-qm', 'first');
const own = resolveProjectConfig({ id: 'rules', codePath: repo, baseBranch: 'main' });
setActiveProjectConfig({ ...own, productDirs: ['src'], productWriteGlobs: ['src/**'] });
openProjectDb(path.join(dir, 'project.db'));
initCoreSchema();

const app = express();
app.use(express.json());
const wrap = (fn) => (req, res) => { try { fn(req, res); } catch (e) { res.status(e.status ?? 400).json({ error: e.message }); } };
mountGovernanceRoutes(app, { wrap });
const server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
server.keepAliveTimeout = 0; // the git commands below block this process for seconds, and an idle connection would be cut
await new Promise((r) => { server.once('listening', r); });
const call = async (url, body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/governance/${url}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

after(() => {
  server.closeAllConnections();
  server.close();
  closeProjectDb();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});
beforeEach(() => db.exec('DELETE FROM settings; DELETE FROM review_queue; DELETE FROM iterations; DELETE FROM memory;'));

let commit = 0;
const queued = (extra = {}) => {
  const commitSha = extra.commitSha || `c${++commit}`.padEnd(40, '0');
  enqueueReview({ iterationId: 900 + commit, agent: 'quality', title: 'A change', blast: { risk: 'low' }, filesChanged: 1, additions: 2, commitSha, ...extra });
  return listReviewQueue()[0];
};
const rule = (then, more = {}) => setPolicy({ version: 1, enabled: true, rules: [{ id: 'r1', when: { agents: ['quality'] }, then, reason: 'ask the owners', ...more }] }, 't');

/* ------------------------------------------------------------ gates and protected paths */

test('junk cannot become a gate', () => {
  setQualityGates({ minScore: 900, maxRisk: 'none' });
  assert.deepEqual([getQualityGates().minScore, getQualityGates().maxRisk], [100, 'medium']);
  setQualityGates({ minScore: '' });
  assert.equal(getQualityGates().minScore, 60);
});

test('a change riskier than the gate allows goes to a person, and the reason names the gate', () => {
  setQualityGates({ maxRisk: 'low' });
  const item = queued({ blast: { risk: 'medium' } });
  assert.equal(item.status, 'pending');
  assert.ok(item.reasons.includes('quality gate maxRisk = low: this change is medium risk'), item.reasons.join('; '));
});

test('a rule covers what it says: the root, folders, any case, and nothing beside them', () => {
  assert.equal(protectedPathsSaved(), false);
  assert.deepEqual(protectedViolations(['migrations/1.sql', 'app/migrations/2.sql', 'src/a.js', 'license']).map((v) => v.file), ['migrations/1.sql', 'app/migrations/2.sql', 'license']);
  setProtectedPaths(['**/ledger.py', 'payments', './infra/', '']);
  const hit = protectedViolations(['ledger.py', 'x/Ledger.py', 'payments/a/b.go', 'infra/main.tf', 'payments2/a.go', 'src\\ledger.py']);
  assert.deepEqual(hit.map((v) => v.file), ['ledger.py', 'x/Ledger.py', 'payments/a/b.go', 'infra/main.tf', 'src/ledger.py']);
  assert.match(operatorRulesBrief(), /payments/);
  assert.equal(protectedPathsSaved(), true);
  setProtectedPaths(null);
  assert.equal(protectedPathsSaved(), false);
  assert.ok(getProtectedPaths().includes('**/migrations/**'));
  assert.equal(operatorRulesBrief(), '', 'the built-in list does not stop anybody from planning');
});

test('the tools of an agent refuse a protected file, and say what to do instead', async () => {
  const { handlers } = makeImplementerTools(repo);
  setProtectedPaths(['src/pay/**']);
  await assert.rejects(async () => handlers.write_file({ path: 'src/pay/rates.txt', content: 'x' }), /protected by the operator \(rule src\/pay\/\*\*\).*finish\(\)/s);
  assert.equal(fs.existsSync(path.join(repo, 'src/pay')), false);
  setProtectedPaths(null);
  await handlers.write_file({ path: 'src/migrations/1.sql', content: 'select 1;' });
  assert.ok(fs.existsSync(path.join(repo, 'src/migrations/1.sql')), 'the built-in list lets the agent write a migration');
  fs.rmSync(path.join(repo, 'src/migrations'), { recursive: true });
});

test('a lock file of any package manager is never written by an agent, wherever it is', () => {
  setProtectedPaths(null);
  const files = ['package-lock.json', 'web/pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'api/go.sum', 'Cargo.lock', 'app/poetry.lock', 'x/packages.lock.json', 'npm-shrinkwrap.json', 'ios/Package.resolved', 'gradle.lockfile'];
  assert.deepEqual(protectedViolations(files).map((v) => v.file), files);
  assert.deepEqual(protectedViolations(['package.json', 'src/lock.js', 'src/block-list.json', 'go.mod']), []);
});

test('the page can tell the saved list from the built-in one, and go back to it', async () => {
  assert.equal((await call('protected')).body.saved, false);
  assert.equal((await call('protected', { paths: ['a/**'] })).body.saved, true);
  assert.equal((await call('protected/check', { files: ['a/b'] })).body.saved, true);
  assert.equal((await call('protected', {})).status, 400);
  assert.equal((await call('protected', { paths: null })).body.saved, false);
  assert.ok(listAudit(10).some((a) => a.action === 'governance.protected_paths_changed'));
});

/* ------------------------------------------------------------ reviews and policy */

test('several approvals come from different people, and one rejection ends it', () => {
  rule('review', { approvals: 2 });
  let item = queued();
  assert.deepEqual([item.approvals.required, item.approvals.missing], [2, 2]);
  item = decideReview(item.id, 'approve', 'Ann@example.com');
  assert.deepEqual([item.status, item.approvals.missing], ['pending', 1]);
  assert.throws(() => decideReview(item.id, 'approve', 'ann@example.com '), (e) => e.name === 'SodViolation' && /already approved/.test(e.reason));
  item = decideReview(item.id, 'approve', 'bob@example.com');
  assert.deepEqual([item.status, item.approvals.missing, item.decidedBy], ['approved', 0, 'Ann@example.com, bob@example.com']);

  const second = queued();
  decideReview(second.id, 'approve', 'ann@example.com');
  assert.equal(decideReview(second.id, 'reject', 'ann@example.com').status, 'rejected');
  assert.ok(validatePolicy({ version: 1, rules: [{ id: 'x', when: { risk: ['low'] }, then: 'review', approvals: 0 }] }).some((e) => /approvals/.test(e)));
});

test('a row from before these columns still reads and still closes', () => {
  db.prepare("INSERT INTO review_queue (iteration_id, agent, title, commit_sha, risk, decision, reasons, status, created_at) VALUES (1, 'quality', 'Old', 'abc', 'low', 'review', '[]', 'pending', 1)").run();
  const [old] = listReviewQueue();
  assert.deepEqual([old.files, old.note, old.approvals.required], [null, null, 1]);
  assert.equal(decideReview(old.id, 'approve', 'ann@example.com').status, 'approved');
});

test('the note of a rejection is kept, shown and taught', () => {
  setPolicy({ version: 1, enabled: true, rules: [{ id: 'all', when: { agents: ['quality'] }, then: 'review' }] }, 't');
  const item = decideReview(queued().id, 'reject', 'ann@example.com', { note: '  Rounding belongs in the money module.  ' });
  assert.equal(item.note, 'Rounding belongs in the money module.');
  const lesson = db.prepare("SELECT content FROM memory WHERE source LIKE 'review:%'").get();
  assert.match(lesson.content, /said why: "Rounding belongs in the money module\."/);
  assert.equal(decideReview(queued().id, 'reject', 'ann@example.com').note, null);
});

test('a policy can be tried on the files of past changes', async () => {
  queued({ files: ['src/pay/a.txt'] });
  db.prepare("INSERT INTO review_queue (iteration_id, agent, title, commit_sha, risk, decision, reasons, status, created_at) VALUES (2, 'quality', 'Old', 'abd', 'low', 'auto', '[]', 'auto', 1)").run();
  const { body } = await call('policy/simulate', { policy: { version: 1, rules: [{ id: 'pay', when: { paths: ['src/pay/**'] }, then: 'deny' }] } });
  assert.deepEqual([body.byRule.pay, body.withoutFiles, body.pathRulesSimulatable], [1, 1, true]);
});

/* ------------------------------------------------------------ releases */

test('a denied change is released only by a person who says so, also when it was replayed on another branch', () => {
  rule('deny');
  git('checkout', '-qb', WORK_BRANCH);
  write('src/a.txt', 'two\n');
  git('commit', '-qam', '[ai-iter#41] second');
  git('checkout', '-q', 'main');
  const sha = git('rev-parse', WORK_BRANCH);
  const item = queued({ iterationId: 41, commitSha: sha });
  decideReview(item.id, 'approve', 'ann@example.com');
  assert.equal(reviewRowOf('f'.repeat(40), '[ai-iter#41] second').id, item.id);

  const p = releasePlan();
  assert.equal(p.upTo, null);
  assert.match(p.blockedBy.reason, /denied by policy rule r1 \(ask the owners\)/);
  assert.equal(runAutoPromote({ force: true }).promoted, false);
  assert.throws(() => promoteToMain(), (e) => e.status === 409 && /denied by policy rule r1.*override/.test(e.message));
  assert.equal(git('rev-parse', 'main') === sha, false);
  assert.equal(deployStatus({ fresh: true }).overrideNeeded.length, 1);

  promoteToMain(null, { override: true, by: 'ann@example.com' });
  assert.equal(git('rev-parse', 'main'), sha);
  const entry = listAudit(20).find((a) => a.action === 'deploy.override');
  assert.equal(entry.actor, 'ann@example.com');
  assert.match(entry.detail, /denied by policy rule r1/);
});

test('the vulnerability gate holds a release until the dependencies were looked at', () => {
  git('checkout', '-q', WORK_BRANCH);
  write('src/a.txt', 'three\n');
  git('commit', '-qam', '[ai-iter#42] third');
  git('checkout', '-q', 'main');
  setQualityGates({ blockOnHighCve: true });
  assert.throws(() => promoteToMain(), (e) => e.status === 409 && /quality gate blockOnHighCve = on: the dependencies have not been scanned/.test(e.message));
  assert.match(releasePlan().blockedBy.reason, /blockOnHighCve/);
  setQualityGates({ blockOnHighCve: false });
  promoteToMain();
  assert.equal(git('rev-parse', 'main'), git('rev-parse', WORK_BRANCH));
});

test('the vulnerability gate does not take for clean what it could not check', async () => {
  const dir = tempDir('unchecked');
  const scan = async (file, text, more = {}) => {
    for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f));
    fs.writeFileSync(path.join(dir, file), text);
    await scanDependencies({ root: dir, auditNpm: async () => null, ask: async (sets) => sets.map(() => []), ...more });
    return vulnerabilityHold();
  };
  setQualityGates({ blockOnHighCve: true });
  assert.match(await scan('requirements.txt', 'flask==2.0.0\n'), /could not be checked \(\.: PyPI\)/, 'nobody agreed to look it up');
  allowLookup(true);
  assert.equal(await scan('requirements.txt', 'flask==2.0.0\n'), null);
  assert.match(await scan('requirements.txt', 'flask==2.0.0\ndjango>=3\n'), /could not be checked/, 'which django?');
  assert.match(await scan('requirements.txt', 'flask==2.0.0\n', { ask: async () => { throw new Error('offline'); } }), /could not be checked/);
  assert.match(await scan('requirements.txt', 'flask==2.0.0\n', { ask: async (sets) => sets.map(() => [{ name: 'flask', severity: 'unrated' }]) }), /how serious some vulnerabilities are \(1\)/);
  assert.match(await scan('requirements.txt', 'flask==2.0.0\ngit+https://example.com/x.git\n'), /could not be checked/, 'a package from an address');
  assert.match(await scan('Pipfile.lock', '{ broken'), /could not be checked \(\.: PyPI\)/, 'a list nobody can read');
  assert.match(await scan('package.json', '{"dependencies":{"react":"^18"}}'), /could not be checked \(\.: npm\)/, 'no lock file');
  allowLookup(false);
  setQualityGates({ blockOnHighCve: false });
  assert.equal(vulnerabilityHold(), null);
});

test('what a plan removes on purpose always waits for a person', () => {
  const cls = classifyChange({ agent: 'implementer', plannedBreaking: ['src/fees.js#fee'] });
  assert.deepEqual([cls.decision, cls.risk], ['review', 'high']);
  assert.ok(cls.reasons.includes('the plan removes public items on purpose (src/fees.js#fee)'));
});

test('a change to a built-in protected path is never released by itself', () => {
  git('checkout', '-q', WORK_BRANCH);
  write('src/migrations/1.sql', 'select 1;\n');
  git('add', '-A');
  git('commit', '-qm', '[ai-iter#43] fourth');
  git('checkout', '-q', 'main');
  const item = queued({ iterationId: 43, commitSha: git('rev-parse', WORK_BRANCH), files: ['src/migrations/1.sql'] });
  assert.equal(item.status, 'pending');
  decideReview(item.id, 'approve', 'ann@example.com');
  assert.match(releasePlan().blockedBy.reason, /protected path \(\*\*\/migrations\/\*\*\).*a person has to release it/);
  promoteToMain();
  assert.equal(git('rev-parse', 'main'), git('rev-parse', WORK_BRANCH), 'a person releases it with no override');
});

/* ------------------------------------------------------------ the rest */

test('critical vulnerabilities are announced, and only those', () => {
  const seen = [];
  const listen = (e) => { if (e.type === 'cve.critical') seen.push(e); };
  bus.on('event', listen);
  assert.equal(announceCriticalVulnerabilities({ projects: [], totals: { critical: 0, high: 4 }, scannedAt: 1 }), false);
  announceCriticalVulnerabilities({ projects: [{ top: [{ name: 'left', severity: 'critical' }, { name: 'right', severity: 'high' }] }], totals: { critical: 1 }, scannedAt: 1 });
  bus.off('event', listen);
  assert.deepEqual(seen.map((e) => [e.critical, e.packages]), [[1, ['left']]]);
});

test('a practice that exists already is a conflict, not a silent yes', () => {
  addPractice({ language: 'cobol', category: 'style', title: 'Name the paragraphs', rule: 'x' });
  assert.throws(() => addPractice({ language: 'cobol', category: 'style', title: 'Name the paragraphs', rule: 'y' }), (e) => e.status === 409);
});

test('the cost of a landed change counts the changes of the same period, and the warning promises nothing', async () => {
  const now = Date.now();
  const use = pdb.prepare('INSERT INTO model_usage (ts, project_id, purpose, provider, model, prompt_tokens, eval_tokens, ms) VALUES (?,?,?,?,?,?,?,?)');
  use.run(now, 'rules', 'plan', 'x', 'm', 600, 400, 1);
  const day = 86400_000;
  for (const at of [now, now, now - 40 * day]) {
    const id = startIteration('test', 'base', null);
    updateIteration(id, { status: 'committed', finishedAt: at });
  }
  const { body } = await call('cost');
  assert.deepEqual([body.efficiency.landedChanges, body.efficiency.tokensPerLandedChange], [2, 500]);
  setBudget({ softTokens: 10, hardTokens: null }, 't');
  assert.match(budgetState().reason, /runs go on/);
  assert.doesNotMatch(budgetState().reason, /cheaper/);
  setBudget({ softTokens: null, hardTokens: null }, 't');
});

/** The rows a file of the archive holds: lines, or a database where the databases are encrypted. */
const linesOf = (file) => {
  if (!file.endsWith('.db')) return fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const d = openDatabase(file, { readOnly: true });
  try { return d.prepare('SELECT record FROM records ORDER BY n').all().map((r) => JSON.parse(r.record)); } finally { d.close(); }
};
const closed = !!process.env.ISL_DATABASE_KEY;

test('sealing the record keeps the old rows in a file, and says where', async () => {
  audit('one', { actor: 'ann@example.com', detail: { n: 1 } });
  audit('two');
  const before = listAudit(1000);
  const { body } = await call('audit/seal', {});
  assert.equal(body.sealed, true);
  assert.equal(path.dirname(body.file), path.join(DATA_DIR, 'archive'));
  assert.equal(path.basename(body.file), `audit-${before.at(-1).id}-${before[0].id}.jsonl${closed ? '.db' : ''}`);
  const kept = linesOf(body.file);
  assert.equal(kept.length, body.archived);
  assert.deepEqual(kept.at(-1), { ...before[0] });
  assert.equal(verifyAuditChain().ok, true);
  assert.match(listAudit(1)[0].detail, /rows kept in audit-/);

  const files = fs.readdirSync(path.join(DATA_DIR, 'archive')).length;
  const none = await call('egress/seal', {});
  assert.equal(none.body.sealed, false);
  assert.equal(fs.readdirSync(path.join(DATA_DIR, 'archive')).length, files, 'nothing sealed, nothing written');
});

test('a record that does not verify is not sealed and leaves no file', async () => {
  audit('three');
  audit('four');
  pdb.prepare("UPDATE audit SET actor = 'somebody else' WHERE action = 'three'").run();
  const files = fs.readdirSync(path.join(DATA_DIR, 'archive')).length;
  const { body } = await call('audit/seal', {});
  assert.equal(body.sealed, false);
  assert.equal(fs.readdirSync(path.join(DATA_DIR, 'archive')).length, files);
  assert.ok(listAudit(10).some((a) => a.action === 'three'));
});

test('sealing deletes nothing when the copy cannot be written, or is written short', async (t) => {
  audit('five');
  pdb.exec("DELETE FROM audit WHERE action = 'three'"); // the row the test above altered
  pdb.exec('DELETE FROM audit');
  audit('six');
  audit('seven');
  const files = () => fs.readdirSync(path.join(DATA_DIR, 'archive')).length;
  const had = files();
  const full = t.mock.method(fs, closed ? 'renameSync' : 'fsyncSync', () => { throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); });
  const failed = await call('audit/seal', {});
  full.mock.restore();
  assert.match(failed.body.error, /no space left/);
  assert.equal(files(), had, 'no half file is left');
  assert.deepEqual(listAudit(10).map((a) => a.action), ['seven', 'six']);

  if (closed) return; // SQLite writes that file, and notices by itself
  // A disk that is nearly full may take a part of what it is given and say so only in the answer.
  const { writeSync } = fs;
  const short = t.mock.method(fs, 'writeSync', (fd, text) => writeSync(fd, String(text).slice(0, 10)));
  const { body } = await call('audit/seal', {});
  short.mock.restore();
  assert.equal(body.sealed, true);
  assert.equal(fs.readFileSync(body.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).length, 2);
});

test('sealing up to something that is not a row seals nothing', async () => {
  audit('eight');
  for (const upToId of ['abc', 0, -1, 1.5]) assert.equal((await call('audit/seal', { upToId })).status, 400, String(upToId));
  assert.equal(listAudit(1)[0].action, 'eight');
});

test('an approval rule about files reads a path as the protected paths do', () => {
  for (const paths of [['src/Pay/'], ['src\\pay\\**'], ['./src/pay'], 'src/pay/**']) {
    rule('deny', { when: { paths } });
    assert.match(queued({ files: ['src/Pay/rates.js'] }).manualRelease || '', /denied by policy rule r1/, JSON.stringify(paths));
    assert.equal(queued({ files: ['src/payments.js'] }).manualRelease, null);
  }
});

test('what a person refused does not go out, until it goes out together with what undoes it', () => {
  git('checkout', '-q', '-B', WORK_BRANCH, 'main');
  write('src/no.txt', 'x\n');
  git('add', '-A');
  git('commit', '-qm', '[ai-iter#78] refused');
  const sha = git('rev-parse', 'HEAD');
  git('revert', '--no-edit', sha);
  const back = git('rev-parse', 'HEAD');
  git('revert', '--no-edit', back);
  git('checkout', '-q', 'main');
  db.prepare("INSERT INTO iterations (id, status, started_at, commit_sha) VALUES (78, 'committed', 1, ?)").run(sha);
  decideReview(queued({ iterationId: 78, commitSha: sha, files: ['src/no.txt'] }).id, 'reject', 'ann@example.com');
  const refused = (e) => e.status === 409 && /is rejected by ann@example.com/.test(e.message);
  assert.throws(() => promoteToMain(sha, { from: WORK_BRANCH, by: 'bob@example.com' }), refused);
  assert.throws(() => promoteToMain(back, { from: WORK_BRANCH }), refused, 'a commit says it undoes it, and ISL did not do that');
  db.prepare('UPDATE iterations SET rolled_back = 1 WHERE id = 78').run();
  assert.throws(() => promoteToMain(sha, { from: WORK_BRANCH }), refused, 'what undoes it stays behind');
  assert.throws(() => promoteToMain(WORK_BRANCH, { from: WORK_BRANCH }), refused, 'it was brought back');
  assert.equal(promoteToMain(back, { from: WORK_BRANCH }).ok, true);
});

test('a rule that asks two people to approve is not passed by one person who releases', () => {
  git('checkout', '-q', '-B', WORK_BRANCH, 'main');
  write('src/two.txt', 'x\n');
  git('add', '-A');
  git('commit', '-qm', '[ai-iter#77] two people');
  const sha = git('rev-parse', 'HEAD');
  git('checkout', '-q', 'main');
  rule('review', { approvals: 2 });
  const { id } = queued({ iterationId: 77, commitSha: sha, files: ['src/two.txt'] });
  assert.throws(() => promoteToMain(sha, { from: WORK_BRANCH }), (e) => e.status === 409 && /2 approvals/.test(e.message));
  decideReview(id, 'approve', 'ann@example.com');
  assert.throws(() => promoteToMain(sha, { from: WORK_BRANCH }), /1 of the 2 approvals/);
  decideReview(id, 'approve', 'bob@example.com');
  assert.equal(promoteToMain(sha, { from: WORK_BRANCH }).ok, true);
});

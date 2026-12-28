import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { db, openProjectDb, closeProjectDb } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { createProject } = await import('../src/platform/projects.js');
const signing = await import('../src/core/signing.js');
const { signHead } = await import('../src/sandbox/signHead.js');
const { attestChange, attestRelease, countAttestations, getAttestation, listAttestations, verifyAttestation } = await import('../src/core/attestation.js');
const { buildEvidencePack, digestOf, renderEvidenceHtml, verifyEvidencePack } = await import('../src/core/evidencePack.js');
const { listAudit, getPlatformSetting } = await import('../src/platform/platformDb.js');

/** The name of ISL on what it does: a change, a pack of evidence, a commit; and what happens when somebody touches them. */
const repo = tempDir('signed-repo');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
git('init', '-q', '-b', 'main'); git('config', 'user.name', 'T'); git('config', 'user.email', 't@example.test'); git('config', 'commit.gpgsign', 'false');
fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n'); git('add', '.'); git('commit', '-qm', 'first');
setActiveProjectConfig(resolveProjectConfig(createProject({ name: 'Shop', codePath: repo })));
openProjectDb(path.join(tempDir('signing-db'), 'project.db'));
after(closeProjectDb);

const landed = (sha) => Number(db.prepare("INSERT INTO iterations (status, trigger, plan_title, base_commit, commit_sha, started_at, diff) VALUES ('committed', 'loop', 'Round the price', ?, ?, ?, 'x')").run('a'.repeat(40), sha, Date.now() - 1000).lastInsertRowid);

test('an attestation says where a change comes from, and shows when it was touched', () => {
  const sha = 'b'.repeat(40);
  const id = landed(sha);
  db.prepare("INSERT INTO tasks (iteration_id, kind, title, status, started_at) VALUES (?, 'fix', 'Round the price', 'ok', 0)").run(id);
  attestChange(id, { commitSha: sha, diff: 'the diff', models: ['m:8b'], reviewer: 'r:8b', agents: { quality: 1 }, scores: { review: 90 }, total: 88 });
  const [row] = listAttestations();
  assert.deepEqual([row.kind, row.commitSha, row.title, row.iterationId], ['change', sha, 'Round the price', id]);
  const { body } = getAttestation(row.id);
  const s = JSON.parse(Buffer.from(body.payload, 'base64').toString());
  assert.equal(s.predicateType, 'https://slsa.dev/provenance/v1');
  assert.deepEqual([s.subject[0].name, s.subject[0].digest.gitCommit, s.predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit], ['Shop', sha, 'a'.repeat(40)]);
  assert.deepEqual(s.predicate.buildDefinition.internalParameters.models, ['m:8b']);
  assert.equal(s.predicate.runDetails.byproducts[0].digest.sha256, crypto.createHash('sha256').update('the diff').digest('hex'));
  assert.deepEqual([verifyAttestation(body).ok, verifyAttestation(body).title], [true, 'Round the price']);

  // Whoever has only the public key can check it, as the DSSE format says.
  const key = crypto.createPublicKey(signing.publicKeys()[0].pem);
  const payload = Buffer.from(body.payload, 'base64');
  const signedBytes = Buffer.concat([Buffer.from(`DSSEv1 ${body.payloadType.length} ${body.payloadType} ${payload.length} `), payload]);
  assert.ok(crypto.verify(null, signedBytes, key, Buffer.from(body.signatures[0].sig, 'base64')));

  const touched = { ...body, payload: Buffer.from(JSON.stringify({ ...s, subject: [{ name: 'Shop', digest: { gitCommit: 'c'.repeat(40) } }] })).toString('base64') };
  assert.match(verifyAttestation(touched).reason, /changed after it was signed/);
  assert.match(verifyAttestation({ ...body, signatures: [{ keyid: 'f'.repeat(16), sig: body.signatures[0].sig }] }).reason, /no key of this ISL/);
  for (const no of [null, {}, { payload: 1 }, { ...body, signatures: [] }, 'x']) assert.equal(verifyAttestation(no).ok, false, JSON.stringify(no));
});

test('a release says which commits it took, and how many have an attestation', () => {
  const [change] = listAttestations();
  attestRelease({ id: 7, from: 'a'.repeat(40), to: 'd'.repeat(40), branch: 'main', commits: [{ sha: change.commitSha, byIsl: true }, { sha: 'e'.repeat(40), byIsl: false }] });
  const s = JSON.parse(Buffer.from(getAttestation(listAttestations()[0].id).body.payload, 'base64'));
  assert.deepEqual(s.predicate.buildDefinition.internalParameters, { byIsl: 1, withAttestation: 1 });
  assert.equal(countAttestations(), 2);
});

test('the key changes, and what the old one signed stays good', () => {
  const { body } = getAttestation(listAttestations()[0].id);
  const before = signing.publicKeys()[0].id;
  const now = signing.changeKey('boss');
  assert.notEqual(now, before);
  assert.deepEqual(signing.publicKeys().map((k) => [k.id, k.current]), [[now, true], [before, false]]);
  assert.equal(verifyAttestation(body).keyId, before);
  assert.equal(listAudit(1)[0].action, 'signing.key_changed');
  const kept = JSON.stringify(getPlatformSetting('signing.keys'));
  assert.ok(!/PRIVATE|MC4CAQ/.test(kept), 'the private half is encrypted');
  assert.ok(!JSON.stringify(signing.publicKeys()).includes('private'));
});

test('an evidence pack is signed, and a key somebody put in it proves nothing', () => {
  const pack = JSON.parse(JSON.stringify(buildEvidencePack(landed('9'.repeat(40)))));
  assert.deepEqual([verifyEvidencePack(pack).ok, verifyEvidencePack(pack).signed], [true, true]);
  assert.match(renderEvidenceHtml(pack), new RegExp(pack.signature.keyId));
  const other = { ...pack, subject: { ...pack.subject, title: 'Something else' } };
  assert.equal(verifyEvidencePack(other).ok, false);
  other.digest = digestOf(other);
  assert.deepEqual([verifyEvidencePack(other).ok, verifyEvidencePack(other).signed], [true, false], 'the fingerprint can be made again, the signature cannot');
  const theirs = crypto.generateKeyPairSync('ed25519');
  other.signature = { ...pack.signature, keyId: '1'.repeat(16), signature: crypto.sign(null, Buffer.from(`ISL evidence pack ${other.digest}`), theirs.privateKey).toString('base64'), publicKey: theirs.publicKey.export({ format: 'pem', type: 'spki' }) };
  assert.deepEqual([verifyEvidencePack(other).signed, verifyEvidencePack(other).why], [false, 'no key of this ISL signed it']);
  const { signature, ...unsigned } = pack;
  assert.equal(verifyEvidencePack(unsigned).signed, false);
});

const hasSsh = spawnSync('ssh-keygen', ['-?']).error === undefined;
test('a commit is signed only when it is asked, in the way git reads', { skip: !hasSsh && 'ssh-keygen is not on this machine' }, () => {
  const commit = (text) => { fs.writeFileSync(path.join(repo, 'a.txt'), text); git('commit', '-qam', `say ${text}\n\nwith a second line`); return git('rev-parse', 'HEAD'); };
  const plain = commit('two');
  signHead(repo);
  assert.equal(git('rev-parse', 'HEAD'), plain, 'nobody asked');

  signing.setSignsCommits(true, 'boss');
  signHead(repo, plain);
  assert.equal(git('rev-parse', 'HEAD'), plain, 'nothing new was made: this commit is not of ISL');
  const third = commit('three');
  signHead(repo, plain);
  const signed = git('rev-parse', 'HEAD');
  assert.notEqual(signed, third);
  assert.equal(git('log', '-1', '--format=%s|%b|%P'), `say three|with a second line\n|${plain}`);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('fsck', '--strict', '--no-dangling'), '');

  const allowed = path.join(tempDir('signers'), 'allowed');
  fs.writeFileSync(allowed, `isl@example.test ${signing.publicKeys()[0].ssh}\n`);
  const check = (sha) => spawnSync('git', ['-c', 'gpg.format=ssh', '-c', `gpg.ssh.allowedSignersFile=${allowed.replace(/\\/g, '/')}`, 'verify-commit', sha], { cwd: repo, encoding: 'utf8' });
  assert.equal(check(signed).status, 0, check(signed).stderr);
  assert.match(check(signed).stderr, /Good "git" signature for isl@example\.test/);
  assert.notEqual(check(third).status, 0);
  signHead(repo);
  assert.equal(git('rev-parse', 'HEAD'), signed, 'one signature is enough');
  signing.setSignsCommits(false, 'boss');
});

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { db, openProjectDb, closeProjectDb } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { createProject } = await import('../src/platform/projects.js');
const { createUser } = await import('../src/platform/users.js');
const { setPasswordRules } = await import('../src/platform/passwordRules.js');
const { attestChange } = await import('../src/core/attestation.js');
const { TOPICS } = await import('../src/core/controlFacts.js');
const { FRAMEWORKS, controlsCsv, controlsHtml, controlsReport } = await import('../src/core/controlsReport.js');
const { verifyEvidencePack } = await import('../src/core/evidencePack.js');
const { sayIn } = await import('../src/connect/say.js');

/** What ISL can prove, control by control: it never says yes to what it did not see. */
setActiveProjectConfig(resolveProjectConfig(createProject({ name: '=Shop', codePath: tempDir('controls-code') })));
openProjectDb(path.join(tempDir('controls-db'), 'project.db'));
after(closeProjectDb);

const all = (r) => r.frameworks.flatMap((f) => f.controls.map((c) => ({ ...c, id: `${f.id} ${c.number}` })));
const one = (r, id) => all(r).find((c) => c.id === id);
const text = (c, start) => c.facts.find((f) => f.text.startsWith(start));
const landed = (when, security = 90) => Number(db.prepare("INSERT INTO iterations (status, plan_title, commit_sha, security_score, started_at, finished_at) VALUES ('committed', 'A SECRET TITLE', ?, ?, ?, ?)").run('a'.repeat(40), security, when, when).lastInsertRowid);

test('every topic can be read, and every control asks about topics that exist', () => {
  for (const { controls } of Object.values(FRAMEWORKS)) for (const [number, title, topics] of controls) { assert.ok(title.length > 5, number); for (const t of topics) assert.ok(t in TOPICS, t); }
  const r = controlsReport();
  const broken = all(r).flatMap((c) => c.facts).filter((f) => /could not be read/.test(f.text));
  assert.deepEqual(broken, []);
  assert.ok(all(r).filter((c) => !c.facts.length).every((c) => c.state === 'yours'), 'what nobody can see is never a yes');
  for (const f of r.frameworks) assert.equal(Object.values(f.counts).reduce((a, b) => a + b), f.controls.length);
});

test('a fact follows what is so, in the period that was asked', () => {
  const old = Date.now() - 200 * 86_400_000;
  landed(old);
  const id = landed(Date.now() - 1000, null);
  let r = controlsReport();
  assert.deepEqual([text(one(r, 'soc2 CC8.1'), 'Changes with a signed'), text(one(r, 'soc2 CC8.1'), 'Changes read')].map((f) => [f.ok, f.text.split(': ')[1]]), [[false, '0 of 1'], [false, '0 of 1']]);
  attestChange(id, { commitSha: 'a'.repeat(40) });
  r = controlsReport();
  assert.equal(text(one(r, 'soc2 CC8.1'), 'Changes with a signed').ok, true);
  assert.equal(text(one(controlsReport({ from: old - 1000 }), 'soc2 CC8.1'), 'Changes with a signed').text.split(': ')[1], '1 of 2');

  createUser({ email: 'one@example.test', name: 'One Person', password: 'a long one, 2026', role: 'admin', status: 'active' });
  setPasswordRules({ min: 14 });
  const signIn = one(controlsReport(), 'iso27001 A.8.5');
  assert.deepEqual([signIn.state, text(signIn, 'Shortest').ok, text(signIn, 'People who sign in').text], ['partly', true, 'People who sign in with a second factor: 0 of 1']);
  const closed = !!process.env.ISL_DATABASE_KEY;
  assert.deepEqual([one(r, 'iso27001 A.8.24').state, text(one(r, 'iso27001 A.8.24'), 'The databases of ISL').ok], closed ? ['met', true] : ['partly', false], 'whether the databases are encrypted, it says so');
});

test('the period has to make sense', () => {
  const now = Date.now();
  for (const p of [{ from: now, to: now - 1 }, { from: 1 }, { from: now + 1000 }]) assert.throws(() => controlsReport(p), /beginning before its end/, JSON.stringify(p));
  assert.ok(controlsReport({ from: 'x', to: null }));
});

test('it names no person and no change, is signed, and shows when it was touched', () => {
  const r = JSON.parse(JSON.stringify(controlsReport()));
  assert.ok(!/one@example|One Person|SECRET TITLE/.test(JSON.stringify(r)));
  assert.deepEqual([verifyEvidencePack(r).ok, verifyEvidencePack(r).signed], [true, true]);
  const kind = { ...r, kind: 'something else' };
  assert.equal(verifyEvidencePack(kind).ok, false);
  r.frameworks[0].controls[0].state = 'met '; assert.equal(verifyEvidencePack(r).ok, false);
});

test('as a page and as a table, in the language of who reads it', async () => {
  const r = controlsReport();
  const page = controlsHtml(r);
  assert.ok(!/<script|https?:\/\/|src=/.test(page), 'the page needs nothing else');
  assert.ok(page.includes(r.digest) && page.includes('A.8.32'));
  const say = await sayIn('it');
  const table = controlsCsv(r, say);
  assert.equal(table.split('\r\n').length - 2, all(r).length, 'one row for each control');
  assert.ok(table.startsWith('\ufeff"Norma","Controllo"'), table.slice(0, 60));
  const english = all(r).flatMap((c) => [c.title, ...c.facts.map((f) => f.text)]).filter((t) => say(t) === t);
  assert.deepEqual([...new Set(english)], [], 'every sentence has its Italian');
  assert.match(controlsHtml(r, say, 'it'), /<html lang="it">/);
});

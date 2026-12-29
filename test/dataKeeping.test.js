import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from '../src/config.js';
import { activateProject } from '../src/platform/activeProject.js';
import { db } from '../src/db.js';
import { PLATFORM_STEPS, PROJECT_STEPS, migrate, versionOf } from '../src/migrations.js';
import { backupIsDue, backupSettings, createBackup, deleteBackup, listBackups, requestRestore, setBackupSettings } from '../src/platform/backups.js';
import { keepHouse } from '../src/platform/housekeeping.js';
import { listLimit } from '../src/platform/limits.js';
import { appendEgress, listAudit, pdb, setPlatformSetting, verifyEgressChain } from '../src/platform/platformDb.js';
import { createProject } from '../src/platform/projects.js';
import { BACKUPS_DIR, applyPendingRestore, placeOf } from '../src/platform/restore.js';
import { cleanUp, retentionSettings, setRetentionSettings, storage } from '../src/platform/retention.js';
import { isSealed, unseal } from '../src/platform/secretBox.js';
import { createSession, createUser } from '../src/platform/users.js';
import { openDatabase } from '../src/sqlite.js';
import { tempDir } from './tempDir.js';

/** What ISL remembers: how it changes shape, how it is copied and put back, and what is thrown away. */
const DAY = 86_400_000;
const folder = tempDir('kept');
fs.writeFileSync(path.join(folder, 'package.json'), '{}');
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: folder });
const project = createProject({ name: 'Kept', codePath: folder });
await activateProject(project.id);

/* --------------------------------- migrations ------------------------------ */

const old = (sql) => { const d = new DatabaseSync(':memory:'); d.exec(sql); return d; };

test('an old database gets the new columns once, keeps its rows and closes what was open', () => {
  const d = old(`CREATE TABLE webhooks (id INTEGER PRIMARY KEY, url TEXT, events TEXT, secret TEXT); INSERT INTO webhooks (url, secret) VALUES ('https://a.test/key', 'k'), ('https://b.test/', NULL);
    CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT, agent TEXT); INSERT INTO tasks (title, agent) VALUES ('kept', 'docs');`);
  assert.equal(migrate(d, PROJECT_STEPS), PROJECT_STEPS.length);
  assert.deepEqual([versionOf(d), migrate(d, PROJECT_STEPS)], [PROJECT_STEPS.length, 0]);
  const t = d.prepare('SELECT * FROM tasks').get();
  assert.deepEqual([t.title, t.agent, t.wave], ['kept', 'docs', null]);
  const [a, b] = d.prepare('SELECT * FROM webhooks').all();
  assert.ok(isSealed(a.url) && isSealed(a.secret));
  assert.deepEqual([unseal(a.url), unseal(a.secret), b.secret], ['https://a.test/key', 'k', null]);
});

test('a connection made before a person could read the reports first: in Jira somebody does, elsewhere nothing changes', () => {
  const d = old("CREATE TABLE trackers (id INTEGER PRIMARY KEY, kind TEXT NOT NULL); INSERT INTO trackers (kind) VALUES ('jira'), ('github')");
  migrate(d, PROJECT_STEPS);
  assert.deepEqual(d.prepare('SELECT kind, ask FROM trackers ORDER BY id').all().map((r) => [r.kind, r.ask]), [['jira', 1], ['github', 0]]);
});

test('a step that fails leaves the database as it was, and says which', () => {
  const d = old('CREATE TABLE a (x)');
  const steps = [['first', (x) => x.exec('ALTER TABLE a ADD COLUMN y')], ['second', (x) => { x.exec('DROP TABLE a'); throw new Error('no space'); }]];
  assert.throws(() => migrate(d, steps, 'The test'), /The test could not be brought to version 2 \(second\): no space/);
  assert.equal(versionOf(d), 1);
  assert.equal(d.prepare('PRAGMA table_info(a)').all().length, 2);
});

test('a database of a newer version is refused, not written over', () => {
  const d = old('PRAGMA user_version = 99');
  assert.throws(() => migrate(d, PLATFORM_STEPS), /newer version/);
});

test('the databases of today are at the last step', () => {
  assert.deepEqual([versionOf(db), versionOf(pdb)], [PROJECT_STEPS.length, PLATFORM_STEPS.length]);
});

/* ----------------------------------- backups ------------------------------- */

test('a backup holds every database, whole, without the sessions', async () => {
  const p = createUser({ email: 'kept@example.test', password: 'a long password' });
  createSession(p.id);
  db.prepare("INSERT INTO notifications (ts, kind, title) VALUES (1, 'x', 'before')").run();
  const [b, same] = await Promise.all([createBackup({ by: 'kept@example.test' }), createBackup()]);
  assert.equal(b.name, same.name, 'one at a time');
  assert.deepEqual(b.files.map((f) => f.id), ['platform', project.id]);
  const at = (id) => path.join(BACKUPS_DIR, b.name, b.files.find((f) => f.id === id).file);
  const platform = openDatabase(at('platform'), { readOnly: true });
  assert.deepEqual([platform.prepare('SELECT COUNT(*) n FROM sessions').get().n, platform.prepare('SELECT COUNT(*) n FROM users').get().n > 0], [0, true]);
  platform.close();
  assert.equal(pdb.prepare('SELECT COUNT(*) n FROM sessions').get().n, 1, 'the ones in use stay');
  assert.equal(fs.readdirSync(BACKUPS_DIR).some((n) => n.startsWith('.')), false);
  assert.equal(fs.readdirSync(path.join(BACKUPS_DIR, b.name)).some((n) => n.includes('secret.key')), false);
  assert.ok(storage().backups > 0 && storage().databases.length === 2);
});

test('the automatic ones are made when it is time and only the last are kept; the others stay', async () => {
  assert.equal(backupIsDue(), true);
  setBackupSettings({ keep: 2 }, 'test');
  for (let i = 5; i > 0; i--) await createBackup({ kind: 'auto', now: Date.now() - i * DAY });
  assert.deepEqual(listBackups().map((b) => b.kind).sort(), ['auto', 'auto', 'manual']);
  assert.equal(backupIsDue(), true, 'the last is of yesterday');
  setBackupSettings({ everyHours: 0 }, 'test');
  assert.equal(backupIsDue(), false);
  for (const bad of [{ keep: 0 }, { keep: 'x' }, { everyHours: -1 }, { everyHours: 1.5 }]) assert.throws(() => setBackupSettings(bad), { status: 400 });
  assert.deepEqual(backupSettings(), { everyHours: 0, keep: 2 });
});

test('a damaged backup, or one that is not there, is never put back', async () => {
  const b = await createBackup();
  fs.appendFileSync(path.join(BACKUPS_DIR, b.name, b.files[1].file), 'x');
  await assert.rejects(requestRestore(b.name), /damaged/);
  for (const name of ['../../x', 'nothing', '']) { await assert.rejects(requestRestore(name), { status: 404 }); assert.throws(() => deleteBackup(name), { status: 404 }); }
  await assert.rejects(requestRestore(b.name, { ids: ['platform', 'other'] }), { status: 400 });
  deleteBackup(b.name, 'test');
  assert.equal(listBackups().some((x) => x.name === b.name), false);
  assert.throws(() => placeOf('../x'));
});

/** Putting back happens before anything is open, so in a program of its own. */
const elsewhere = (dir, script) => execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined, ISL_DATA_DIR: dir } });

test('a backup goes back in the place of what there is, whole or not at all', async () => {
  const good = await createBackup();
  db.prepare("INSERT INTO notifications (ts, kind, title) VALUES (2, 'x', 'after')").run();
  const asked = await requestRestore(good.name, { by: 'kept@example.test' });
  assert.deepEqual(asked.restoring, ['platform', project.id]);
  await assert.rejects(requestRestore(good.name), /already waiting/);
  assert.ok(listBackups().some((b) => b.name === asked.before && b.kind === 'restore'), 'what there was is saved first');

  const copy = path.join(tempDir('restore'), 'data');
  fs.cpSync(DATA_DIR, copy, { recursive: true });
  fs.rmSync(path.join(DATA_DIR, 'restore-pending.json'));
  const titles = `import { applyPendingRestore, placeOf } from './src/platform/restore.js'; import { openDatabase } from './src/sqlite.js'; const r = applyPendingRestore();
    const d = openDatabase(placeOf('${project.id}')); console.log(JSON.stringify({ ok: r?.ok, error: r?.error, again: applyPendingRestore(), titles: d.prepare('SELECT title FROM notifications ORDER BY id').all().map((x) => x.title) })); d.close();`;
  const broken = path.join(tempDir('restore'), 'data');
  fs.cpSync(copy, broken, { recursive: true });
  assert.deepEqual(JSON.parse(elsewhere(copy, titles)), { ok: true, again: null, titles: ['before'] });
  assert.deepEqual(fs.readdirSync(copy, { recursive: true }).filter((f) => /\.(old|restoring|part)$/.test(f)), []);

  fs.appendFileSync(path.join(broken, 'backups', good.name, good.files[1].file), 'x');
  const r = JSON.parse(elsewhere(broken, titles));
  assert.deepEqual([r.ok, r.again, r.titles], [false, null, ['before', 'after']]);
  assert.equal(applyPendingRestore(), null, 'nothing was asked here');
});

/* ---------------------------------- cleaning ------------------------------- */

const run = (status, days, more = '') => Number(db.prepare(`INSERT INTO iterations (status, started_at, diff, pending_diff, resumable, failure_title) VALUES (?, ?, 'a diff', ?, 1, 'why')`).run(status, Date.now() - days * DAY, more || 'waiting').lastInsertRowid);

test('an old run that changed nothing loses its bulk and keeps its story; one that landed keeps all of it', () => {
  setRetentionSettings({ runDays: 30, recordDays: 30, callDays: 30 }, 'test');
  const [failed, recent, landed] = [run('failed', 40), run('failed', 5), run('committed', 40)];
  for (const id of [failed, recent, landed]) {
    db.prepare("INSERT INTO phases (iteration_id, phase, status, result, started_at) VALUES (?, 'plan', 'ok', 'long', 1)").run(id);
    db.prepare("INSERT INTO tasks (iteration_id, kind, title, status, steps) VALUES (?, 'improvement', 't', 'done', '[1]')").run(id);
  }
  const note = (read, days) => db.prepare("INSERT INTO notifications (ts, kind, title, read) VALUES (?, 'x', ?, ?)").run(Date.now() - days * DAY, `read ${read}, ${days}`, read);
  note(1, 40); note(0, 40); note(1, 5);
  cleanUp({ by: 'test' });
  const of = (id) => { const i = db.prepare('SELECT * FROM iterations WHERE id = ?').get(id); return [i.diff, i.pending_diff, i.failure_title, db.prepare('SELECT result FROM phases WHERE iteration_id = ?').get(id).result, db.prepare('SELECT steps FROM tasks WHERE iteration_id = ?').get(id).steps]; };
  assert.deepEqual(of(failed), [null, null, 'why', null, null]);
  assert.deepEqual(of(recent), ['a diff', 'waiting', 'why', 'long', '[1]']);
  assert.deepEqual(of(landed), ['a diff', null, 'why', 'long', '[1]']);
  assert.deepEqual(db.prepare("SELECT title FROM notifications WHERE title LIKE 'read%' ORDER BY id").all().map((r) => r.title), ['read 0, 40', 'read 1, 5']);
});

test('the list of the calls goes to a file that can still be read, and the chain still holds', async () => {
  const real = Date.now;
  try {
    Date.now = () => real() - 60 * DAY;
    for (let i = 0; i < 3; i++) appendEgress({ provider: 'ollama', host: 'localhost', destination: 'local', model: 'm', purpose: `old ${i}`, decision: 'allowed' });
  } finally { Date.now = real; }
  appendEgress({ provider: 'ollama', host: 'localhost', destination: 'local', model: 'm', purpose: 'new', decision: 'allowed' });
  cleanUp({ by: 'test' });
  assert.equal(pdb.prepare('SELECT COUNT(*) n FROM egress_ledger').get().n, 1);
  assert.equal(verifyEgressChain().ok, true);
  const [file] = fs.readdirSync(path.join(DATA_DIR, 'archive')).filter((f) => /\.(gz|db)$/.test(f)).map((f) => path.join(DATA_DIR, 'archive', f));
  assert.equal(file.endsWith('.db'), !!process.env.ISL_DATABASE_KEY, 'encrypted when the databases are');
  const text = file.endsWith('.db') ? execFileSync(process.execPath, ['tools/archive.mjs', file], { encoding: 'utf8' }) : zlib.gunzipSync(fs.readFileSync(file)).toString();
  const kept = text.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(kept.map((r) => r.purpose), ['old 0', 'old 1', 'old 2']);
});

test('nothing is thrown away when it is told to keep it, and the periods make sense', () => {
  setRetentionSettings({ runDays: 0, recordDays: 0, callDays: 0 }, 'test');
  const id = run('failed', 4000);
  cleanUp({ by: 'test' });
  assert.equal(db.prepare('SELECT diff FROM iterations WHERE id = ?').get(id).diff, 'a diff');
  for (const bad of [{ runDays: 5 }, { recordDays: -1 }, { callDays: 'x' }]) assert.throws(() => setRetentionSettings(bad), { status: 400 });
  assert.equal(retentionSettings().runDays, 0);
  assert.ok(listAudit(200).some((r) => r.action === 'retention.settings'));
});

test('nothing is thrown away on a day when it could not be saved', async () => {
  setRetentionSettings({ runDays: 30 }, 'test');
  setBackupSettings({ everyHours: 1 }, 'test');
  setPlatformSetting('retention.last', null);
  const id = run('failed', 60);
  const diff = () => db.prepare('SELECT diff FROM iterations WHERE id = ?').get(id).diff;
  const { mkdirSync } = fs;
  fs.mkdirSync = () => { throw new Error('the disk is full'); };
  for (const b of listBackups()) deleteBackup(b.name, 'test');
  try { await keepHouse(); } finally { fs.mkdirSync = mkdirSync; }
  assert.equal(diff(), 'a diff');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications WHERE title = 'The automatic backup failed'").get().n, 1);
  await keepHouse();
  assert.equal(diff(), null);
  assert.equal(listBackups()[0].kind, 'auto');
});

test('a list is as long as it was asked, up to a limit', () => {
  assert.deepEqual([undefined, '', 'x', '-1', '0', '20', '99999', '2.9'].map((v) => listLimit(v, 50)), [50, 50, 50, 50, 50, 20, 500, 2]);
});

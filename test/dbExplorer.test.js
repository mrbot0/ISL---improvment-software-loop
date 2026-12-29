import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pdb } from '../src/platform/platformDb.js';
import { createUser, createSession } from '../src/platform/users.js';
import { listTables, readTable, runQuery } from '../src/platform/dbExplorer.js';
import { createProject } from '../src/platform/projects.js';
import { DATA_DIR, projectDbPath } from '../src/config.js';
import { openDatabase } from '../src/sqlite.js';

const closed = !!process.env.ISL_DATABASE_KEY;
const guarded = !closed && typeof DatabaseSync.prototype.setAuthorizer === 'function';
const skip = guarded ? false : 'nobody can guard the columns of a query here';

/** An administrator may look at every row ISL keeps, and at nothing that would let somebody in. */
const user = createUser({ email: 'ann@example.test', password: randomBytes(9).toString('hex') });
createSession(user.id);
const HASH = pdb.prepare('SELECT pass_hash FROM users').get().pass_hash;
const TOKEN = pdb.prepare('SELECT token FROM sessions').get().token;
const folder = fs.mkdtempSync(path.join(DATA_DIR, 'code-'));
after(() => { try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* the next run empties it */ } });
/** Where a free query can be tried: without the guard, only a database with nothing to hide answers one. */
const open = guarded ? 'platform' : (() => {
  const code = path.join(folder, 'plain');
  fs.mkdirSync(code);
  const p = createProject({ name: 'Plain', codePath: code });
  const db = openDatabase(projectDbPath(p.id));
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, name TEXT, role TEXT)');
  db.close();
  return `project:${p.id}`;
})();
const safe = (answer, what) => { const s = JSON.stringify(answer); assert.ok(!s.includes(HASH) && !s.includes(TOKEN), what); return answer; };

test('the table view shows that a credential is there, and not what it is', () => {
  const people = safe(readTable('platform', 'users'));
  assert.equal(people.rows[0].email, 'ann@example.test');
  assert.equal(people.rows[0].pass_hash, '(hidden)');
  assert.deepEqual(people.columns.filter((c) => c.hidden).map((c) => c.name), ['pass_hash', 'invite_hash', 'totp_secret', 'recovery_codes', 'pass_before']);
  createUser({ email: 'invited@example.test' });
  assert.equal(readTable('platform', 'users').rows.find((r) => r.email.startsWith('invited')).pass_hash, null, 'no password yet is worth seeing');
  assert.equal(safe(readTable('platform', 'sessions')).rows[0].token, '(hidden)');
});

test('no way of writing a query brings a credential out', { skip }, () => {
  const answered = [
    'SELECT * FROM sessions', 'SELECT s.token AS harmless FROM sessions s', "SELECT 'x' || token || 'x' v, length(token) FROM sessions", 'SELECT "token", [pass_hash] FROM sessions, users',
    'WITH q(a) AS (SELECT token FROM sessions) SELECT a FROM q', 'SELECT u.*, s.* FROM users u JOIN sessions s ON s.user_id = u.id', 'SELECT (SELECT max(pass_hash) FROM USERS)',
    'SELECT group_concat(token) FROM main.sessions', "SELECT json_group_array(json_object('t', token)) FROM sessions", 'SELECT value FROM sessions, json_each(json_array(token))',
    'SELECT token FROM sessions UNION SELECT pass_hash FROM users', 'SELECT group_concat(token) OVER () FROM sessions', 'SELECT * FROM sqlite_master', 'EXPLAIN SELECT token FROM sessions',
  ];
  for (const sql of answered) safe(runQuery('platform', sql), sql);
  // SQLite resolves these joins without asking whoever guards the columns.
  for (const sql of [
    "SELECT token FROM sessions FULL JOIN (SELECT 'x' AS token) USING (token)", "SELECT token FROM sessions NATURAL FULL JOIN (SELECT 'x' AS token)", "SELECT * FROM users full join (SELECT 1 AS pass_hash)\nusing\n(pass_hash)",
  ]) assert.throws(() => safe(runQuery('platform', sql), sql), { status: 400, message: /\bON\b/ }, sql);
});

test('a parameter cannot hide a join from the guard', { skip }, () => {
  // To SQLite `$a(')` is one parameter; to whoever looks for quotes, a text starts in it.
  for (const [table, column] of [['sessions', 'token'], ['users', 'pass_hash']]) for (const mark of ['$', '@', ':', '#']) {
    const sql = `SELECT ${mark}a('), ${column} FROM ${table} FULL JOIN (SELECT 1 AS ${column}) USING (${column}) WHERE 1 OR ${mark}b(')`;
    assert.throws(() => safe(runQuery('platform', sql), sql), { status: 400 }, sql);
  }
  assert.throws(() => runQuery('platform', 'SELECT * FROM users WHERE id = ?'), { status: 400, message: /parameter/ });
  assert.equal(runQuery('platform', "SELECT json_extract('{\"a\":1}', '$.a') AS v, 'when?' AS q").rows[0].v, 1, 'the same signs inside a text are text');
});

test('a hidden column cannot be guessed either', { skip }, () => {
  assert.equal(runQuery('platform', `SELECT * FROM sessions WHERE token = '${TOKEN}'`).count, 0);
  assert.equal(runQuery('platform', `SELECT * FROM users WHERE pass_hash LIKE '${HASH.slice(0, 4)}%'`).count, 0);
});

test('the answer says which columns were hidden', { skip }, () => {
  assert.deepEqual(runQuery('platform', 'SELECT * FROM users').hidden, ['users.invite_hash', 'users.pass_before', 'users.pass_hash', 'users.recovery_codes', 'users.totp_secret']);
  assert.deepEqual(runQuery('platform', 'SELECT email FROM users').hidden, []);
});

test('without a guard the free query is refused where there is something to hide', () => {
  const guard = Object.getOwnPropertyDescriptor(DatabaseSync.prototype, 'setAuthorizer');
  delete DatabaseSync.prototype.setAuthorizer;
  try {
    assert.throws(() => runQuery('platform', 'SELECT email FROM users'), closed ? /in an encrypted one they cannot be hidden/ : /Node/);
    safe(readTable('platform', 'users'));
  } finally { if (guard) Object.defineProperty(DatabaseSync.prototype, 'setAuthorizer', guard); }
});

test('it only reads', () => {
  for (const sql of ["UPDATE users SET role = 'admin'", 'WITH a AS (SELECT 1) DELETE FROM users', `ATTACH '${PLATFORM()}' AS x`, 'PRAGMA journal_mode = DELETE', 'SELECT 1; DROP TABLE users', 'VACUUM']) {
    assert.throws(() => runQuery(open, sql), { status: 400 }, sql);
  }
  assert.equal(runQuery(open, "SELECT 'delete; update' AS words -- drop it").rows[0].words, 'delete; update', 'words inside a text are not commands');
  assert.ok(runQuery(open, 'PRAGMA table_info(users)').rows.length > 3);
});
const PLATFORM = () => path.join(DATA_DIR, 'other.db');

test('"capped" is said only when rows were cut', () => {
  const digit = 'SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9';
  const rows = (n) => `WITH t AS (${digit}) SELECT a.d * 100 + b.d * 10 + c.d AS i FROM t a, t b, t c WHERE a.d * 100 + b.d * 10 + c.d < ${n}`;
  const answer = (sql) => { const { count, capped } = runQuery(open, sql); return [count, capped]; };
  assert.deepEqual(answer(rows(3)), [3, false]);
  assert.deepEqual(answer(rows(500)), [500, false]);
  assert.deepEqual(answer(rows(501)), [500, true]);
  assert.deepEqual(answer(`${rows(900)} LIMIT 800`), [500, true], 'a limit of its own does not lift the ceiling');
  assert.deepEqual(answer(`SELECT * FROM (${rows(900)} LIMIT 700)`), [500, true]);
  assert.deepEqual(runQuery(open, 'SELECT id, email FROM users WHERE 0').columns, ['id', 'email'], 'an empty answer still has its columns');
});

test('a query without an end is refused: the whole server would wait for it', () => {
  for (const sql of ['WITH RECURSIVE t(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM t) SELECT count(*) FROM t', 'WITH t(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM t) SELECT count(*) FROM t']) {
    assert.throws(() => runQuery(open, sql), /calls itself/);
  }
});

test('the same holds in the database of a project', { skip }, () => {
  const p = createProject({ name: 'Shop', codePath: folder });
  const db = openDatabase(projectDbPath(p.id));
  db.exec("CREATE TABLE webhooks (id INTEGER PRIMARY KEY, url TEXT, secret TEXT); INSERT INTO webhooks (url, secret) VALUES ('https://hooks.example.test', 'sign-with-this');");
  db.exec("CREATE TABLE usage (id INTEGER PRIMARY KEY, prompt_tokens INTEGER, vector BLOB); INSERT INTO usage (prompt_tokens, vector) VALUES (42, x'010203')");
  db.exec("CREATE VIRTUAL TABLE notes USING fts5(body); INSERT INTO notes VALUES ('a needle in here')");
  db.close();
  const id = `project:${p.id}`;
  assert.equal(readTable(id, 'webhooks').rows[0].secret, '(hidden)');
  assert.deepEqual(runQuery(id, 'SELECT secret, url FROM webhooks').rows, [{ secret: null, url: 'https://hooks.example.test' }]);
  assert.equal(runQuery(id, 'SELECT prompt_tokens FROM usage').rows[0].prompt_tokens, 42, 'counting tokens is not a credential');
  assert.equal(readTable(id, 'usage').rows[0].vector, '(3 bytes)');
  assert.equal(runQuery(id, "SELECT body FROM notes WHERE notes MATCH 'needle'").count, 1);
  assert.ok(listTables(id).some((t) => t.name === 'webhooks' && t.rows === 1));
});

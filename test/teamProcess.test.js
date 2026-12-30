import { tempDir } from './tempDir.js';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';

/** The process of a team, played by a small server: what reaches it, what comes back, and what happens when it falls. */
process.env.ISL_SERVER_ENTRY = path.join(import.meta.dirname, 'helpers/fakeTeam.js');
const { listTeams, startTeam, stopTeams, toTheirTeam } = await import('../src/platform/teams.js');
const { createProject } = await import('../src/platform/projects.js');

const folder = path.join(tempDir('team-process'), 'lamp');
fs.mkdirSync(folder);
const lamp = createProject({ name: 'Lamp', codePath: folder }).id;
const app = express();
app.use(toTheirTeam);
app.use((_req, res) => res.json({ here: true }));
const server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
await new Promise((r) => { server.once('listening', r); });
const ask = (url, options = {}) => fetch(`http://127.0.0.1:${server.address().port}${url}`, { ...options, headers: { 'x-isl-project': lamp, ...options.headers } });
after(async () => { await stopTeams(); server.close(); });

test('a request goes over as it is, with who it is from, and the answer comes back as it is', async () => {
  await startTeam(lamp, 'ada@example.test');
  const res = await ask('/api/teapot?x=1&y=%20', { method: 'POST', body: 'what was written', headers: { cookie: 'isl_session=1', 'x-isl-team-key': 'a guess' } });
  const there = await res.json();
  assert.deepEqual([res.status, res.headers.get('x-from'), there.url, there.body, there.of], [418, 'team', '/api/teapot?x=1&y=%20', 'what was written', lamp]);
  assert.equal(there.headers.cookie, 'isl_session=1');
  assert.match(there.headers['x-forwarded-for'], /127\.0\.0\.1/);
  assert.equal(there.headers['x-isl-team-key'].length, 48, 'the word of this server, not the one a page sent');
});

test('accounts, backups and projects stay here, whichever project the page shows', async () => {
  for (const url of ['/api/auth/me', '/api/admin/backups', '/api/projects', '/API/Projects/', '//api/projects', '/api/control/shutdown', '/index.html']) assert.deepEqual(await (await ask(url)).json(), { here: true }, url);
  assert.equal((await (await ask('/api/control/stop')).json()).of, lamp);
});

test('a team that falls is started again, and meanwhile the page is told to wait', async () => {
  const { pid } = await (await ask('/api/state')).json();
  assert.equal((await ask('/api/fall')).status, 502);
  assert.match(String((await ask('/api/state')).status), /^50[23]$/);
  for (let i = 0; i < 50 && listTeams()[0].state === 'up'; i++) await new Promise((ok) => { setTimeout(ok, 20); });
  assert.deepEqual([listTeams(), (await ask('/api/state')).status], [[{ id: lamp, state: 'starting', working: false }], 503]);
  let now = null;
  for (let i = 0; i < 100 && !now; i++) { const r = await ask('/api/state'); if (r.ok) now = (await r.json()).pid; else await new Promise((ok) => { setTimeout(ok, 100); }); }
  assert.ok(now && now !== pid);
});

test('nobody but the server that started it may talk to a team, and what it starts is not part of it', () => {
  const said = execFileSync(process.execPath, ['--input-type=module', '-e', `
    const { fromTheMainServer } = await import(${JSON.stringify(new URL('../src/platform/teams.js', import.meta.url).href)});
    console.log(JSON.stringify([fromTheMainServer({}), fromTheMainServer({ 'x-isl-team-key': 'other' }), fromTheMainServer({ 'x-isl-team-key': 'word' }), process.env.ISL_TEAM_KEY ?? null, process.env.ISL_TEAM_OF ?? null]))`],
  { encoding: 'utf8', env: { ...process.env, ISL_DATA_DIR: path.join(folder, '..', 'data'), ISL_TEAM_OF: 'lamp', ISL_TEAM_KEY: 'word' } });
  assert.deepEqual(JSON.parse(said), [false, false, true, null, null]);
});

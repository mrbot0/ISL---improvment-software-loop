import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { outside, TOKEN } from './outsideServer.js';
import { listTrackers } from '../src/connect/trackers.js';
import { activateProject } from '../src/platform/activeProject.js';
import { pdb } from '../src/platform/platformDb.js';
import { makeProject } from '../src/platform/projectMaking.js';

/** A project whose code is, or has to be, in a repository online: with git's own server, and a service that answers like GitHub. */
const w = outside('online');
const { root, git, bare, door, answers, sent } = w;
const at = (...p) => path.join(root, ...p);
const admin = { id: 'boss', email: 'boss@example.test', role: 'admin' };
const KEY = door.key;
const remote = (place, more = {}) => ({ kind: 'github', site: `http://${w.host}`, place, token: TOKEN, ...more });
const fresh = (name, more = {}) => makeProject(admin, { name, codePath: at(name), kind: 'new', brief: { answers: { what: 'People order flowers' } }, ...more });
const existing = (name, more = {}) => makeProject(admin, { name, codePath: at(name), kind: 'existing', brief: { answers: { better: 'It is slow' } }, ...more });
const tip = (dir, branch = 'main') => git(['rev-parse', `refs/heads/${branch}`], dir);
const clean = () => { w.fresh(); door.key = KEY; };

test('a new software gets its repository online too, private, and the connection is one of its own', async () => {
  clean();
  answers['GET /api/v3/user'] = { login: 'Acme' };
  answers['POST /api/v3/user/repos'] = (body) => { bare(`acme/${body.name}.git`); return {}; };
  answers['GET /api/v3/repos/acme/flowers/issues'] = [];
  const p = await fresh('flowers', { remote: remote('acme/flowers', { make: true }) });
  assert.deepEqual(sent('POST /api/v3/user/repos').map((s) => s.body), [{ name: 'flowers', private: true }]);
  assert.equal(tip(at('acme', 'flowers.git')), git(['rev-parse', 'main'], at('flowers')), 'the first commit is there');
  const waiting = pdb.prepare('SELECT brief FROM projects WHERE id = ?').get(p.id).brief;
  assert.ok(waiting.includes('acme/flowers') && !waiting.includes(TOKEN), 'its token waits sealed');
  assert.ok(!('brief' in p) && !JSON.stringify(p).includes('acme/flowers'));
  assert.ok(!pdb.prepare('SELECT * FROM egress_ledger').all().some((r) => JSON.stringify(r).includes(TOKEN)));

  activateProject(p.id);
  const [t, ...others] = listTrackers();
  assert.deepEqual([others.length, t.kind, t.place, t.requests, t.push, t.tokenLost], [0, 'github', 'acme/flowers', true, true, false]);
  activateProject(p.id);
  assert.equal(listTrackers().length, 1);
});

test('in the name of a company the repository is asked to the company', async () => {
  clean();
  answers['GET /api/v3/user'] = { login: 'ann' };
  answers['POST /api/v3/orgs/acme/repos'] = (body) => { bare(`acme/${body.name}.git`); return {}; };
  answers['GET /api/v3/repos/acme/parcels/issues'] = [];
  await fresh('parcels', { remote: remote('acme/parcels', { make: true, requests: false }), baseBranch: 'trunk' });
  assert.equal(tip(at('acme', 'parcels.git'), 'trunk'), git(['rev-parse', 'trunk'], at('parcels')));
});

test('what goes wrong online leaves nothing here, and the second time it works', async () => {
  clean();
  answers['GET /api/v3/repos/acme/late/issues'] = [];
  await assert.rejects(fresh('late', { remote: remote('acme/late') }), /it is not there/, 'nobody asked to make it');
  const there = bare('acme/late.git');
  git(['config', 'http.receivepack', 'false'], there);
  await assert.rejects(fresh('late', { remote: remote('acme/late') }), /token may not do this/);
  assert.ok(!fs.existsSync(at('late')));
  door.key = 'Basic other';
  await assert.rejects(fresh('late', { remote: remote('acme/late') }), /token was refused/);
  door.key = KEY;
  git(['config', 'http.receivepack', 'true'], there);
  await fresh('late', { remote: remote('acme/late') });
  await assert.rejects(fresh('other', { remote: remote('acme/late') }), /already something in that repository/);
  assert.ok(!fs.existsSync(at('other')));

  // The folder was there, with a git of its own that nobody had used yet: that stays.
  fs.mkdirSync(at('begun')); git(['init', '-q'], at('begun')); git(['config', 'user.name', 'Ann'], at('begun'));
  answers['GET /api/v3/repos/acme/begun/issues'] = [];
  git(['config', 'http.receivepack', 'false'], bare('acme/begun.git'));
  await assert.rejects(fresh('begun', { remote: remote('acme/begun') }), /token may not do this/);
  assert.deepEqual([fs.readdirSync(at('begun')), git(['config', '--local', 'user.name'], at('begun'))], [['.git'], 'Ann']);
});

test('a software that exists is copied from where it is, with its history, and without the token', async () => {
  clean();
  const there = bare('acme/shop.git');
  answers['GET /api/v3/repos/acme/shop/issues'] = [];
  const copy = (name, more = {}) => existing(name, { from: 'online', remote: remote('acme/shop'), ...more });
  await assert.rejects(copy('empty'), /that this is a new software/);
  git(['push', '-q', there, 'main', 'main:next'], w.repo);
  await assert.rejects(copy('wrong', { baseBranch: 'nowhere' }), /no branch with this name there: nowhere/);
  await assert.rejects(copy('nothing', { remote: null }), /Say where the code is/);
  await assert.rejects(existing('mine', { from: 'online', remote: remote('acme/shop', { kind: 'jira' }) }), /one of the services/);
  assert.ok(!['empty', 'wrong', 'nothing', 'mine'].some((f) => fs.existsSync(at(f))));

  const p = await copy('copied', { baseBranch: 'next' });
  assert.deepEqual([p.baseBranch, git(['rev-parse', 'HEAD'], at('copied'))], ['next', tip(there, 'next')]);
  const config = fs.readFileSync(at('copied', '.git', 'config'), 'utf8');
  assert.ok(config.includes('acme/shop.git') && !config.includes(TOKEN) && !/authorization/i.test(config));

  // What everybody can read needs no token: it is copied, and there is no connection.
  door.key = undefined;
  const open = await copy('open', { remote: remote('acme/shop', { token: '' }) });
  activateProject(open.id);
  assert.equal(listTrackers().length, 0);
  await assert.rejects(fresh('closed', { remote: remote('acme/shop', { token: '' }) }), /Write the token/, 'nothing can be sent without one');
});

test('a folder of this computer sends its branch only to a repository that is still empty', async () => {
  clean();
  const there = bare('acme/tools.git');
  answers['GET /api/v3/repos/acme/tools/issues'] = [];
  fs.mkdirSync(at('tools')); fs.writeFileSync(at('tools', 'a.js'), '1\n'); fs.writeFileSync(at('tools', '.env'), 'KEY=1\n');
  await existing('tools', { remote: remote('acme/tools'), startGit: true });
  assert.equal(git(['ls-tree', '-r', '--name-only', 'main'], there), 'a.js');
  const before = tip(there);
  fs.writeFileSync(at('tools', 'b.js'), '1\n'); git(['add', 'b.js'], at('tools')); git(['-c', 'user.name=A', '-c', 'user.email=a@example.test', 'commit', '-q', '-m', 'b'], at('tools'));
  await existing('tools', { remote: remote('acme/tools') });
  assert.equal(tip(there), before);
});

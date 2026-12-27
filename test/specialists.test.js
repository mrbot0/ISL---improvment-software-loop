import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startFakeModel } from './helpers/fakeModel.js';

const model = await startFakeModel({ answer: () => '{}' });
const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { openProjectDb, initCoreSchema, getAgent, listAgents, listPrompts, updateAgent, db } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');

const root = tempDir('specialists');
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
write('package.json', JSON.stringify({ name: 'shop', dependencies: { oldlib: '^3.1.0' } }));
write('src/pay.js', "import { pay } from 'oldlib';\nexport function charge(user) {\n  return pay(user.card);\n}\n");
write('src/user.js', 'export const user = 1;\n');
write('db/migrations/001_first.sql', 'CREATE TABLE a (id INTEGER);\n');
const { execFileSync } = await import('node:child_process');
for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=a', '-c', 'user.email=a@example.com', 'commit', '-qm', 'one']]) execFileSync('git', args, { cwd: root });
setActiveProjectConfig({ ...resolveProjectConfig({ id: 'spec', codePath: root, baseBranch: 'main' }), productDirs: ['src', 'db'], worktreeDir: path.join(tempDir('specialists-wt'), 'w') });
openProjectDb(path.join(tempDir('specialists-db'), 'p.db'));
initCoreSchema();

const { seedAgents } = await import('../src/agents/registry.js');
const { BUILT_IN, SPECIALISTS, loopAgents, notForThisAgent } = await import('../src/agents/specialists.js');
const { createAgent, removeAgent } = await import('../src/agents/custom.js');
const { movable, placesIn, planUpgrade, repairFromError, whatWentWrong } = await import('../src/agents/requests.js');
const { chooseAgent, networkSnapshot } = await import('../src/core/decisionNetwork.js');
const { THEMES, themeForAgent } = await import('../src/core/scope.js');
const { agentsOf, managerOf, OWNERS, setManagerOf } = await import('../src/core/modelAssignments.js');
const { taskPriority } = await import('../src/core/scheduler.js');
const { taskPieces } = await import('../src/iteration/implementer.js');
const { ownPass, asText } = await import('../src/agents/instructions.js');
const { vetTaskPaths } = await import('../src/iteration/pathGuard.js');
const { makeImplementerTools, toolsFor } = await import('../src/iteration/sandboxTools.js');
const { getFeature, pickFeatures } = await import('../src/db_iteration.js');
seedAgents();
test.after(() => model.close?.());

test('every agent is complete: a text, a manager, a theme, a place in the queue, a boundary towards agents that exist', () => {
  assert.equal(BUILT_IN.length, 21);
  assert.equal(new Set(BUILT_IN).size, 21);
  assert.deepEqual(listAgents().map((a) => a.id).sort(), [...BUILT_IN].sort());
  for (const [id, s] of Object.entries(SPECIALISTS)) {
    assert.ok(OWNERS[s.owner]?.includes(id), `${id} has a manager`);
    assert.equal(managerOf(id), s.owner);
    assert.ok(THEMES[s.theme].agents.includes(id) && themeForAgent(id) === s.theme, `${id} has a theme`);
    assert.equal(taskPriority({ agent: id }), s.weight);
    for (const other of Object.keys(s.handOver)) assert.ok(BUILT_IN.includes(other) && other !== id, `${id} hands over to ${other}`);
    const told = taskPieces(id).find((p) => p.id === 'own').text;
    assert.match(told, /WHERE YOUR ROLE STOPS/);
    assert.ok(told.includes(s.never[0]) && told.includes('You are wrong if'));
    assert.ok(getAgent(id).systemPrompt.includes(s.text), 'and the same when it works on its own');
  }
  assert.deepEqual(listAgents().filter((a) => !a.enabled).map((a) => a.id), ['debugger', 'upgrade'], 'they start from something a person gives them');
});

test('the owner of a file: the schema goes to one agent, and the others are reached when the plan names them', () => {
  assert.equal(chooseAgent({ files: ['db/migrations/002_more.sql'], hint: 'security' }).agent, 'database');
  assert.equal(chooseAgent({ files: ['src/user.js'], hint: 'privacy' }).agent, 'privacy');
  assert.equal(chooseAgent({ files: ['src/user.js'], hint: 'upgrade' }).agent, 'quality', 'an agent that works on request is not chosen by a plan');
  assert.equal(chooseAgent({ files: ['src/locales/it.json'], hint: 'i18n' }).agent, 'i18n');
  assert.equal(chooseAgent({ files: ['README.md'], hint: 'api' }).agent, 'docs');
  assert.equal(networkSnapshot().agents.length, 21);
});

test('a migration that exists is never changed; a new one is written by one agent only', async () => {
  assert.match(notForThisAgent('quality', 'db/migrations/002.sql', { isNew: true }), /database agent only/);
  assert.match(notForThisAgent('database', 'db/migrations/001_first.sql'), /already run somewhere/);
  assert.equal(notForThisAgent('database', 'db/migrations/002.sql', { isNew: true }), null);
  assert.equal(notForThisAgent('quality', 'src/pay.js'), null);
  assert.equal(vetTaskPaths({ files: ['db/migrations/002_more.sql'], kind: 'improvement', agent: 'database' }).viable, true);
  assert.equal(vetTaskPaths({ files: ['db/migrations/002_more.sql'], kind: 'feature', agent: 'quality' }).viable, false);
  assert.equal(vetTaskPaths({ files: ['db/migrations/001_first.sql'], kind: 'improvement', agent: 'database' }).viable, false);

  const box = tempDir('specialists-box');
  fs.cpSync(root, box, { recursive: true });
  const as = (agent) => makeImplementerTools(box, { agent }).handlers;
  await assert.rejects(async () => as('quality').write_file({ path: 'db/migrations/002_more.sql', content: 'SELECT 1;\n' }), /database agent only/);
  await assert.rejects(async () => as('database').write_file({ path: 'db/migrations/001_first.sql', content: 'SELECT 1;\n' }), /already run/);
  const mine = as('database');
  await mine.write_file({ path: 'db/migrations/002_more.sql', content: 'ALTER TABLE a ADD COLUMN b TEXT;\n' });
  await mine.edit_file({ path: 'db/migrations/002_more.sql', old_string: "b TEXT", new_string: "c TEXT" });
  assert.match(fs.readFileSync(path.join(box, 'db/migrations/002_more.sql'), 'utf8'), /c TEXT/, 'its own new one can be corrected while the task lasts');
});

test('only the agents that move versions can ask for the notes of a library', async () => {
  const names = (agent) => toolsFor(agent).map((t) => t.function.name);
  assert.ok(names('dependencies').includes('release_notes') && names('upgrade').includes('release_notes'));
  assert.ok(!names('quality').includes('release_notes'));
  const { notesFor } = await import('../src/iteration/libraryNews.js');
  assert.match(await notesFor('nothing', { root }), /does not declare/);
  assert.match(await notesFor('oldlib', { root, online: false }), /not allowed by the operator/);
  const ask = async (url) => (url.includes('registry.npmjs.org') ? JSON.stringify({ version: '4.0.0', repository: 'github:a/oldlib' }) : url.includes('releases') ? JSON.stringify([{ tag_name: 'v4.0.0', body: 'pay() now returns a promise' }]) : Promise.reject(new Error('no')));
  assert.match(await notesFor('oldlib', { root, online: true, ask }), /the last version is 4\.0\.0[\s\S]*/);
});

test('an error becomes work: what went wrong, where, and no secret in it', () => {
  const trace = 'TypeError: Cannot read properties of undefined (reading \'card\')\n    at charge (/srv/app/src/pay.js:3:19)\n    at Object.<anonymous> (/srv/app/node_modules/express/index.js:1:1)\nAuthorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789';
  assert.deepEqual(placesIn(trace), [{ file: 'src/pay.js', line: 3 }]);
  assert.match(whatWentWrong('Traceback (most recent call last):\n  File "a.py", line 3\nValueError: bad'), /ValueError/);
  const made = repairFromError({ error: trace, note: 'paying as a guest' });
  const entry = getFeature(made.id);
  assert.equal(entry.agent, 'debugger');
  assert.match(entry.title, /^Repair: TypeError: Cannot read/);
  assert.match(entry.description, /paying as a guest[\s\S]*src\/pay\.js:3[\s\S]*TypeError/);
  assert.ok(!entry.description.includes('ghp_abcdefghijklmnop'));
  assert.equal(pickFeatures(1)[0].id, made.id, 'it comes before the rest');
  assert.deepEqual([repairFromError({ error: trace }).known, repairFromError({ error: trace }).id], [true, made.id]);
  assert.throws(() => repairFromError({ error: 'broken' }), /whole error/);
  // Two files that end the same way: the trace does not say which, and neither does ISL.
  assert.deepEqual(placesIn('at x (/z/index.js:1:1)', ['a/index.js', 'b/index.js']), []);
});

test('a move to a new version is three stages, and only the first can be taken', async () => {
  assert.deepEqual(movable(root).map((l) => l.name), ['oldlib']);
  const made = await planUpgrade({ library: 'oldlib', to: 'v4', note: 'the sandbox account only' });
  assert.equal(made.stages.length, 3);
  assert.ok(made.files >= 1);
  const [first, second] = made.stages.map(getFeature);
  assert.equal(first.agent, 'upgrade');
  assert.match(first.description, /src\/pay\.js[\s\S]*BOTH versions/);
  const next = pickFeatures(20).map((f) => f.id);
  assert.ok(next.includes(first.id) && !next.includes(second.id));
  await assert.rejects(planUpgrade({ library: 'oldlib', to: '4' }), /already in the backlog/);
  await assert.rejects(planUpgrade({ library: 'none' }), /does not declare/);
  await assert.rejects(planUpgrade({ library: 'oldlib', to: '4; rm' }), /as a number/);
});

test('an agent somebody adds is one of them, and can be taken away and brought back', () => {
  const said = 'Look at the amounts: they are integers of cents everywhere, never decimals. A good change says which sum was wrong.';
  assert.throws(() => createAgent({ name: 'Security', description: 'x', instructions: said }), /already an agent/);
  assert.throws(() => createAgent({ name: 'Payments', description: '', instructions: said }), /one line/);
  assert.throws(() => createAgent({ name: 'Payments', description: 'Money', instructions: 'short' }), /couple of lines/);
  const made = createAgent({ name: 'Payments keeper', description: 'Amounts, refunds and rounding', theme: 'security', instructions: said, include: ['src/pay*', '../out/**'] });
  assert.equal(made.id, 'payments-keeper');
  assert.deepEqual(made.scope.include, ['src/pay*']);
  assert.ok(loopAgents().includes(made.id));
  assert.equal(managerOf(made.id), 'Security');
  assert.ok(agentsOf('Security').includes(made.id));
  assert.equal(chooseAgent({ files: ['src/pay.js'], hint: made.id }).agent, made.id);
  assert.notEqual(chooseAgent({ files: ['src/user.js'], hint: made.id }).agent, made.id, 'not its files');
  assert.match(taskPieces(made.id).find((p) => p.id === 'own').text, /integers of cents/);
  assert.match(asText(ownPass(made)), /HOW YOU WORK[\s\S]*integers of cents/, 'how agents work here is told to it as well');
  assert.equal(listPrompts(made.id)[0].by, 'operator');
  setManagerOf({ [made.id]: 'Quality' });
  assert.equal(managerOf(made.id), 'Quality');
  seedAgents();
  assert.equal(getAgent(made.id).name, 'Payments keeper', 'a restart leaves it alone');
  updateAgent(made.id, { enabled: false });
  assert.ok(!loopAgents().includes(made.id), 'switched off, no plan can name it');
  updateAgent(made.id, { enabled: true });

  assert.throws(() => removeAgent('security'), /comes with ISL/);
  const { deleted, putBack } = removeAgent(made.id);
  assert.equal(deleted, 1);
  assert.equal(getAgent(made.id), null);
  putBack();
  assert.match(getAgent(made.id).systemPrompt, /integers of cents/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM agent_prompts WHERE agent_id = ?').get(made.id).n, 1);
});

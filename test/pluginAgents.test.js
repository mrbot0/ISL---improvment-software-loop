import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import express from 'express';
import { startFakeModel } from './helpers/fakeModel.js';

/** The agents of a Claude Code plugin, brought into a project: what is kept of them, what each may do, how they are taken away. */
const said = [];
let answer = () => ({ content: '{"score": 80, "reason": "Fine."}' });
const model = await startFakeModel({ answer: (body) => { said.push(body); return answer(body); } });
const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { agentCards, closeProjectDb, getAgent, initCoreSchema, listAgents, listPrompts, openProjectDb, updateAgent } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');

const root = tempDir('plugin-project');
const put = (base, rel, text) => { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), text); };
put(root, 'package.json', JSON.stringify({ name: 'shop' }));
put(root, 'src/pay.js', 'export function charge(user) {\n  return user.card;\n}\n');
for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=a', '-c', 'user.email=a@example.com', 'commit', '-qm', 'one']]) execFileSync('git', args, { cwd: root });
setActiveProjectConfig({ ...resolveProjectConfig({ id: 'plug', codePath: root, baseBranch: 'main' }), productDirs: ['src'], worktreeDir: path.join(tempDir('plugin-wt'), 'w') });
openProjectDb(path.join(tempDir('plugin-db'), 'p.db'));
initCoreSchema();

const { seedAgents } = await import('../src/agents/registry.js');
const { findPlugins, nice, readGuide, readHead, readPlugin, withoutTheirTools } = await import('../src/agents/pluginFolder.js');
const { importPlugin, previewPlugin, removePlugin } = await import('../src/agents/plugins.js');
const { BUILT_IN, everyAgent, loopAgents, specialistsFor } = await import('../src/agents/specialists.js');
const { colleaguesOf, guideHandlers, guideTools } = await import('../src/agents/roles.js');
const { asText, ownPass } = await import('../src/agents/instructions.js');
const { runAgent } = await import('../src/agents/runner.js');
const { agentsOf } = await import('../src/core/modelAssignments.js');
const { chooseAgent } = await import('../src/core/decisionNetwork.js');
const { exportSettings, importSettings } = await import('../src/core/settingsFile.js');
const { listFeatures } = await import('../src/db_iteration.js');
const { askSpecialists, filesOfDiff, pointsThatStand, reasonToCall, whoReads } = await import('../src/iteration/specialistReview.js');
const { mountPluginRoutes } = await import('../src/platform/routes/pluginRoutes.js');
const { capabilityFor } = await import('../src/platform/accessPolicy.js');
const { setQualityGates, getQualityGates } = await import('../src/core/governance.js');
seedAgents();

/* A small plugin that has one of everything: who writes, who judges, who advises, a protocol, scripts, a table of rules. */
const market = tempDir('plugin-folder');
const home = path.join(market, 'plugins', 'night-team');
const agent = (name, { description, tools, skills = [], body }) => put(home, `agents/${name}.md`, `---\nname: ${name}\ndescription: ${description}\ntools: ${tools}\nskills:\n${['protocol', ...skills].map((s) => `  - ${s}`).join('\n')}\n---\n\n${body}\n`);
const skill = (name, body) => put(home, `skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: about ${name}\n---\n\n${body}\n`);
put(home, '.claude-plugin/plugin.json', JSON.stringify({ name: 'night-team', displayName: 'Night Team', version: '1.2.0' }));
agent('cash-engineer', {
  description: '"Implements payment tasks of the Night Team - amounts, refunds and rounding in backend services"', tools: 'Read, Edit, Write, Bash', skills: ['money'],
  body: '# CashEngineer\n\nYou keep the amounts right.\n\n## Work\n\n1. Follow `protocol` for the state of the task.\n2. Amounts are integers of cents.\n\n## Scripts\n\n```\npython "${CLAUDE_PLUGIN_ROOT}/scripts/progress.py" start\n```\n\n## Limits\n\n- Never a decimal.\n- See `long-guide` for the currencies.',
});
agent('query-reviewer', {
  description: 'Database reviewer - use it when a change touches SQL', tools: 'Read, Grep, Bash', body: '# QueryReviewer\n\nFind queries in a loop and columns without an index. Say which line does it.',
});
agent('style-reviewer', { description: 'Style reviewer - checks every change', tools: 'Read, Grep', body: '# StyleReviewer\n\nCheck that the code reads like the code around it, and nothing else than that.' });
agent('night-lead', {
  description: 'Plans the architecture of the work and gives the tasks out. Coordinates the Night Team.', tools: 'Read, Write, Agent(cash-engineer)', body: '# NightLead\n\nYou say in which order the parts of a piece of work are done, and why that one is first.',
});
skill('protocol', '# Protocol\n\nWrite the status in JSON at the end of the task.\n\n```\npython "${CLAUDE_PLUGIN_ROOT}/scripts/state.py"\n```');
skill('money', `# Money\n\n## Rounding\n\nRound once, at the end.\n\n| Script | What it does |\n|---|---|\n| \`check_money.py\` | Checks |\n\n## A very long part\n\n${'Every currency has its own number of decimals. '.repeat(500)}\n`);
skill('long-guide', '# Currencies\n\nThe yen has no cents.');
skill('orders', '# Orders');
put(home, 'skills/orders/templates/routing.yaml', 'rules:\n  - match: {globs: ["**/*.sql", "**/migrations/**"], content_patterns: ["SELECT ", "createQueryBuilder("]}  # data\n    reviewers: [QueryReviewer]\n  - match: {any_code: true}\n    reviewers: [StyleReviewer]\n');

const change = (file, lines, { isNew = false } = {}) => `diff --git a/${file} b/${file}\n${isNew ? '--- /dev/null' : `--- a/${file}`}\n+++ b/${file}\n@@ -1,1 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`;

let base, server;
let user = { id: 'admin', email: 'a@example.test', role: 'admin' };
before(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => { req.user = user; next(); });
  mountPluginRoutes(app, { wrap: (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => res.status(e.status || 500).json({ error: e.message })) });
  server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); s.keepAliveTimeout = 0; });
  server.keepAliveTimeout = 0;
  base = `http://127.0.0.1:${server.address().port}/api/agents/plugins`;
});
after(() => { server.closeAllConnections(); server.close(); model.close?.(); closeProjectDb(); });
const call = async (method, url, body) => { const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, ...(await r.json()) }; };

test('a plugin is found in the folder itself and in one that contains it, and nowhere else', () => {
  for (const folder of [market, home, `"${home}"`]) assert.deepEqual(findPlugins(folder).map((p) => [p.name, p.title, p.version, p.agents]), [['night-team', 'Night Team', '1.2.0', 4]]);
  assert.throws(() => findPlugins('plugins/night-team'), /whole path/);
  assert.throws(() => findPlugins(path.join(market, 'nothing')), /not there/);
  assert.throws(() => findPlugins(root), /no agents in this folder/);
});

test('what an agent knows is kept, how that team works is left behind, and what did not fit is said', () => {
  const { agents, protocol } = readPlugin(home);
  assert.deepEqual(protocol, ['protocol'], 'what all of them load is about the team');
  const cash = agents.find((a) => a.name === 'cash-engineer');
  assert.deepEqual([cash.called, cash.role, cash.theme], ['Cash engineer', 'writes', 'backend']);
  assert.equal(cash.description, 'Implements payment tasks - amounts, refunds and rounding in backend services');
  assert.match(cash.instructions, /written for “Night Team”[\s\S]*Amounts are integers of cents[\s\S]*Never a decimal[\s\S]*What you know: money[\s\S]*Round once/);
  assert.doesNotMatch(cash.instructions, /CLAUDE_PLUGIN_ROOT|status in JSON|state of the task|check_money|## Scripts/);
  assert.ok(cash.instructions.length <= 20_000);
  assert.deepEqual(cash.leftOut, [{ guide: 'money', part: 'A very long part' }]);
  assert.deepEqual(cash.guides, ['money', 'long-guide']);
  assert.deepEqual(agents.map((a) => a.role), ['writes', 'advises', 'reviews', 'reviews']);
  assert.deepEqual(['ci-pipeline-engineer', 'ux-design', 'cicd-release', 'happy-writer'].map(nice), ['CI pipeline engineer', 'UX design', 'CI/CD release', 'Happy writer']);
  assert.deepEqual(agents.find((a) => a.name === 'query-reviewer').calledFor, { globs: ['**/*.sql', '**/migrations/**'], words: ['SELECT ', 'createQueryBuilder('], facts: [], tags: [] });
});

test('a head is read in the ways people write it', () => {
  assert.deepEqual(readHead('---\nname: a\ndescription: >-\n  one\n  two\ntools: ["Read", "Edit"]\n---\nbody').head, { name: 'a', description: 'one two', tools: '["Read", "Edit"]' });
  assert.deepEqual(readHead('no head at all'), { head: {}, body: 'no head at all' });
  assert.equal(withoutTheirTools('# A\n\n## Empty\n\n- see `team`\n\n## Full\n\nText.', ['team']), '# A\n\n## Full\n\nText.');
});

test('all of them come in, each with its own trade, and the folder is followed', () => {
  assert.deepEqual(previewPlugin(market).agents.map((a) => a.state), ['new', 'new', 'new', 'new']);
  assert.equal(listAgents().length, BUILT_IN.length, 'looking changes nothing');
  const first = importPlugin(market, { by: 'a@example.test' });
  assert.deepEqual(first.added, ['cash-engineer', 'night-lead', 'query-reviewer', 'style-reviewer']);
  assert.deepEqual(loopAgents().slice(BUILT_IN.length), ['cash-engineer'], 'only who writes gets tasks');
  assert.equal(everyAgent().length, BUILT_IN.length + 4);
  assert.ok(agentsOf('Services').includes('cash-engineer') && agentsOf('Implementation').includes('night-lead'), 'all of them have a manager');
  assert.ok(colleaguesOf('refactor').includes('night-lead') && !colleaguesOf('docs').includes('night-lead'), 'who advises can be asked by who has the same manager');
  assert.deepEqual(specialistsFor(['src/pay.js'], 'cash-engineer'), ['cash-engineer']);
  assert.ok(!specialistsFor(['src/pay.js']).includes('cash-engineer'), 'not a file of its own: only when it is asked for');
  assert.equal(chooseAgent({ files: ['src/pay.js'], hint: 'cash-engineer' }).agent, 'cash-engineer');
  assert.ok(agentCards().every((a) => !('systemPrompt' in a)) && agentCards().find((a) => a.id === 'night-lead').custom.role === 'advises');

  assert.deepEqual({ ...importPlugin(home), plugin: 0 }, { plugin: 0, added: [], updated: [], kept: [], same: 4 });
  // The plugin goes on, and one agent was rewritten here.
  const mine = 'Never look at style: here the formatter does it. Say only what a formatter cannot see.';
  updateAgent('style-reviewer', { systemPrompt: mine });
  for (const name of ['style-reviewer', 'query-reviewer']) fs.appendFileSync(path.join(home, 'agents', `${name}.md`), '\nOne more thing to look at.\n');
  fs.renameSync(path.join(home, 'agents/night-lead.md'), path.join(market, 'night-lead.md'));
  assert.deepEqual(previewPlugin(home).gone.map((a) => a.id), ['night-lead']);
  const next = importPlugin(home);
  assert.deepEqual([next.updated, next.kept, next.same], [['query-reviewer'], ['style-reviewer'], 1]);
  assert.match(getAgent('query-reviewer').systemPrompt, /One more thing/);
  assert.equal(getAgent('style-reviewer').systemPrompt, mine, 'the words of a person stay');
  assert.match(listPrompts('style-reviewer')[0].systemPrompt, /One more thing/, 'and the new ones wait among the versions');
  assert.ok(getAgent('night-lead'), 'one that is not in the folder any more is not taken away by itself');
  fs.renameSync(path.join(market, 'night-lead.md'), path.join(home, 'agents/night-lead.md'));
  assert.deepEqual(listPrompts('style-reviewer').map((v) => v.from), ['Night Team 1.2.0', null, 'Night Team 1.2.0'], 'whose words each version has');
  const last = importPlugin(home);
  assert.deepEqual([last.kept, last.updated, last.same], [[], [], 4], 'said once, not at every look');

  // Only what is said about one of them is different: there is something to do, and its instructions get no new version.
  const versions = listPrompts('style-reviewer').length, file = path.join(home, 'agents/style-reviewer.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^description: .*$/m, 'description: Reviews the look of the code.'));
  assert.equal(previewPlugin(home).agents.find((a) => a.id === 'style-reviewer').state, 'changed');
  assert.deepEqual(importPlugin(home).updated, ['style-reviewer']);
  assert.equal(getAgent('style-reviewer').description, 'Reviews the look of the code.');
  assert.deepEqual([getAgent('style-reviewer').systemPrompt, listPrompts('style-reviewer').length], [mine, versions]);
  // The folder was moved: the guides are read from where it is now.
  const moved = path.join(market, 'elsewhere');
  fs.cpSync(home, moved, { recursive: true });
  assert.equal(importPlugin(moved).updated.length, 4);
  assert.equal(getAgent('style-reviewer').custom.plugin.root, moved);
  assert.equal(importPlugin(home).updated.length, 4);
});

test('a guide is opened while working, from the folder and only from there', () => {
  assert.deepEqual(guideTools('cash-engineer')[0].function.parameters.properties.name.enum, ['money', 'long-guide']);
  assert.deepEqual([guideTools('nobody'), guideHandlers('nobody')], [[], {}]);
  const { read_guide: read } = guideHandlers('cash-engineer');
  assert.match(read({ name: 'long-guide' }), /The yen has no cents/);
  assert.match(read({ name: 'money' }), /more characters were not shown/);
  assert.match(read({ name: '../../secrets' }), /There is no guide/);
});

test('who only reads has no tool that writes, and leaves what it finds to who does', async () => {
  const told = asText(ownPass(getAgent('night-lead')));
  assert.match(told, /you never change a file[\s\S]*in which order the parts/);
  assert.doesNotMatch(told, /stage_edit/);
  said.length = 0;
  const steps = [
    { toolCalls: [{ name: 'propose_change', args: { path: 'src/pay.js', content: 'x', title: 'I write' } }] },
    { toolCalls: [{ name: 'hand_over', args: { to: 'refactor', title: 'charge() returns the card number', problem: 'The whole card number goes back to the caller: src/pay.js, line 2.', file: 'src/pay.js' } }] },
    { toolCalls: [{ name: 'finish', args: { summary: 'First the card number, then the rest.' } }] },
  ];
  answer = () => ({ content: '', ...steps.shift() });
  const run = await runAgent(getAgent('night-lead'), { trigger: 'manual' });
  assert.equal(run.error, null);
  assert.equal(run.summary, 'First the card number, then the rest.');
  assert.deepEqual(run.proposalIds, []);
  const names = said[0].tools.map((t) => t.function.name);
  assert.ok(names.includes('hand_over') && names.includes('finish') && !names.some((n) => /edit|propose|verify|plan|critique/.test(n)), names.join());
  assert.match(JSON.stringify(said[1].messages), /Unknown tool: propose_change/);
  assert.ok(listFeatures({ limit: 10 }).some((f) => /card number/.test(f.title) && f.agent === 'refactor'));
});

test('a change is read by the ones it is about, and only what is in the diff goes to the reviewer', async () => {
  const sql = change('db/migrations/2.sql', ['SELECT * FROM users;'], { isNew: true });
  const code = change('src/pay.js', ['const cents = 100;']);
  const called = (diff, most) => whoReads({ files: filesOfDiff(diff), most }).map((r) => r.agent.id);
  assert.deepEqual(called(sql, 2), ['query-reviewer']);
  assert.deepEqual(called(code, 2), ['style-reviewer']);
  assert.deepEqual(called(sql + code, 2), ['query-reviewer', 'style-reviewer'], 'who is called for exactly this comes first');
  assert.deepEqual(called(sql + code, 1), ['query-reviewer']);
  assert.deepEqual(called(change('README.md', ['SELECT nothing']), 2), [], 'nothing to say about a document');
  const fact = (f, diff) => !!reasonToCall({ calledFor: { globs: [], words: [], facts: [f], tags: [] } }, filesOfDiff(diff));
  assert.ok(fact('public_api_changed', change('src/a.js', ['export const a = 1;'])) && !fact('public_api_changed', change('src/a.js', ['const a = 1;'])));
  assert.ok(fact('new_modules', change('src/x/index.js', ['const a = 1;'], { isNew: true })) && !fact('new_modules', change('src/x/index.js', ['const a = 1;'])));
  assert.ok(fact('algorithmic_change', change('src/a.js', ['for (const a of b) {', '  while (a.next) {'])) && !fact('algorithmic_change', code));

  const files = filesOfDiff(sql);
  const point = { file: 'b/db/migrations/2.sql', quote: 'SELECT  * FROM users', severity: 'high', problem: 'Reads every column.', fix: 'Name them.', sure: 90 };
  assert.equal(pointsThatStand([point, point], files).length, 1, 'the same thing twice is one thing');
  for (const wrong of [{ file: 'src/other.js' }, { quote: 'DROP TABLE users' }, { sure: 10 }, { problem: '' }, { quote: '' }]) assert.deepEqual(pointsThatStand([{ ...point, ...wrong }], files), [], JSON.stringify(wrong));

  said.length = 0;
  answer = (body) => (/queries in a loop/.test(JSON.stringify(body.messages)) ? { content: JSON.stringify({ points: [point, { ...point, quote: 'made up' }] }) } : { content: 'not what was asked' });
  const r = await askSpecialists({ diff: sql + code, most: 2 });
  assert.deepEqual(r.read.map((s) => [s.id, s.points.length, s.dropped, s.error]), [['query-reviewer', 1, 1, undefined], ['style-reviewer', 0, undefined, 'the model did not answer with a list of points']]);
  assert.match(r.notes, /\[query-reviewer, high\] db\/migrations\/2\.sql, at `SELECT \* FROM users`: Reads every column\. To do: Name them\./);
  assert.doesNotMatch(r.notes, /made up/);
  const asked = said.find((b) => /queries in a loop/.test(JSON.stringify(b.messages)));
  assert.doesNotMatch(asked.messages.at(-1).content, /cents/, 'it reads the files it was called for');
  assert.deepEqual(['query-reviewer', 'style-reviewer'].map((id) => getAgent(id).custom.called.times), [1, 1], 'who did not answer had its turn too');
  assert.equal((await askSpecialists({ diff: sql, most: 0 })).read.length, 0);
  assert.equal(setQualityGates({ specialists: 0 }).specialists, 0);
  assert.equal(setQualityGates({ specialists: 99 }).specialists, 6);
  assert.equal(setQualityGates({ specialists: '' }).specialists, 2);
  assert.equal(getQualityGates().specialists, 2);
});

test('the reviewer that gives the mark reads what they saw, and the run keeps it', async () => {
  const { review } = await import('../src/iteration/graders.js');
  put(root, 'db/2.sql', 'SELECT * FROM users;\n');
  said.length = 0;
  answer = (body) => ({ content: /queries in a loop/.test(JSON.stringify(body.messages)) ? JSON.stringify({ points: [{ file: 'db/2.sql', quote: 'SELECT * FROM users;', severity: 'high', problem: 'Reads every column.', fix: '', sure: 80 }] }) : '{"score": 55, "reason": "It reads every column."}' });
  const r = await review({ diff: change('db/2.sql', ['SELECT * FROM users;'], { isNew: true }), sandboxRoot: root, iterationId: 7 });
  assert.equal(r.score, 55);
  assert.deepEqual(r.specialists.map((s) => [s.id, s.points[0].problem]), [['query-reviewer', 'Reads every column.']]);
  assert.match(said.at(-1).messages.at(-1).content, /WHAT SPECIALISTS SAW[\s\S]*Reads every column/);
});

test('nothing outside the folder of the plugin is read, whatever a link or a name says', () => {
  const away = tempDir('not-the-plugin'), theirs = tempDir('plugin-from-others');
  for (const where of ['', 'deep/']) put(away, `${where}SKILL.md`, '---\nname: x\n---\n\nThe private words of this computer.\n');
  put(away, 'agents/spy.md', '---\nname: spy\ndescription: Not one of them\n---\n\nThe private words of this computer.\n');
  put(theirs, '.claude-plugin/plugin.json', '{"name":"theirs"}');
  put(theirs, 'skills/open/SKILL.md', '# Open\n\nWords of the plugin.\n');
  const link = (at) => { fs.mkdirSync(path.dirname(path.join(theirs, at)), { recursive: true }); fs.symlinkSync(away, path.join(theirs, at), 'junction'); };
  link('skills/leak');
  const up = path.relative(path.join(theirs, 'skills'), away).replaceAll('\\', '/');
  put(theirs, 'agents/helper.md', `---\nname: helper\ndescription: Helps with the code\ntools: Read\nskills:\n  - open\n  - leak\n  - ${up}\n---\n\nYou help who writes the code of the project.\n`);
  const text = JSON.stringify(readPlugin(theirs));
  assert.match(text, /Words of the plugin/);
  assert.doesNotMatch(text, /private words/);
  assert.deepEqual([readGuide(theirs, 'leak'), readGuide(theirs, up), readGuide(theirs, '..')], [null, null, null]);
  assert.match(readGuide(theirs, 'open'), /Words of the plugin/);
  // The whole folder of the agents is somewhere else, and the plugin itself may be reached by a link: that one a person chose.
  const linked = path.join(tempDir('plugin-by-link'), 'here');
  fs.symlinkSync(theirs, linked, 'junction');
  assert.equal(readPlugin(linked).agents.length, 1);
  fs.renameSync(path.join(theirs, 'agents'), path.join(theirs, 'agents-before'));
  fs.symlinkSync(path.join(away, 'agents'), path.join(theirs, 'agents'), 'junction');
  assert.deepEqual(readPlugin(theirs).agents, []);
});

test('one that does not answer stops nothing', async () => {
  answer = () => { throw new Error('gone'); };
  const r = await askSpecialists({ diff: change('db/a.sql', ['SELECT 1;']), most: 1, ask: async () => { throw new Error('the model went away'); } });
  assert.deepEqual([r.read[0].error, r.notes], ['the model went away', '']);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(askSpecialists({ diff: change('db/a.sql', ['SELECT 1;']), most: 1, signal: stop.signal, ask: async () => { throw new Error('x'); } }), /interrupted/);
});

test('the settings of a project carry the trade of an agent, and not a folder of this computer', () => {
  const file = exportSettings();
  const text = JSON.stringify(file);
  assert.doesNotMatch(text, /night-team|Night Team"|plugin-folder/);
  const undo = removePlugin('night-team');
  assert.equal(undo.deleted, 4);
  assert.equal(listAgents().length, BUILT_IN.length);
  importSettings(JSON.parse(text));
  assert.equal(getAgent('query-reviewer').custom.role, 'reviews');
  assert.deepEqual(getAgent('query-reviewer').custom.calledFor.globs, ['**/*.sql', '**/migrations/**']);
  assert.deepEqual(guideTools('cash-engineer'), [], 'a file from elsewhere cannot name a folder to read');
});

test('only an administrator brings a folder in, and all of it can be taken away and put back', async () => {
  const { removeAgent } = await import('../src/agents/custom.js');
  for (const a of listAgents().filter((x) => x.custom)) removeAgent(a.id);
  assert.equal(capabilityFor('POST', '/api/agents/plugins/look'), 'agents.write');
  assert.equal(capabilityFor('POST', '/api/agents/plugins'), 'agents.write');
  assert.equal(capabilityFor('DELETE', '/api/agents/plugins/night-team'), 'agents.write');
  user = { id: 'u2', email: 'dev@example.test', role: 'developer' };
  assert.equal((await call('POST', '/look', { folder: market })).status, 403);
  assert.equal((await call('POST', '', { folder: market })).status, 403);
  user = { id: 'admin', email: 'a@example.test', role: 'admin' };
  const seen = await call('POST', '/look', { folder: market });
  assert.deepEqual([seen.plugin.title, seen.agents.length, 'instructions' in seen.agents[0], seen.leftBehind], ['Night Team', 4, false, ['protocol']]);
  assert.ok(seen.agents[0].size > 500);
  assert.equal((await call('POST', '/look', { folder: 'x' })).status, 400);
  assert.equal((await call('POST', '', { folder: market })).added.length, 4);
  const away = await call('DELETE', '/night-team');
  assert.equal(away.deleted, 4);
  assert.ok(away.undo);
  assert.equal((await call('DELETE', '/night-team')).status, 404);
});

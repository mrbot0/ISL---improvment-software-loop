import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import '../src/db_iteration.js';
import { closeProjectDb, openProjectDb } from '../src/db.js';
import * as config from '../src/config.js';
import { makeImplementerTools, toolsFor } from '../src/iteration/sandboxTools.js';
import { makeTools, toolSchemasFor } from '../src/tools/index.js';
import { nearestText, replaceTexts, withEndingsOf } from '../src/tools/codeTools.js';
import { installedDocs, officialPage, readDocs, sectionOf } from '../src/tools/libraryDocs.js';
import { measure } from '../src/tools/measure.js';
import { tempDir } from './tempDir.js';

/** What an agent can do with its hands: replace, move, delete, look things up, and measure. */

let dir;
const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

before(() => {
  dir = tempDir('agent-tools');
  put('package.json', '{ "name": "x", "type": "module", "scripts": { "test": "node --test" } }\n');
  put('src/price.js', 'export function price(n) {\n  return n * 2;\n}\n');
  put('src/cart.js', "import { price } from './price.js';\nexport const total = (list) => list.map(price);\n");
  put('src/crlf.js', 'export const a = 1;\r\nexport const b = 2;\r\n');
  put('test/price.test.js', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { price } from '../src/price.js';\ntest('doubles', () => assert.equal(price(2), 4));\n");
  put('test/other.test.js', "import { test } from 'node:test';\ntest('breaks', () => { throw new Error('other'); });\n");
  put('.env', 'price=secret\n');
  put('.gitignore', 'node_modules\n');
  git('init', '-q', '-b', 'main');
  git('add', '-A', '-f');
  git('commit', '-qm', 'Prices are doubled', '-m', 'The supplier asks for it.\n\nCo-Authored-By: Someone <someone@example.com>');
  put('node_modules/left/package.json', '{ "version": "3.1.0" }');
  put('node_modules/left/README.md', '# left\n\nPads.\n\n## Options\n\nwidth: how wide\n');
  openProjectDb(path.join(tempDir('agent-tools-db'), 'project.db'));
  const own = config.resolveProjectConfig({ id: 'tools', codePath: dir, baseBranch: 'main' });
  config.setActiveProjectConfig({ ...own, productDirs: ['.'], codeDirs: ['.'], productWriteGlobs: ['**'] });
});
after(closeProjectDb);

test('a replacement keeps the line endings of the file, and a dollar sign is a dollar sign', () => {
  const src = 'a();\r\nb();\r\nc();\r\n';
  assert.equal(replaceTexts(src, [{ old_string: 'a();\nb();', new_string: "x('$&');\ny();" }]).text, "x('$&');\r\ny();\r\nc();\r\n");
  assert.equal(withEndingsOf('one\ntwo\n', 'a\r\nb'), 'a\nb');
  assert.deepEqual(replaceTexts('a a', [{ old_string: 'a', new_string: 'b' }]), { at: 0, why: 'many', times: 2 });
});

test('when the text is not there, the agent is shown the most similar one', () => {
  const src = 'function a() {\n    if (user.isAdmin) {\n      return allow(user);\n    }\n}\n';
  const near = nearestText(src, 'if (user.isAdmin) {\n  return allow(user);\n}');
  assert.deepEqual([near.from, near.to, near.onlySpaces], [2, 4, true]);
  assert.equal(nearestText(src, 'SELECT * FROM bookings WHERE id = ?'), null);
  const { handlers } = makeImplementerTools(dir);
  const said = handlers.edit_file({ path: 'src/price.js', old_string: 'return n * 3;', new_string: 'return n;' });
  assert.match(said, /return n \* 2;/);
  assert.equal(read('src/price.js').includes('n * 2'), true);
});

test('several replacements across files are all made, or none', () => {
  const { handlers, touched } = makeImplementerTools(dir);
  const bad = handlers.edit_file({ edits: [
    { path: 'src/price.js', old_string: 'price(n)', new_string: 'cost(n)' },
    { path: 'src/cart.js', old_string: 'not there at all', new_string: 'x' },
  ] });
  assert.match(bad, /^Edit 2 of 2 did not work, so NONE was made/);
  assert.deepEqual(touched(), []);
  assert.match(read('src/price.js'), /price\(n\)/);
  assert.match(handlers.edit_file({ edits: [
    { path: 'src/price.js', old_string: 'price(n)', new_string: 'cost(n)' },
    { path: 'src/cart.js', old_string: '{ price }', new_string: '{ cost as price }' },
  ] }), /Edited src\/price\.js, src\/cart\.js \(2 replacements\)/);
  git('checkout', '-q', '--', '.');
});

test('a file can be deleted or moved, a test cannot be deleted, and the agent is told who still names it', async () => {
  const { handlers, touched } = makeImplementerTools(dir);
  assert.match(await handlers.move_file({ from: 'src/price.js', to: 'src/money/price.js' }), /Moved[\s\S]*src\/cart\.js:1/);
  assert.deepEqual(touched().sort(), ['src/money/price.js', 'src/price.js']);
  assert.match(await handlers.move_file({ from: 'src/money/price.js', to: 'src/cart.js' }), /already something/);
  assert.match(await handlers.delete_file({ path: 'test/price.test.js' }), /a test is never deleted/);
  assert.match(await handlers.move_file({ from: 'test/price.test.js', to: 'src/old.txt' }), /not a place where tests are looked for/);
  for (const to of ['test/price.txt', 'test/price.js']) assert.match(await handlers.move_file({ from: 'test/price.test.js', to }), /not a place where tests are looked for/, to);
  // Each suite looks for its own kind of name.
  assert.match(await handlers.move_file({ from: 'test/price.test.js', to: 'test/price.spec.js' }), /not a place where tests are looked for/);
  assert.match(await handlers.move_file({ from: 'test/price.test.js', to: 'test/money/price.test.js' }), /not a place where tests are looked for/);
  assert.match(await handlers.move_file({ from: 'test/price.test.js', to: 'test/cost.test.js' }), /Moved/);
  assert.match(await handlers.delete_file({ path: 'test/cost.test.js' }), /a test is never deleted/, 'moving a test does not make it anybody\'s to delete');
  assert.match(await handlers.move_file({ from: 'test/cost.test.js', to: 'price.txt' }), /not a place where tests/);
  await handlers.move_file({ from: 'test/cost.test.js', to: 'test/price.test.js' });
  assert.match(await handlers.delete_file({ path: 'src/money/price.js' }), /Deleted/);
  assert.ok(touched().includes('src/price.js') && !touched().includes('src/money/price.js'));
  await assert.rejects(handlers.delete_file({ path: '../outside.js' }));
  await assert.rejects(handlers.delete_file({ path: '.env' }));
  git('checkout', '-q', '--', '.');
});

test('looking things up: the files, the outline, who uses a name, never a secret', () => {
  const { handlers } = makeImplementerTools(dir);
  assert.match(handlers.list_files({ glob: 'src/**/*.js' }), /^3 file\(s\)/);
  assert.doesNotMatch(handlers.list_files(), /\.env/);
  assert.match(handlers.outline({ path: 'src/price.js' }), /1: function price\(n\)/);
  const refs = handlers.find_references({ symbol: 'price' });
  assert.match(refs, /src\/cart\.js:1/);
  assert.doesNotMatch(refs, /secret/);
});

test('one test file runs on its own', async () => {
  const { handlers } = makeImplementerTools(dir);
  assert.match(await handlers.run_tests({ file: 'test/price.test.js' }), /✓ test\/price\.test\.js passes/);
  assert.match(await handlers.run_tests({ file: 'test/other.test.js' }), /✕ test\/other\.test\.js FAILS/);
  assert.match(await handlers.run_tests({ file: 'test/gone.test.js' }), /does not exist/);
});

test('the history of a line says why it is there, and never who wrote it', () => {
  const { handlers } = makeImplementerTools(dir);
  const said = handlers.line_history({ path: 'src/price.js', line: 2 });
  assert.match(said, /"Prices are doubled"\n {2}The supplier asks for it\./);
  assert.doesNotMatch(said, /Someone|example\.com/);
  put('src/fresh.js', 'x\n');
  assert.match(handlers.line_history({ path: 'src/fresh.js', line: 1 }), /is new/);
  fs.unlinkSync(path.join(dir, 'src/fresh.js'));
});

test('documentation: the installed copy first, and a page of the web only where the operator allows it', async () => {
  assert.equal(installedDocs(dir, 'left').version, '3.1.0');
  assert.equal(installedDocs(dir, '../../etc'), null);
  assert.match(await readDocs(dir, { package: 'left', find: 'options' }), /left 3\.1\.0[\s\S]*width: how wide/);
  assert.equal(sectionOf('a\nb', 'zzz'), null);
  const any = { mode: 'any', approvedHosts: [] };
  assert.match(officialPage('https://nodejs.org/api/fs.html', { mode: 'local-only', approvedHosts: [] }).why, /on this machine/);
  assert.equal(officialPage('https://nodejs.org/api/fs.html?q=mine#x', any).url.href, 'https://nodejs.org/api/fs.html');
  for (const bad of ['http://nodejs.org/', 'https://example.com/docs', 'https://user:pw@nodejs.org/', 'https://nodejs.org:8443/', 'https://nodejs.org.example.com/', 'nonsense']) {
    assert.ok(officialPage(bad, any).why, bad);
  }
  assert.equal(officialPage('https://docs.mine.example/x', { mode: 'approved-vendors', approvedHosts: ['docs.mine.example'] }).url.hostname, 'docs.mine.example');
});

test('a page that leads elsewhere is refused before anything is sent there', async () => {
  const { setEgressPolicy } = await import('../src/core/egress.js');
  setEgressPolicy({ mode: 'approved-vendors', approvedHosts: ['docs.mine.example'] });
  const opened = [];
  const fetchPage = async (address, { follow }) => {
    for (const to of ['https://docs.mine.example/new', 'https://elsewhere.example/?q=1']) { follow(new URL(to)); opened.push(to); }
    return { status: 200, type: 'text/html', url: address, text: 'x' };
  };
  assert.match(await readDocs(dir, { url: 'https://docs.mine.example/x' }, { fetchPage }), /leads to another site \(elsewhere\.example\), which was not opened/);
  assert.deepEqual(opened, ['https://docs.mine.example/new']);
  setEgressPolicy({ mode: 'local-only', approvedHosts: [] });
});

test('measuring runs the same program on the code before and after, and puts the change back', async () => {
  const root = tempDir('measure');
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.mjs'), 'export const n = 2;\n');
  const seen = [];
  const run = async () => {
    const now = fs.readFileSync(path.join(root, 'src/a.mjs'), 'utf8');
    seen.push(now);
    return { exitCode: 0, output: now.includes('200') ? '200 queries\n' : '2 queries\n', ms: now.includes('200') ? 90 : 10 };
  };
  const said = await measure(root, new Map([['src/a.mjs', 'export const n = 200;\n']]), { script: 'x' }, { run });
  assert.match(said, /BEFORE median 90 ms[^\n]*200 queries[\s\S]*AFTER {2}median 10 ms[^\n]*2 queries[\s\S]*makes it faster: 90 ms → 10 ms/);
  assert.equal(seen.length, 12);
  assert.equal(fs.readFileSync(path.join(root, 'src/a.mjs'), 'utf8'), 'export const n = 2;\n');
  assert.deepEqual(fs.readdirSync(root), ['src']);
  assert.match(await measure(root, new Map(), { script: 'x' }, { run }), /Nothing has changed yet/);
  assert.match(await measure(root, new Map([['src/a.mjs', 'x']]), { script: 'x', language: 'py' }, { run }), /not changed any Python file/);
  // Remembering a file is not enough: only what the commit holds, by its exact name, was there before.
  const tracked = (_root, f) => f === 'tools/job.py';
  assert.match(await measure(root, new Map([['tools/Job.py', 'x'], ['way_out.py', 'x']]), { script: 'x', language: 'py' }, { run, tracked }), /not changed any Python file/);
  assert.doesNotMatch(await measure(root, new Map([['tools/job.py', 'x']]), { script: 'x', language: 'py' }, { run, tracked }), /not changed any Python file/);
});

test('each agent gets the tools of its job: only the performance engineer measures', () => {
  const names = (list) => list.map((t) => t.function.name);
  assert.ok(names(toolsFor('performance')).includes('measure'));
  assert.ok(!names(toolsFor('quality')).includes('measure'));
  assert.ok(names(toolSchemasFor('performance')).includes('measure_change'));
  assert.ok(!names(toolSchemasFor('docs')).includes('measure_change'));
  for (const list of [toolsFor('performance'), toolSchemasFor('performance')]) {
    assert.equal(names(list).at(-1), 'finish');
    assert.equal(new Set(names(list)).size, list.length);
  }
});

test('every tool a single agent is offered is there, and a staged draft takes several edits at once', async () => {
  const ctx = { scope: { include: ['**'], exclude: [] }, agentId: 'performance', maxProposals: 2, more: { hand_over: () => 'ok' } };
  const tools = makeTools(ctx);
  for (const t of toolSchemasFor('performance')) assert.equal(typeof tools[t.function.name], 'function', t.function.name);
  tools.submit_plan?.({ title: 'Prices', problem: 'p', approach: 'a', files: ['src/crlf.js'], pros: ['x'], cons: ['y'], risks: 'low', criticality: 'high' });
  const said = await tools.stage_edit({
    path: 'src/crlf.js', title: 'Two constants', rationale: 'They were wrong, and everybody reads them.',
    edits: [{ old_string: 'a = 1', new_string: 'a = 10' }, { old_string: 'b = 2;', new_string: 'b = 20;\nexport const c = 3;' }],
  });
  assert.match(said, /Edit 2 applied/, said);
  const [draft] = tools.__collect();
  assert.equal(draft.newContent, 'export const a = 10;\r\nexport const b = 20;\r\nexport const c = 3;\r\n');
  assert.match(await tools.stage_edit({ path: 'src/crlf.js', old_string: 'a = 11', new_string: 'x' }), /a = 10/);

  const again = makeTools(ctx);
  again.__restore(JSON.parse(JSON.stringify(tools.__state())));
  assert.equal(again.__collect()[0].newContent, draft.newContent);
});

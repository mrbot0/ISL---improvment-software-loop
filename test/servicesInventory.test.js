import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** What ISL says of the services of a project, in any language. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-services-'));
process.env.ISL_DATA_DIR = path.join(tmp, 'data');

const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { integrationBacklog, inventoryServices } = await import('../src/services/inventory.js');

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function project(name, files) {
  const root = path.join(tmp, name);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  setActiveProjectConfig(resolveProjectConfig({ id: name, codePath: root, baseBranch: 'main' }));
  const inv = inventoryServices();
  return { ...inv, by: Object.fromEntries(inv.services.map((s) => [s.name, s])) };
}

test('a service is recognised in the language it is written in', () => {
  const { by, totals } = project('poly', {
    'services/go/go.mod': 'module x', 'services/go/cmd/api/main.go': 'package main\n', 'services/go/store_test.go': '',
    'services/java/pom.xml': '', 'services/java/src/main/java/acme/App.java': 'class App {}\n',
    'services/rust/Cargo.toml': '', 'services/rust/src/main.rs': 'fn main() {}\n',
    'services/py/requirements.txt': '', 'services/py/worker.py': 'x = 1\n', 'services/py/tests/test_worker.py': '',
    'services/proxy/Dockerfile': 'FROM nginx\n', 'services/proxy/nginx.conf': '',
  });
  assert.deepEqual(Object.values(by).map((s) => [s.name, s.language, s.state]), [
    ['go', 'Go', 'implemented'], ['java', 'Java', 'implemented'], ['proxy', 'Docker', 'implemented'], ['py', 'Python', 'implemented'], ['rust', 'Rust', 'implemented'],
  ]);
  assert.deepEqual([totals.findings, totals.scaffolds], [0, 0]);
  assert.deepEqual([by.go.files, by.go.hasTests, by.py.hasTests, by.rust.hasTests], [1, true, true, false]);
  assert.equal(by.java.entry, 'src/main/java/acme/App.java');
});

test('a service nobody analysed has no score, and does not raise the average', () => {
  const mixed = project('mixed', {
    'services/go/main.go': 'package main\n', 'services/web/index.js': 'fetch(url);\n', 'services/clean/index.js': 'export const a = 1;\n',
  });
  assert.deepEqual(['health' in mixed.by.go, mixed.by.go.checked], [false, false]);
  assert.deepEqual([mixed.by.web.health, mixed.by.clean.health], [88, 100]);
  assert.equal(mixed.health, 94);
  assert.equal(project('unread', { 'services/go/main.go': 'package main\n' }).health, null);
  assert.equal(project('none', { 'src/a.go': '' }).health, null);
  const partly = project('partly', { 'services/go/main.go': '', 'services/go/b.go': '', 'services/go/hook.js': 'fetch(url);\n' });
  assert.deepEqual([partly.by.go.checked, partly.by.go.health, partly.health], [false, 88, 88]);
});

test('a folder with nothing to run in it is still a hole', () => {
  const { by, health } = project('holes', { 'services/paper/README.md': '', 'services/setup/package.json': '{}', 'services/setup/Dockerfile': '', 'services/ok/index.js': 'export const a = 1;\n' });
  assert.deepEqual([by.paper.state, by.setup.state, by.ok.state], ['empty', 'scaffold', 'implemented']);
  assert.deepEqual([by.paper.health, by.setup.health], [0, 0]);
  assert.equal(by.setup.findings[0].kind, 'not_implemented');
  assert.equal(health, 33);
});

test('the inventory follows the active project', () => {
  project('first', { 'services/one/index.js': '' });
  assert.deepEqual(Object.keys(project('second', { 'services/two/index.js': '' }).by), ['two']);
});

test('who calls whom is read in every language', () => {
  const { by } = project('mesh', { 'services/a/main.go': 'get(os.Getenv("SEARCH_URL"))\n', 'services/search/app.py': 'x = 1\n' });
  assert.deepEqual(by.a.dependsOn, ['search']);
});

test('the texts fit any product: nothing about charging customers', () => {
  project('retry', { 'services/x/index.js': 'async function go() { return withRetry(() => transfer(a, b)); }\n' });
  const [task] = integrationBacklog(5);
  assert.equal(task.priority, 95);
  assert.match(task.title, /^x: .*not safe to repeat/);
  assert.doesNotMatch(task.title + task.description, /charge|customer|refund|payment|booking/i);
});

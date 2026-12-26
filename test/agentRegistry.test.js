import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../src/db_iteration.js';
import { openProjectDb, initCoreSchema, closeProjectDb, listAgents, updateAgent } from '../src/db.js';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { buildAgentDefs, boundaryFor, seedAgents } from '../src/agents/registry.js';
import { TOOL_SCHEMAS } from '../src/tools/index.js';

let dir;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-registry-'));
  fs.mkdirSync(path.join(dir, 'repo', 'lib', 'rates'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'repo', 'lib', 'rates', 'a.go'), 'package rates\n');
  openProjectDb(path.join(dir, 'p.sqlite'));
  initCoreSchema();
  setActiveProjectConfig(resolveProjectConfig({ id: 'one', codePath: path.join(dir, 'repo') }));
});

after(() => {
  closeProjectDb();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

test('no agent is told to use a tool it does not have', () => {
  const available = new Set(TOOL_SCHEMAS.map((t) => t.function.name));
  // Every tool name in ISL, those of the implementer included: the prompts are written by hand.
  const known = ['search_knowledge', 'edit_file', 'write_file', 'run_tests', ...available];
  for (const def of buildAgentDefs()) {
    for (const name of known) {
      if (new RegExp(`\\b${name}\\b`).test(def.systemPrompt)) assert.ok(available.has(name), `${def.id} is told to call ${name}`);
    }
  }
});

test('every role says what it never does and to whom it hands over', () => {
  const ids = buildAgentDefs().map((d) => d.id);
  for (const def of buildAgentDefs()) {
    assert.match(def.systemPrompt, /WHERE YOUR ROLE STOPS/, def.id);
    const targets = [...boundaryFor(def.id).matchAll(/^- to (\w+): /gm)].map((m) => m[1]);
    assert.ok(targets.length >= 2, `${def.id} names nobody to hand over to`);
    for (const to of targets) assert.ok(ids.includes(to) && to !== def.id, `${def.id} hands over to ${to}`);
  }
  assert.equal(boundaryFor('nobody'), '');
});

test('the roles fit any project: no prompt assumes a stack', () => {
  const stack = /\b(prisma|react|express|terraform|redis|npm|docker-compose|i18next|package\.json|backend|microservices?|booking|jsx)\b/i;
  for (const def of buildAgentDefs()) {
    for (const text of [def.description, def.objective, def.systemPrompt]) {
      assert.equal(stack.exec(text)?.[0], undefined, `${def.id} assumes a stack`);
    }
    assert.equal(def.emoji, undefined);
  }
});

test('the operator can narrow an agent to a folder and keep it after a restart', () => {
  seedAgents();
  updateAgent('quality', { scope: { include: ['lib/rates/**'], exclude: [] } });
  assert.deepEqual(seedAgents().repaired, [], 'nothing here is out of date');
  assert.deepEqual(listAgents().find((a) => a.id === 'quality').scope.include, ['lib/rates/**']);
});

test('a scope on a folder that is not there any more goes back to the default', () => {
  updateAgent('quality', { scope: { include: ['old/place/**'], exclude: [] } });
  assert.deepEqual(seedAgents().repaired, ['quality']);
});

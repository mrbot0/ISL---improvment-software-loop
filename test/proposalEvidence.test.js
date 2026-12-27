import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../src/db_iteration.js';
import { closeProjectDb, db, initCoreSchema, openProjectDb } from '../src/db.js';
import { addFeature, startIteration, startTask, updateIteration } from '../src/db_iteration.js';
import { evidenceFromHistory, fragileFiles } from '../src/iteration/proposalEvidence.js';

/** What whoever writes the backlog is told about the past: measured numbers, in the language of the prompt. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-evidence-'));
openProjectDb(path.join(tmp, 'p.sqlite'));
initCoreSchema();
test.after(() => { closeProjectDb(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('a project with no history is told nothing', () => {
  assert.equal(evidenceFromHistory(), '');
});

test('the history of the project is told in English, with its numbers', () => {
  for (const status of ['rolled_back', 'error', 'committed']) {
    const it = startIteration('loop', 'base');
    startTask(it, { kind: 'improvement', title: 't', area: 'core', agent: 'quality', files: ['core/pay.go'] });
    updateIteration(it, { status });
  }
  for (const n of [1, 2, 3]) addFeature({ title: `Idea ${n}`, source: 'research' });
  db.exec("UPDATE features SET status = 'deferred', failures = 2 WHERE title = 'Idea 1'; UPDATE features SET status = 'done' WHERE title = 'Idea 2'");

  assert.deepEqual(fragileFiles(), [{ path: 'core/pay.go', attempts: 3, failed: 2, rate: 67 }]);
  const text = evidenceFromHistory();
  assert.match(text, /core\/pay\.go: 3 attempts, 2 undone \(67%\)/);
  assert.match(text, /research: 1 of 3 completed \(33%\)/);
  assert.match(text, /Idea 1 \(2 failures\)/);
  assert.doesNotMatch(text, /[àèéìòù]|\b(tentativi|annullati|completati|fallimenti|che|della|non)\b/i);
});

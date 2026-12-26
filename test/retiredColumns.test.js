import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../src/db_iteration.js';
import { closeProjectDb, db, getAgent, initCoreSchema, openProjectDb, upsertAgent } from '../src/db.js';

/** What nothing reads any more is not written either, and a database that still has it goes on working. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-retired-'));
test.after(() => { closeProjectDb(); fs.rmSync(tmp, { recursive: true, force: true }); });
const agent = { id: 'a', name: 'A', description: '', objective: '', systemPrompt: '', scope: [], enabled: true };

test('a new database has no emoji column and no golden surface', () => {
  openProjectDb(path.join(tmp, 'new.sqlite'));
  initCoreSchema();
  assert.ok(!db.prepare('PRAGMA table_info(agents)').all().some((c) => c.name === 'emoji'));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'golden_surface'").get().n, 0);
  upsertAgent(agent);
  assert.ok(!('emoji' in getAgent('a')));
});

test('an old database keeps its column, and agents are still read and saved', () => {
  db.exec("ALTER TABLE agents ADD COLUMN emoji TEXT NOT NULL DEFAULT ''; UPDATE agents SET emoji = 'x'");
  initCoreSchema();
  upsertAgent({ ...agent, name: 'Renamed' });
  upsertAgent({ ...agent, id: 'b' });
  assert.deepEqual([getAgent('a').name, getAgent('b').id, 'emoji' in getAgent('a')], ['Renamed', 'b', false]);
});

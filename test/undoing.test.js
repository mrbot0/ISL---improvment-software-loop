import './tempDir.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/db_iteration.js';
import { openProjectDb } from '../src/db.js';
import { tempDir } from './tempDir.js';
import path from 'node:path';
import { addFeature, deleteFeature, dismissAllProblemRuns, getFeature, listAgainRuns, listProblemRuns, splitFeature, startIteration, updateFeatures, updateIteration } from '../src/db_iteration.js';
import { deleteMemory, editMemory, listMemory, pinMemory, remember } from '../src/memory/memoryDb.js';
import { gone, keepForUndo, undo } from '../src/platform/undo.js';

openProjectDb(path.join(tempDir('undoing'), 'p.db'));
const me = { id: 'u1' };

test('an entry deleted by mistake comes back whole, with its stages and its number', () => {
  const id = addFeature({ title: 'Export the invoices', description: 'As CSV', area: 'backend', priority: 71, source: 'manager' });
  splitFeature(id, [{ title: 'Write the file' }, { title: 'Offer the download' }]);
  const before = getFeature(id);
  const answer = gone({ user: me }, deleteFeature(id));
  assert.equal(answer.deleted, 3);
  assert.equal(getFeature(id), null);
  undo(me, answer.undo);
  assert.deepEqual(getFeature(id), before);
  assert.throws(() => undo(me, answer.undo), (e) => e.status === 410, 'only once');
});

test('the way back belongs to who made the change, and nothing deleted gives nothing to undo', () => {
  const token = keepForUndo(me, () => assert.fail('somebody else used it'));
  assert.throws(() => undo({ id: 'u2' }, token), (e) => e.status === 410);
  assert.deepEqual(gone({ user: me }, deleteFeature(999999)), { deleted: 0, undo: null });
});

test('several entries change together, and go back to what each one was', () => {
  const [a, b] = [addFeature({ title: 'One', area: 'docs', priority: 10 }), addFeature({ title: 'Two', area: 'backend', priority: 90 })];
  const { changed, putBack } = updateFeatures([a, b, 424242], { status: 'deferred', priority: 300, area: ' frontend ' });
  assert.equal(changed, 2);
  assert.deepEqual([a, b].map((id) => { const f = getFeature(id); return [f.status, f.priority, f.area]; }), [['deferred', 100, 'frontend'], ['deferred', 100, 'frontend']]);
  putBack();
  assert.deepEqual([a, b].map((id) => { const f = getFeature(id); return [f.status, f.priority, f.area]; }), [['pending', 10, 'docs'], ['pending', 90, 'backend']]);
  assert.throws(() => updateFeatures([a], { status: 'whatever' }));
  assert.throws(() => updateFeatures([a], { priority: 'high' }));
});

test('a list of bad runs that was cleared can be filled again', () => {
  const id = startIteration('test');
  updateIteration(id, { status: 'error', error: 'boom' });
  const off = dismissAllProblemRuns();
  assert.ok(off.includes(id));
  assert.equal(listProblemRuns({}).some((r) => r.id === id), false);
  listAgainRuns(off);
  assert.equal(listProblemRuns({}).some((r) => r.id === id), true);
});

test('a lesson corrected by a person keeps their words when the same thing happens again', () => {
  const id = remember({ scope: 'agent:tests', kind: 'pitfall', title: 'Do not mock the clock', content: 'wrong advice', source: 'lesson:clock' });
  editMemory(id, { title: 'Use the fake clock', content: 'Call useFakeTimers before the import.' });
  remember({ scope: 'agent:tests', kind: 'pitfall', title: 'Use the fake clock', content: 'wrong advice, longer than what the person wrote about the clock', source: 'lesson:clock' });
  const m = listMemory({}).find((x) => x.id === id);
  assert.equal(m.content, 'Call useFakeTimers before the import.');
  assert.equal(m.uses, 2);
  const other = remember({ scope: 'agent:tests', kind: 'pitfall', title: 'Another thing entirely', content: 'x', source: 'operator' });
  assert.throws(() => editMemory(other, { title: 'Use the fake clock' }), (e) => e.status === 409);
  assert.throws(() => editMemory(other, { kind: 'rumour' }));
  assert.throws(() => editMemory(987654, { title: 'x' }), (e) => e.status === 404);
  pinMemory(id, true);
  const away = deleteMemory(id);
  assert.equal(listMemory({}).some((x) => x.id === id), false);
  away.putBack();
  assert.deepEqual(listMemory({}).find((x) => x.id === id).pinned, true);
});

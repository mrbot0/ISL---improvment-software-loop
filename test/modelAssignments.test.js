import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeProjectDb, db, initCoreSchema, openProjectDb, setSetting } from '../src/db.js';
import { finishTask, startIteration, startTask, updateIteration } from '../src/db_iteration.js';
import { buildAgentDefs } from '../src/agents/registry.js';
import { modelFor, setModelOverrides } from '../src/config.js';
import { detectModels } from '../src/core/models.js';
import { guardEgress, locateModel } from '../src/core/egress.js';
import * as MA from '../src/core/modelAssignments.js';
import { agentModelStats } from '../src/core/modelOutcomes.js';
import { runWithEscalation } from '../src/iteration/parallelImplementer.js';

let dir; const realFetch = globalThis.fetch;
const GB = 1e9;
os.totalmem = () => 64 * GB; // which models fit depends on it, and it is not what is tried here

/** A fake Ollama: what `/api/tags` and `/api/show` would say about these models. */
function install(list) {
  globalThis.fetch = async (url, init) => {
    const u = String(url); const json = (body) => ({ ok: true, json: async () => body });
    if (u.endsWith('/api/tags')) return json({ models: list.map((m) => ({ name: m.id, size: (m.gb ?? m.b * 0.6) * GB, modified_at: `${m.id}-${m.tools}`, details: { parameter_size: `${m.b}B` }, ...(m.remote ? { remote_host: 'https://ollama.com:443', remote_model: m.id } : {}) })) });
    if (u.endsWith('/api/show')) { const m = list.find((x) => x.id === JSON.parse(init.body).model); return json({ capabilities: ['completion', ...(m.tools === false ? [] : ['tools'])], model_info: { 'x.context_length': 32768 } }); }
    if (u.endsWith('/api/ps')) return json({ models: [] });
    throw new Error(`unexpected ${u}`);
  };
  return detectModels();
}

/** `n` finished tasks of `agent` on `model`. */
function history(agent, model, { landed = 0, failed = 0 }) {
  for (const [n, ok] of [[landed, true], [failed, false]]) for (let i = 0; i < n; i++) {
    const it = startIteration('main', 'work');
    const t = startTask(it, { title: 't', kind: 'improvement', agent, area: 'backend', files: [] });
    MA.recordAttempt({ taskId: t, iterationId: it, model });
    finishTask(t, ok ? 'done' : 'failed', '', []);
    updateIteration(it, { status: ok ? 'committed' : 'empty' });
  }
}

before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-assign-')); openProjectDb(path.join(dir, 'p.sqlite')); initCoreSchema(); });
after(() => { globalThis.fetch = realFetch; closeProjectDb(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  for (const t of ['model_attempts', 'tasks', 'iterations', 'model_assignment_log']) db.exec('DELETE FROM ' + t);
  setSetting('modelAssignments', {}); setModelOverrides({ default: 'base:8b' });
});

test('every improvement agent has exactly one manager', () => {
  const owned = Object.values(MA.OWNERS).flat();
  assert.deepEqual([...owned].sort(), buildAgentDefs().map((a) => a.id).sort());
  assert.equal(new Set(owned).size, owned.length);
});

test('with one model installed nothing changes', async () => {
  await install([{ id: 'base:8b', b: 8 }]);
  MA.reviewAssignments('Security');
  assert.equal(MA.modelForAgent('security').model, modelFor('implement'));
  assert.equal(MA.assignmentsSnapshot().history.length, 0, 'and no change is logged');
});

test('a manager gives a code agent a code model of the same size, but leaves prose alone', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'some-coder:8b', b: 8 }]);
  for (const m of Object.keys(MA.OWNERS)) MA.reviewAssignments(m);
  const sec = MA.modelForAgent('security');
  assert.deepEqual([sec.model, sec.source, sec.by], ['some-coder:8b', 'manager', 'Security']);
  assert.equal(MA.modelForAgent('docs').model, 'base:8b');
});

test('two models that cannot be in memory together are not used in turn on a hunch', async () => {
  await install([{ id: 'base:8b', b: 8, gb: 5 }, { id: 'some-coder:8b', b: 8, gb: 5 }]);
  const [d] = MA.reviewAssignments('Security', { memoryBytes: 12 * GB });
  assert.equal(MA.modelForAgent('security').model, 'base:8b');
  assert.match(d.reason, /cannot hold both/);
  MA.reviewAssignments('Security', { memoryBytes: 16 * GB });
  assert.equal(MA.modelForAgent('security').model, 'some-coder:8b');
});

test('a smaller code model is not preferred on a hunch', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'tiny-coder:4b', b: 4 }]);
  MA.reviewAssignments('Security');
  assert.equal(MA.modelForAgent('security').model, 'base:8b');
});

test('a model that keeps failing an agent is replaced by the next size up, for that agent only', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'mid:14b', b: 14 }, { id: 'big:30b', b: 30, gb: 1 }]);
  history('tests', 'base:8b', { failed: 4 });
  MA.reviewAssignments('Quality');
  assert.equal(MA.modelForAgent('tests').model, 'mid:14b');
  assert.equal(MA.modelForAgent('quality').model, 'base:8b');
  const [h] = MA.assignmentsSnapshot().history;
  assert.deepEqual([h.agent, h.decided_by, h.kind], ['tests', 'Quality', 'escalated']);
  assert.match(h.reason, /0 of 4 landed/);
});

test('one failure is an accident, not a trend', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'mid:14b', b: 14 }]);
  history('tests', 'base:8b', { failed: 1 });
  MA.reviewAssignments('Quality');
  assert.equal(MA.modelForAgent('tests').model, 'base:8b');
});

test('a model with a better record on this agent wins', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'other:9b', b: 9 }]);
  history('docs', 'base:8b', { landed: 3, failed: 2 });
  history('docs', 'other:9b', { landed: 9 });
  MA.reviewAssignments('Context');
  assert.equal(MA.modelForAgent('docs').model, 'other:9b');
});

test('nothing stronger installed: the agent keeps working and the manager asks for a model', async () => {
  await install([{ id: 'base:8b', b: 8 }]);
  history('tests', 'base:8b', { failed: 5 });
  const d = MA.reviewAssignments('Quality').find((x) => x.agent === 'tests');
  assert.equal(d.model, 'base:8b');
  assert.match(d.advice, /stronger model/);
});

test('an assigned model that disappears is replaced at once, without an error', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'some-coder:8b', b: 8 }]);
  MA.reviewAssignments('Security');
  await install([{ id: 'base:8b', b: 8 }]);
  assert.equal(MA.modelForAgent('security').model, 'base:8b', 'before any manager has had time to react');
});

test('if even the configured model is gone, the strongest usable one is taken', async () => {
  await install([{ id: 'a:7b', b: 7 }, { id: 'b:14b', b: 14 }, { id: 'no-tools:30b', b: 30, gb: 1, tools: false }]);
  const r = MA.modelForAgent('security');
  assert.deepEqual([r.model, r.source], ['b:14b', 'fallback']);
});

test('the operator pin beats the manager, and survives its reviews', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'some-coder:8b', b: 8 }, { id: 'mid:14b', b: 14 }]);
  MA.pinModel('security', 'mid:14b');
  MA.reviewAssignments('Security');
  assert.deepEqual([MA.modelForAgent('security').model, MA.modelForAgent('security').by], ['mid:14b', 'operator']);
  MA.pinModel('security', null);
  assert.equal(MA.modelForAgent('security').by, 'Security');
});

test('a pin on a model that cannot do the job is refused with a reason', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'no-tools:9b', b: 9, tools: false }]);
  assert.throws(() => MA.pinModel('security', 'no-tools:9b'), /call tools/);
  assert.throws(() => MA.pinModel('security', 'ghost:1b'), /not installed/);
  assert.throws(() => MA.pinModel('nobody', 'base:8b'), /unknown agent/);
});

test('switching automatic choice off returns every agent to the configured model', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'some-coder:8b', b: 8 }]);
  MA.reviewAssignments('Security');
  MA.setAutoAssign(false);
  assert.equal(MA.modelForAgent('security').model, 'base:8b');
});

test('models too big for this machine are not offered', () => {
  const detected = { models: [{ id: 'huge:120b', chat: true, paramsB: 120, sizeGB: 70 }, { id: 'ok:8b', chat: true, paramsB: 8, sizeGB: 5 }] };
  assert.deepEqual(MA.usableModels(detected, { memoryBytes: 32 * GB }).map((m) => m.id), ['ok:8b']);
});

test('a cloud model listed by the local Ollama is never chosen by itself', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'giant-coder:480b-cloud', b: 480, gb: 0.001, remote: true }]);
  history('tests', 'base:8b', { failed: 6 });
  for (const m of Object.keys(MA.OWNERS)) MA.reviewAssignments(m);
  for (const a of MA.assignableAgents()) assert.equal(MA.modelForAgent(a).model, 'base:8b');
  assert.equal(MA.escalationFor('tests', 'base:8b'), null);
  await install([{ id: 'small:7b', b: 7 }, { id: 'giant-coder:480b-cloud', b: 480, gb: 0.001, remote: true }]);
  assert.equal(MA.modelForAgent('tests').model, 'small:7b', 'not even as a substitute for a missing one');
  MA.pinModel('tests', 'giant-coder:480b-cloud');
  assert.equal(MA.modelForAgent('tests').model, 'giant-coder:480b-cloud', 'the operator may');
});

test('a prompt to a cloud model is treated as leaving the machine, although the URL is localhost', async () => {
  await install([{ id: 'relayed:120b', b: 120, gb: 0.001, remote: true }]);
  for (const model of ['relayed:120b', 'never-listed:1t-cloud']) {
    assert.throws(() => guardEgress({ provider: 'ollama', model, url: 'http://127.0.0.1:11434', parts: ['source'] }), /ollama\.com/, model);
  }
  assert.equal(guardEgress({ provider: 'ollama', model: 'base:8b', url: 'http://127.0.0.1:11434', parts: ['x'] }).destination, 'local');
});

test('where a model runs is asked before the first prompt, and survives a failed detection', async () => {
  await install([{ id: 'relayed:120b', b: 120, gb: 0.001, remote: true }]);
  const answer = globalThis.fetch;
  try {
    const offline = async () => { throw new Error('offline'); };
    globalThis.fetch = offline;
    await detectModels();
    assert.throws(() => guardEgress({ provider: 'ollama', model: 'relayed:120b', url: 'http://127.0.0.1:11434', parts: ['x'] }), /ollama\.com/, 'silence is not proof that it is local');
    await assert.rejects(locateModel('never-seen:7b', offline), /did not say where/);
    await locateModel('innocent-name:7b', async () => ({ json: async () => ({ remote_model: 'x', remote_host: 'https://elsewhere.example' }) }));
    assert.throws(() => guardEgress({ provider: 'ollama', model: 'innocent-name:7b', url: 'http://127.0.0.1:11434', parts: ['x'] }), /elsewhere/);
  } finally { globalThis.fetch = answer; }
});

/* ------------------------------ second attempt ----------------------------- */

const fail = { ok: false, error: 'no edit', filesChanged: [], steps: 5, tokensIn: 10, tokensOut: 1 };
const win = { ok: true, filesChanged: ['a.js'], steps: 3, tokensIn: 7, tokensOut: 2 };

test('a failed task gets one more attempt on a stronger model, told what went wrong', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'mid:14b', b: 14 }]);
  const it = startIteration('main', 'work'); const taskId = startTask(it, { title: 'x', kind: 'improvement', agent: 'tests', files: [] });
  const calls = [];
  const r = await runWithEscalation({ task: { title: 'x', agent: 'tests' }, iterationId: it, taskId, attempt: async (o) => { calls.push(o); return calls.length === 1 ? fail : win; } });
  assert.deepEqual(calls.map((c) => c.model), ['base:8b', 'mid:14b']);
  assert.equal(calls[1].repair.detail, 'no edit');
  assert.deepEqual([r.ok, r.escalatedFrom, r.tokensIn, r.steps], [true, 'base:8b', 17, 8]);
  finishTask(taskId, 'done', '', []); updateIteration(it, { status: 'committed' });
  const s = agentModelStats('tests');
  assert.deepEqual([s.get('base:8b').failed, s.get('mid:14b').landed], [1, 1], 'and both results are remembered');
});

test('no stronger model, a pinned model, or a stop: exactly one attempt', async () => {
  const run = async (extra) => { let n = 0; await runWithEscalation({ task: { title: 'x', agent: 'tests' }, attempt: async () => { n++; return fail; }, ...extra }); return n; };
  await install([{ id: 'base:8b', b: 8 }]);
  assert.equal(await run(), 1);
  await install([{ id: 'base:8b', b: 8 }, { id: 'mid:14b', b: 14 }]);
  MA.pinModel('tests', 'base:8b');
  assert.equal(await run(), 1);
  MA.pinModel('tests', null);
  assert.equal(await run({ signal: AbortSignal.abort() }), 1);
});

test('an interruption is passed on, not turned into a failed attempt', async () => {
  await assert.rejects(runWithEscalation({ task: { title: 'x', agent: 'tests' }, attempt: async () => { throw new Error('interrupted'); } }), /interrupted/);
});

test('a change is judged by another model of the same size, unless the operator named the judge', async () => {
  await install([{ id: 'base:8b', b: 8 }, { id: 'other:9b', b: 9 }, { id: 'tiny:1b', b: 1 }]);
  assert.deepEqual(MA.reviewerFor('review', ['base:8b']), { model: 'other:9b', sameAsWriter: false });
  assert.deepEqual(MA.reviewerFor('review', ['other:9b']), { model: 'base:8b', sameAsWriter: false }, 'the configured one did not write it');
  assert.deepEqual(MA.reviewerFor('review', ['base:8b', 'other:9b']), { model: 'base:8b', sameAsWriter: true }, 'a much smaller judge is worse than the same one twice');
  setModelOverrides({ default: 'base:8b', roles: { review: 'base:8b' } });
  assert.deepEqual(MA.reviewerFor('review', ['base:8b']), { model: 'base:8b', sameAsWriter: true });
  await install([{ id: 'base:8b', b: 8 }]);
});

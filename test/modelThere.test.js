import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';

/** The model somebody wrote is not on this computer: whoever needs one works with what there is, not only the agents that write. */

let tags = [];
const asked = [];
const read = async (req) => { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : null; };
const server = http.createServer(async (req, res) => {
  const body = await read(req);
  const has = (name) => tags.find((m) => m.name === name || m.name === `${name}:latest`);
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: tags }));
  if (req.url === '/api/ps') return res.end('{"models":[]}');
  if (!has(body.model)) { res.statusCode = 404; return res.end(JSON.stringify({ error: `model '${body.model}' not found` })); }
  if (req.url === '/api/show') return res.end(JSON.stringify({ capabilities: ['completion', ...(has(body.model).noTools ? [] : ['tools'])], model_info: { 'x.context_length': 32768 }, ...(has(body.model).remote_host ? { remote_host: has(body.model).remote_host } : {}) }));
  asked.push(body.model);
  return res.end(`${JSON.stringify({ message: { content: `I am ${body.model}` }, done: true, prompt_eval_count: 5, eval_count: 5 })}\n`);
});
await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); });
process.env.OLLAMA_HOST = `http://127.0.0.1:${server.address().port}`;
for (const k of ['OLLAMA_MODEL', 'OLLAMA_CHAT_MODEL', 'OLLAMA_EMBED_MODEL', 'ISL_LLM_PROVIDER', 'ISL_LLM_BASE_URL', ...['IMPLEMENT', 'REVIEW', 'SECURITY', 'PLAN', 'RESEARCH'].map((r) => `ISL_MODEL_${r}`)]) delete process.env[k];

const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb, setSetting } = await import('../src/db.js');
const dir = tempDir('model-there');
openProjectDb(path.join(dir, 'p.db'));
const config = await import('../src/config.js');
config.setActiveProjectConfig({ ...config.resolveProjectConfig({ id: 'there', codePath: dir, baseBranch: 'main' }), productDirs: ['.'], worktreeDir: path.join(dir, 'wt') });
const M = await import('../src/core/models.js');
const MA = await import('../src/core/modelAssignments.js');
const { chat, health } = await import('../src/ollama.js');
const { handleChatTurn } = await import('../src/chat.js');
const { setApprovedModels } = await import('../src/core/modelCatalogue.js');
const { missingModels } = await import('../src/platform/inbox.js');
after(() => { closeProjectDb(); server.closeAllConnections(); server.close(); });

const model = (name, b, more = {}) => ({ name, size: b * 0.6e9, modified_at: `${name}${more.noTools ?? ''}`, details: { parameter_size: `${b}B` }, ...more });
const install = (...list) => { tags = list; return M.detectModels(); };
const hi = [{ role: 'user', content: 'hi' }];
beforeEach(() => { asked.length = 0; M.resetModelConfig(); setSetting('modelAssignments', {}); setApprovedModels({ on: false }); });

test('a question asked before anybody has looked at what is installed is answered all the same', async () => {
  tags = [model('there:9b', 9)];
  assert.equal(M.getDetected(), null);
  assert.equal((await chat({ messages: hi, purpose: 'test' })).content, 'I am there:9b');
});

test('with nothing chosen, everybody works with the strongest model there is: the assistant, the plan, the reviews and the agents', async () => {
  await install(model('small:7b', 7), model('there:12b', 12), model('no-tools:30b', 30, { noTools: true }));
  assert.equal(config.ollama.model, 'there:12b');
  assert.equal(config.ollama.chatModel, 'there:12b');
  for (const role of config.ROLE_KEYS) assert.equal(config.modelFor(role), 'there:12b', role);
  assert.deepEqual(MA.reviewerFor('review', []), { model: 'there:12b', sameAsWriter: false });
  const r = MA.modelForAgent('security');
  assert.deepEqual([r.model, r.source], ['there:12b', 'installed']);
  assert.match(r.reason, /strongest model installed/);
  const { content } = await handleChatTurn('Who are you?', { user: { id: 'ada', role: 'admin' } });
  assert.equal(content, 'I am there:12b');
  assert.deepEqual(new Set(asked), new Set(['there:12b']), 'nobody asked for one that is not there');
  assert.equal((await health()).modelReady, true);
  assert.deepEqual(M.effectiveModels().chat, { model: 'there:12b', from: 'installed', missing: null });
  assert.deepEqual(missingModels(), [], 'nobody had chosen anything: there is nothing to tell');
});

test('one that somebody chose and is gone is replaced, and it is said; when it comes back it is used again', async () => {
  await install(model('mine:8b', 8), model('there:12b', 12));
  M.setModelConfig({ default: 'mine:8b', roles: { plan: 'mine:8b' } });
  assert.equal(config.modelFor('plan'), 'mine:8b', 'it is there: it is the one, even if another is stronger');
  MA.reviewAssignments('Security');
  await install(model('there:12b', 12));
  assert.equal(config.modelFor('plan'), 'there:12b');
  assert.deepEqual(M.effectiveModels().roles.plan, { model: 'there:12b', from: 'setting', missing: 'mine:8b' });
  assert.equal(M.getModelConfig().default, 'mine:8b', 'what was chosen is not rewritten');
  assert.match(MA.modelForAgent('security').reason, /mine:8b is not installed: there:12b works in its place/);
  const [told] = missingModels();
  assert.match(told.title, /mine:8b is not installed: there:12b works in its place/);
  assert.equal(missingModels().length, 1, 'said once, however many use it');
  MA.reviewAssignments('Security');
  await install(model('mine:8b', 8), model('there:12b', 12));
  MA.reviewAssignments('Security');
  assert.equal(MA.modelForAgent('security').model, 'mine:8b', 'nobody stays on the substitute');
  assert.deepEqual(missingModels(), []);
});

test('an agent that an earlier version had moved to a substitute goes back too', async () => {
  await install(model('mine:8b', 8), model('there:12b', 12));
  M.setModelConfig({ default: 'mine:8b' });
  setSetting('modelAssignments', { agents: { security: { model: 'there:12b', by: 'Security', kind: 'fallback', reason: 'x', at: 1 } } });
  MA.reviewAssignments('Security');
  assert.equal(MA.modelForAgent('security').model, 'mine:8b');
});

test('the substitute is on this computer and approved by the company; a model that runs elsewhere is never replaced', async () => {
  await install(model('there:12b', 12), model('ok:8b', 8), model('huge:480b-cloud', 480, { remote_host: 'https://ollama.com:443', remote_model: 'huge:480b' }));
  assert.equal(config.modelFor('plan'), 'there:12b', 'not the one that would send the code away');
  setApprovedModels({ on: true, models: ['ok:*'] });
  assert.equal(config.modelFor('plan'), 'ok:8b');
  setApprovedModels({ on: false });
  M.setModelConfig({ default: 'not-pulled:120b-cloud' });
  assert.equal(config.modelFor('plan'), 'not-pulled:120b-cloud');
});

test('a model removed while ISL runs: the question that finds it gone is asked to another one', async () => {
  await install(model('mine:8b', 8), model('there:12b', 12));
  M.setModelConfig({ default: 'mine:8b' });
  tags = [model('there:12b', 12)]; // and ISL has not looked again
  assert.equal((await chat({ messages: hi, purpose: 'test' })).content, 'I am there:12b');
  assert.equal(config.ollama.model, 'there:12b', 'and from now on everybody knows');
});

test('nothing takes the place of a model that a person named for an agent, or of one that judges', async () => {
  await install(model('mine:8b', 8), model('there:12b', 12));
  M.setModelConfig({ default: 'mine:8b' });
  const gone = async (what) => { tags = [model('there:12b', 12)]; asked.length = 0; await assert.rejects(chat(what), /The model mine:8b is not installed, and no other may take its place here/); assert.deepEqual(asked, [], 'and nobody else was asked'); await install(model('mine:8b', 8), model('there:12b', 12)); };
  await gone({ messages: hi, model: 'mine:8b', purpose: 'review' });
  await gone({ messages: hi, model: 'mine:8b', purpose: 'security' });
  MA.chooseModels({ agents: ['security'], way: 'among', models: ['mine:8b'] });
  await gone({ messages: hi, model: 'mine:8b', purpose: 'agent' });
  MA.chooseModels({ agents: ['security'], way: 'fixed', models: ['mine:8b'] });
  await gone({ messages: hi, model: 'mine:8b', purpose: 'agent' });
  MA.chooseModels({ agents: ['security'], way: 'manager' });
  tags = [model('there:12b', 12)];
  assert.equal((await chat({ messages: hi, model: 'mine:8b', purpose: 'plan' })).content, 'I am there:12b');
});

test('a server that does not answer is not a model that is missing, and no model at all is said in words', async () => {
  M.setModelConfig({ default: 'mine:8b' });
  const host = config.ollama.host;
  config.ollama.host = 'http://127.0.0.1:9';
  await M.detectModels();
  assert.equal(config.modelFor('plan'), 'mine:8b');
  config.ollama.host = host;
  await install();
  await assert.rejects(chat({ messages: hi, purpose: 'test' }), /The model mine:8b is not installed, and there is no other to use/);
});

test('the search by meaning is off, and says so, when its model is not there', async () => {
  await install(model('there:12b', 12));
  assert.deepEqual(M.effectiveModels().embed, { model: '', from: 'default', missing: 'nomic-embed-text' });
  await install(model('there:12b', 12), model('nomic-embed-text:latest', 0.1));
  assert.deepEqual(M.effectiveModels().embed, { model: 'nomic-embed-text', from: 'default', missing: null });
});

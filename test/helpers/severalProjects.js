import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promptOf, startFakeModel } from './fakeModel.js';
import { realServer } from './realServer.js';

/**
 * A few small projects, a model that does what each task says, and the real server over them: the first project is the
 * open one, the others are given a team when it is their turn. What a task has to write is "VERSION n" in its words.
 */
export async function severalProjects(dir, names) {
  const model = await startFakeModel();
  const ids = {};
  // seen: what each planner was told; spoil: the project whose agent breaks its test; hold: what a planner waits for
  const w = { ids, seen: [], spoil: null, hold: null };
  const folder = (name) => path.join(dir, name);
  w.folder = folder;
  w.git = (name, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd: folder(name), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  w.onMain = (name) => w.git(name, 'show', `main:src/${name}.js`);
  for (const name of names) {
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(folder(name), rel)), { recursive: true }); fs.writeFileSync(path.join(folder(name), rel), text); };
    put('package.json', `{ "name": "${name}", "type": "module", "scripts": { "test": "node --test" } }\n`);
    put(`src/${name}.js`, `export function ${name}(n) {\n  return n * 3;\n}\n`);
    put(`test/${name}.test.js`, `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { ${name} } from '../src/${name}.js';\ntest('triple', () => assert.equal(${name}(2), 6));\n`);
    w.git(name, 'init', '-q', '-b', 'main'); w.git(name, 'add', '-A'); w.git(name, 'commit', '-qm', 'first');
  }

  const call = (name, args = {}) => ({ toolCalls: [{ name, args }] });
  model.answer = async (r) => {
    const p = r.format?.properties ?? {};
    const said = promptOf(r);
    const name = names.find((n) => said.includes(`src/${n}.js`));
    const n = /VERSION (\d)/.exec(said)?.[1] ?? '1';
    if (r.tools?.length) {
      const turn = r.messages.filter((m) => m.role === 'assistant').length;
      const content = `/** It says its version. */\nexport function ${name}(n) {\n  return n * ${w.spoil === name ? 4 : 3};\n}\n${name}.version = ${n};\n`;
      return [call('read_file', { path: `src/${name}.js` }), call('write_file', { path: `src/${name}.js`, content }), call('finish', { summary: `${name} says its version, ${n}` })][Math.min(turn, 2)];
    }
    if (p.tasks?.items?.properties?.agent) {
      w.seen.push(said);
      await w.hold;
      return JSON.stringify({ title: `VERSION ${n}`, theme: 'quality', tasks: [{ ref: /feat:\d+/.exec(said)?.[0], title: `Say VERSION ${n}`, rationale: 'nobody can ask which version it is', agent: 'quality', files: [`src/${name}.js`], dependsOn: [], steps: ['say it'], acceptance: 'it is said', breaks: [], integration: '', defect: false, stages: [] }] });
    }
    if (p.tasks) return JSON.stringify({ tasks: [] });
    if (p.score) return JSON.stringify({ score: 92, reason: 'It does what it says.' });
    if (p.points) return JSON.stringify({ points: [] });
    if (p.items) return JSON.stringify({ items: [] });
    return '{}';
  };

  const server = await realServer(dir, folder(names[0]), { ISL_MAX_TEAMS: '1', DEFAULT_PROJECT_NAME: names[0] });
  w.server = server;
  w.ask = async (url, { method = 'GET', body, cookie = server.cookie } = {}) => {
    const res = await server.http(`${server.base}${url}`, { method, headers: { cookie, origin: server.base, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  w.post = (url, body, cookie) => w.ask(url, { method: 'POST', body: body ?? {}, cookie });
  ids[names[0]] = 'default';
  for (const name of names.slice(1)) ids[name] = (await w.post('/api/projects', { name, codePath: folder(name) })).body.id;

  w.parts = (...of) => of.map((n) => ({ projectId: ids[n], text: `it goes in src/${n}.js` }));
  w.start = async (body) => {
    const r = await w.post('/api/projects/campaigns', body);
    if (r.status !== 201) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
    return r.body.id;
  };
  w.on = (id, what, body, cookie) => w.post(`/api/projects/campaigns/${id}/${what}`, body, cookie);
  w.campaign = async (id, cookie) => (await w.ask('/api/projects/campaigns', { cookie })).body.campaigns.find((c) => c.id === id);
  w.until = async (id, right, seconds = 300) => {
    let c;
    for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
      c = await w.campaign(id);
      if (right(c)) return c;
      await new Promise((r) => { setTimeout(r, 250); });
    }
    throw new Error(`it did not get there: ${JSON.stringify(c, null, 1)}`);
  };
  /** Somebody else than who asked for the change says yes to each part. */
  w.approve = async (id, cookie) => {
    for (const p of (await w.campaign(id)).parts.filter((x) => x.status === 'review')) {
      const r = await w.on(id, `parts/${p.id}/decide`, { verdict: 'approve' }, cookie);
      if (r.status !== 200) throw new Error(`${p.name}: ${r.status} ${JSON.stringify(r.body)}`);
    }
  };
  w.person = async (email, role) => {
    const as = { email, password: 'a long enough one' };
    const r = await w.post('/api/admin/users', { ...as, name: email.split('@')[0], role });
    if (r.status >= 300) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
    return { id: r.body.id ?? r.body.user?.id, cookie: await server.signIn(as) };
  };
  w.stop = async () => { await server.stop(); await model.close(); };
  return w;
}

/** How each part stands, in a word. */
export const how = (c) => c.parts.map((p) => `${p.name} ${p.status}`);

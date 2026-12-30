import { after, before } from 'node:test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import '../src/db_iteration.js';
import { tempDir } from './tempDir.js';
import { db, initCoreSchema, openProjectDb } from '../src/db.js';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { markFeatureDone, startIteration, updateIteration } from '../src/db_iteration.js';
import { setInsideHosts } from '../src/core/outbound.js';

/**
 * A project of its own, and a server that answers like the services outside. Not a test: the tests use it.
 *
 * `answers` holds what is said to "METHOD /path", without the query: a value, a number for a refusal, or a function of
 * the body and the query; a Buffer is a file, and `{to}` sends elsewhere. A path that ends in .git is a real repository, behind the password in `door.key`.
 */
export const TOKEN = 'not-a-real-token-123';
export function outside(name) {
  const root = tempDir(name);
  const repo = path.join(root, 'repo');
  const git = (args, cwd = repo) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  fs.mkdirSync(repo);
  git(['init', '-q', '-b', 'main']);
  for (const [k, v] of [['user.email', 'a@example.test'], ['user.name', 'A']]) git(['config', k, v]);
  const commit = (file, text, message = file) => { fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); fs.writeFileSync(path.join(repo, file), text); git(['add', '-A']); git(['commit', '-q', '-m', message]); return git(['rev-parse', 'HEAD']); };
  commit('a.js', 'export const a = 1;\n');
  git(['branch', 'agents/auto-improve']);
  openProjectDb(path.join(root, 'p.db'));
  initCoreSchema();
  setActiveProjectConfig({ ...resolveProjectConfig({ id: 'shop', codePath: repo, baseBranch: 'main' }), productDirs: ['.'] });

  const door = { key: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}` };
  const seen = [];
  const answers = {};
  const server = http.createServer((req, res) => {
    const chunks = [];
    const { pathname, searchParams, search } = new URL(req.url, 'http://x');
    if (pathname.includes('.git/')) return backend(req, res, decodeURIComponent(pathname), search);
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString();
      const body = text ? (/json/.test(req.headers['content-type'] || '') ? JSON.parse(text) : text) : null;
      const what = `${req.method} ${decodeURIComponent(pathname)}`;
      seen.push({ what, query: searchParams, headers: req.headers, body });
      let a = answers[what];
      if (typeof a === 'function') a = a(body, searchParams);
      if (typeof a === 'number') { res.statusCode = a; return res.end('{}'); }
      if (a === undefined) { res.statusCode = 404; return res.end('{}'); }
      if (a?.to) { res.statusCode = 302; res.setHeader('location', a.to); return res.end(); }
      if (Buffer.isBuffer(a)) return res.end(a);
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(a));
    });
    return undefined;
  });
  /** git's own server: it is what a hosting service does. */
  function backend(req, res, pathname, search) {
    if (req.headers.authorization !== door.key) { res.statusCode = 401; res.setHeader('www-authenticate', 'Basic'); return res.end(); }
    const child = spawn('git', ['http-backend'], { env: { ...process.env, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: pathname, QUERY_STRING: search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] || '', REMOTE_USER: 'isl', HTTP_CONTENT_ENCODING: req.headers['content-encoding'] || '' } });
    req.pipe(child.stdin);
    const out = [];
    child.stdout.on('data', (d) => out.push(d));
    child.on('close', () => {
      const all = Buffer.concat(out);
      const at = all.indexOf('\r\n\r\n');
      for (const line of all.subarray(0, at).toString().split('\r\n')) { const [k, v] = line.split(': '); if (k === 'Status') res.statusCode = parseInt(v, 10); else res.setHeader(k, v); }
      res.end(all.subarray(at + 4));
    });
    return undefined;
  }

  const w = {
    root, repo, git, commit, door, seen, answers, host: null,
    /** Nothing connected, nothing taken, nothing said. */
    fresh() { seen.length = 0; for (const k of Object.keys(answers)) delete answers[k]; db.exec('DELETE FROM trackers; DELETE FROM outside_items; DELETE FROM features;'); },
    sent: (what) => seen.filter((s) => s.what === what),
    /** A repository on the server, empty. */
    bare(at) { const dir = path.join(root, at); git(['init', '-q', '--bare', dir], root); git(['config', 'http.receivepack', 'true'], dir); return dir; },
    /** A change of the agents that did this entry of the backlog, on their branch. */
    doneOnBranch(featureId, file = `f${featureId}.js`, text = `export const x = ${featureId};\n`) {
      git(['checkout', '-q', 'agents/auto-improve']);
      const it = startIteration('test');
      const sha = commit(file, text, `[ai-iter#${it}] ${file}\n\nCo-Authored-By: ISL Agents <agents@isl.local>`);
      git(['checkout', '-q', 'main']);
      updateIteration(it, { status: 'committed', commitSha: sha });
      markFeatureDone(featureId, it);
      return sha;
    },
    release: () => git(['merge', '-q', '--ff-only', 'agents/auto-improve']),
  };
  before(async () => { await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); }); w.host = `127.0.0.1:${server.address().port}`; setInsideHosts([w.host]); });
  after(() => server.close());
  return w;
}

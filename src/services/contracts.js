import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../config.js';
import { emit } from '../bus.js';
import { getSetting, setSetting } from '../db.js';
import { isTestPath, repoFiles } from '../core/projectRoots.js';
import { isCodeLanguage, languageOf } from '../languages.js';
import { services as running } from '../runtime/compose.js';
import { runtimeController } from '../runtime/controller.js';

/**
 * DO THE SERVICES UNDERSTAND EACH OTHER?
 *
 * Whether a call has a timeout says nothing about whether anybody answers it. Two checks:
 *
 *   read    the addresses one service calls on another, against the ones the other declares.
 *   tried   with the services running, the ones that only read (GET, without anything to fill in) are really called.
 *           Nothing that could change something is ever called: that is for a test of the project.
 */
const METHODS = 'get|post|put|patch|delete|head';
const CALL = new RegExp(`\\b(?:fetch|got|superagent|requests|httpx|axios|client|http|api)(?:\\.(${METHODS}|request))?\\s*\\(\\s*f?(\`[^\`]*\`|"[^"\\n]*"|'[^'\\n]*')`, 'gi');
const ROUTES = [
  new RegExp(`\\b(?:app|server|fastify|api|\\w*router|\\w*routes)\\.(${METHODS}|all)\\s*\\(\\s*(?:\`([^\`]*)\`|"([^"\\n]*)"|'([^'\\n]*)')`, 'gi'),
  new RegExp(`@(?:\\w+\\.)?(${METHODS}|route|(?:Get|Post|Put|Patch|Delete|Request)(?:Mapping)?)\\s*\\(\\s*(?:(?:value|path)\\s*=\\s*)?(?:"([^"\\n]*)"|'([^'\\n]*)')`, 'gi'),
];
const PREFIX = /\b(?:app|server|api|\w*router)\.use\s*\(\s*['"`]([^'"`\n]*)['"`]|\bprefix\s*[:=]\s*['"]([^'"\n]*)['"]|@(?:Controller|RequestMapping)\s*\(\s*['"]([^'"\n]*)['"]/gi;
const MAX_BYTES = 400_000;

/** `/users/${id}?x=1`, `/users/:id`, `/users/{id}` and `/users/<int:id>` are the same address. */
const segments = (p) => p.replace(/[?#].*$/, '').replace(/\$?\{[^}]*\}|<[^>]*>/g, ':').split('/').filter(Boolean).map((s) => (s.includes(':') ? ':' : s.toLowerCase()));
const same = (a, b) => a.length === b.length && a.every((s, i) => s === b[i] || s === ':' || b[i] === ':');
const lineOf = (src, at) => src.slice(0, at).split('\n').length;
const nameRe = (name) => new RegExp(`(^|[^a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-_]/g, '[-_]?')}([^a-z0-9]|$)`, 'i');

function sourcesOf(name) {
  const dir = path.join(REPO_ROOT, 'services', name);
  return repoFiles(dir).filter((f) => { const key = languageOf(path.posix.basename(f)); return key && isCodeLanguage(key) && !isTestPath(f); }).flatMap((f) => {
    try {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      return src.length > MAX_BYTES ? [] : [{ file: `services/${name}/${f}`, src }];
    } catch { return []; }
  });
}

function declared(files) {
  const prefixes = new Set(['']);
  const routes = [];
  for (const { src } of files) {
    for (const m of src.matchAll(PREFIX)) prefixes.add(m[1] ?? m[2] ?? m[3] ?? '');
    for (const re of ROUTES) {
      for (const m of src.matchAll(re)) {
        const method = m[1].replace(/Mapping$/i, '').toUpperCase();
        const p = m[2] ?? m[3] ?? m[4] ?? '';
        if (p.startsWith('/') || re === ROUTES[1]) routes.push({ method: /^(ALL|ROUTE|REQUEST)$/.test(method) ? null : method, path: segments(p) });
      }
    }
  }
  return { routes, prefixes: [...prefixes].map(segments) };
}

/** What a service asks of the others. The other is recognised by its name in the address, or in the variable that holds it. */
function callsOf(from, files, names) {
  const calls = [];
  for (const { file, src } of files) {
    for (const m of src.matchAll(CALL)) {
      const address = m[2].slice(1, -1);
      const host = /^(?:https?:\/\/[^/]+|\$?\{[^}]*\})/.exec(address)?.[0];
      if (!host) continue;
      const to = names.find((n) => n !== from && nameRe(n).test(host));
      if (!to) continue;
      const near = src.slice(m.index, m.index + 300);
      const method = (m[1] && !/request/i.test(m[1]) ? m[1] : /\bmethod\s*[:=]\s*['"](\w+)['"]/i.exec(near)?.[1] ?? 'GET').toUpperCase();
      calls.push({ from, to, method, path: address.slice(host.length).replace(/[?#].*$/, '') || '/', file, line: lineOf(src, m.index) });
    }
  }
  return calls;
}

/** @returns {{calls: Array<{from,to,method,path,file,line,state:'declared'|'missing'|'unknown', tried?}>, missing: number, triedAt: number|null}} */
export function readContracts() {
  const root = path.join(REPO_ROOT, 'services');
  let names = [];
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules').map((d) => d.name).sort(); } catch { /* no services */ }
  const files = new Map(names.map((n) => [n, sourcesOf(n)]));
  const offers = new Map(names.map((n) => [n, declared(files.get(n))]));
  const tried = getSetting('services.tried', null);
  const seen = new Set();
  const calls = names.flatMap((n) => callsOf(n, files.get(n), names)).filter((c) => {
    const key = `${c.from}>${c.to} ${c.method} ${c.path}`;
    return !seen.has(key) && seen.add(key);
  }).map((c) => {
    const { routes, prefixes } = offers.get(c.to);
    const asked = segments(c.path);
    const found = routes.some((r) => (!r.method || r.method === c.method) && prefixes.some((p) => same([...p, ...r.path], asked)));
    const state = found ? 'declared' : routes.length ? 'missing' : 'unknown';
    return { ...c, state, ...(tried?.answers?.[`${c.to} ${c.path}`] && c.method === 'GET' && { tried: tried.answers[`${c.to} ${c.path}`] }) };
  });
  return { calls, missing: calls.filter((c) => c.state === 'missing').length, broken: calls.filter((c) => c.tried && !c.tried.ok).length, triedAt: tried?.at ?? null };
}

const PORT = /\d+/;
/** Call for real what only reads. Needs the services of the project to be running (the Workbench page). */
export async function tryContracts({ list = running, call = fetch, target = runtimeController.target } = {}) {
  const { calls } = readContracts();
  const only = calls.filter((c) => c.method === 'GET' && !segments(c.path).includes(':'));
  if (!only.length) return { tried: 0, ...readContracts(), reason: 'no service asks another for something that can be tried without changing anything' };
  const up = await list(target);
  const portOf = (name) => up.find((s) => nameRe(name).test(s.name) && PORT.test(s.ports || ''))?.ports.match(PORT)?.[0];
  if (!only.some((c) => portOf(c.to))) return { tried: 0, ...readContracts(), reason: 'the services are not running, or none has a port open on this machine. Start them from the Workbench page' };
  const answers = {};
  for (const c of only) {
    const key = `${c.to} ${c.path}`;
    const port = portOf(c.to);
    if (!port || answers[key]) continue;
    try {
      const res = await call(`http://127.0.0.1:${port}${c.path}`, { signal: AbortSignal.timeout(4000), redirect: 'manual' });
      await res.body?.cancel?.();
      // Asking for a sign-in is an answer: the address exists. "Not found" and an error are not.
      answers[key] = { ok: res.status < 500 && res.status !== 404 && res.status !== 405, status: res.status };
    } catch (err) {
      answers[key] = { ok: false, status: null, error: err.name === 'TimeoutError' ? 'no answer in 4 seconds' : 'it does not answer' };
    }
  }
  setSetting('services.tried', { at: Date.now(), answers });
  emit('services.tried', { tried: Object.keys(answers).length, broken: Object.values(answers).filter((a) => !a.ok).length });
  return { tried: Object.keys(answers).length, ...readContracts() };
}

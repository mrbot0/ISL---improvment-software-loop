import fs from 'node:fs';
import path from 'node:path';
import { REPAIR } from '../core/answerShapes.js';
import { llmJson } from '../iteration/llm.js';
import { PRODUCT_WRITE_GLOBS } from '../config.js';
import { offLimits } from '../core/offLimits.js';
import { repoFiles } from '../core/projectRoots.js';
import { NO_COMPOSE, getComposeFile } from './compose.js';
import { matchesAny } from '../glob.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';

/**
 * The Ops agent: when a compose fails to come up, or its logs show a hard error,
 * it diagnoses the cause from the logs (and the files they point at) and proposes
 * a concrete one-file fix. The controller applies it to the running target's
 * checkout and restarts. It only ever edits product source / infra config — never
 * secrets or lockfiles — and gives up cleanly rather than guessing wildly.
 */

/**
 * What a repair may write: the product source, plus the infrastructure files a boot failure usually
 * points at, wherever the project keeps them. Read at call time: PRODUCT_WRITE_GLOBS is a live
 * binding, empty until a project is activated.
 */
const INFRA_GLOBS = [
  '**/Dockerfile', '**/Dockerfile.*', '**/*.dockerfile', '**/.dockerignore', 'docker/**',
  '**/docker-compose*.yml', '**/docker-compose*.yaml', '**/compose*.yml', '**/compose*.yaml', '**/prisma*/**',
];
/** Written by a package manager, never by hand. */
const LOCKFILES = [
  '**/*.lock', '**/*.lockb', '**/*-lock.json', '**/*-lock.yaml', '**/npm-shrinkwrap.json', '**/go.sum', '**/packages.lock.json',
  '**/Package.resolved', '**/gradle.lockfile',
];
const mayWrite = (root, rel) => !offLimits(root, rel)
  && matchesAny(rel, [...PRODUCT_WRITE_GLOBS, ...INFRA_GLOBS])
  && !matchesAny(rel, LOCKFILES);

const lg = log.for('ops-agent');

const NOT_IN_A_PATH = /[^\w.@+\\/-]+/;
const FOREIGN = /(^|\/)(node_modules|site-packages|dist-packages|pkg\/mod|\.cargo|vendor)\/|^\/usr\/(local\/)?lib\//;

/**
 * The project files a log talks about, so we can show the model their content.
 *
 * A log names them as the container sees them (`/app/shop/api.py`, `/go/src/app/main.go`), or by name
 * alone (`Pay.java:9`), so what is looked for is the longest end of the path that is a real file. When
 * several projects have that file, the service name compose prints on the line tells which one.
 */
export function filesFromLogs(logs, root) {
  const byName = Map.groupBy(repoFiles(root), (f) => path.posix.basename(f));
  const found = new Set();
  for (const line of new Set(String(logs).split('\n'))) {
    for (const word of line.split(NOT_IN_A_PATH)) {
      if (found.size >= 4) return [...found];
      const named = word.replace(/\\/g, '/').replace(/\.+$/, '');
      if (!named.includes('.') || FOREIGN.test(named)) continue;
      const parts = named.split('/').filter((s) => s && s !== '.' && s !== '..');
      const files = byName.get(parts.at(-1)) || [];
      for (let i = 0; i < parts.length; i++) {
        const tail = parts.slice(i).join('/');
        let hits = files.filter((f) => f === tail || f.endsWith(`/${tail}`));
        if (!hits.length) continue;
        if (hits.length > 1) {
          const service = /^\s*([\w.-]+?)(?:-\d+)?\s*\|/.exec(line)?.[1];
          hits = hits.filter((f) => f === tail || (service && f.split('/').includes(service)));
        }
        if (hits.length === 1) found.add(hits[0]);
        break;
      }
    }
  }
  return [...found];
}

function readIfSafe(root, rel) {
  if (offLimits(root, rel)) return null;
  try {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    return src.length < 14000 ? src : src.slice(0, 14000) + '\n…[truncated]';
  } catch {
    return null;
  }
}

/**
 * Diagnose a failure and return a proposed fix (or a diagnosis with no fix).
 * @returns {Promise<null | {path, newContent, diagnosis, summary}>}
 */
export async function diagnoseAndFix({ target, targetRoot, logs, signal }) {
  if (!getComposeFile()) return { diagnosis: NO_COMPOSE, path: null };
  emit('ops.diagnosing', { target });
  lg.info(`diagnosing ${target} failure`);

  const referenced = filesFromLogs(logs, targetRoot);
  const context = referenced
    .map((rel) => {
      const c = readIfSafe(targetRoot, rel);
      return c ? `--- ${rel} ---\n${c}` : null;
    })
    .filter(Boolean)
    .join('\n\n');

  const system =
    'You are a DevOps engineer for the project under improvement, running under docker compose. ' +
    'Its stack is whatever the logs and files below show — assume nothing else. ' +
    'A container failed or logged a hard error. Diagnose the root ' +
    'cause and, if it is a code/config problem you can safely fix in ONE file, return the fix. ' +
    'Only edit application source or compose/Docker config — never .env, lockfiles or node_modules. ' +
    'Return ONLY JSON: {"diagnosis": string, "fixable": boolean, "path": string, "new_content": string, "summary": string}. ' +
    'If it is an environment problem (docker not running, missing image, port in use) set fixable=false and explain in diagnosis.';

  const user = [
    `Target: ${target}`,
    `\nCompose / container logs (tail):\n${logs.slice(-6000)}`,
    context ? `\nReferenced files:\n${context}` : '',
    '\nDiagnose and, if safely fixable in one file, return the complete new file content.',
  ].join('\n');

  let data;
  try {
    const r = await llmJson({ purpose: 'ops', system, user, temperature: 0.2, schema: REPAIR, signal });
    data = r.data;
  } catch (err) {
    lg.warn(`diagnosis LLM failed: ${err.message}`);
    return null;
  }
  if (!data) return null;

  emit('ops.diagnosis', { target, diagnosis: (data.diagnosis || '').slice(0, 300), fixable: !!data.fixable });
  lg.info(`diagnosis: ${(data.diagnosis || '').slice(0, 200)}${data.fixable ? '' : ' (not auto-fixable)'}`);

  if (!data.fixable || !data.path || typeof data.new_content !== 'string' || !data.new_content.trim()) {
    return { diagnosis: data.diagnosis || 'no diagnosis', path: null };
  }

  const rel = String(data.path).replace(/\\/g, '/').replace(/^\.?\//, '');
  if (!mayWrite(targetRoot, rel)) {
    lg.warn(`refused fix outside editable scope: ${rel}`);
    return { diagnosis: data.diagnosis, path: null };
  }
  return { path: rel, newContent: data.new_content, diagnosis: data.diagnosis, summary: data.summary || `fix ${rel}` };
}

/** Apply a fix to a target checkout (guarded). */
export function applyFix(targetRoot, fix) {
  const abs = path.join(targetRoot, fix.path);
  const norm = path.relative(targetRoot, abs).split(path.sep).join('/');
  if (!mayWrite(targetRoot, norm)) {
    throw new Error(`refusing to write ${norm}`);
  }
  const before = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  if (before && fix.newContent.length < before.length * 0.4) throw new Error('fix looks truncated — refusing');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, fix.newContent, 'utf8');
  emit('ops.fix_applied', { path: fix.path, summary: fix.summary });
  lg.info(`applied fix to ${fix.path}: ${fix.summary}`);
  return { path: fix.path };
}

/** Error signatures worth reacting to in a compose log stream. */
export const ERROR_PATTERNS =
  /error:|exited with code [1-9]|cannot find module|econnrefused|unhandledrejection|listen eaddrinuse|prisma\S* error|traceback|fatal|panic:/i;

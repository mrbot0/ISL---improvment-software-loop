import fs from 'node:fs';
import { projectCache } from '../core/projectCache.js';
import { isTestPath } from '../core/projectRoots.js';
import path from 'node:path';
import { PRODUCT_DIRS, REPO_ROOT } from '../config.js';
import { scanFiles } from './structuralScan.js';
import { buildImportGraph } from './importGraph.js';
import { surfaceOfFile } from './regression.js';
import { unitsOf } from './codeUnits.js';
import { languageOf } from '../languages.js';

/**
 * CHANGE BLAST-RADIUS ANALYSIS (ISL_IMPROVE "New high-value functions", P0).
 *
 * Before ISL changes a file, it should know what that change can break: which other modules
 * import it (the callers that must keep working), which tests cover it, and whether it feeds
 * routes or touches a sensitive area (auth / payment / migrations). That answer does two jobs:
 *   1. it routes big-radius / sensitive changes toward human review instead of silent auto-land, and
 *   2. it hands the implementer the exact list of callers it must not break.
 *
 * The signal is a deterministic reverse-dependency graph built from the target repo's own
 * imports (see importGraph.js for how each language says it) — no LLM, no guessing. A language it
 * does not read yields an empty (harmless) radius.
 */

const SENSITIVE_RE = /(auth|login|session|token|password|secret|payment|billing|invoice|ledger|checkout|migration|permission|(^|\/)role|security)/i;
const ROUTE_RE = /(route|controller|(^|\/)api(\/|\.)|endpoint|handler|middleware)/i;

const toPosix = (p) => p.split(path.sep).join('/');

/** What other code can use of a file. */
function exportsOf(rel, src) {
  const names = [...surfaceOfFile(rel, src)].filter((n) => !n.includes(' ') && n !== 'default');
  return names.length ? names : [...new Set(unitsOf(src, languageOf(rel)).filter((u) => u.exported).map((u) => u.name))];
}

// The reverse-dependency graph is expensive (reads every code file), so it's cached briefly and
// rebuilt on demand — a change to the repo shows up within the TTL. Project-STAMPED: switching
// project can no longer serve the previous codebase's import graph, whether or not anyone
// remembered to call the invalidator.
const _graph = projectCache('blast-graph', { ttlMs: 60_000 });

const buildGraph = () => buildImportGraph(scanFiles({ root: REPO_ROOT, dirs: PRODUCT_DIRS }), (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'));

function graph() {
  return _graph.get(buildGraph);
}

/** Force a rebuild on the next read (e.g. after the fleet commits). */
export function invalidateBlastGraph() {
  _graph.invalidate();
}

/** Every file that uses this one, tests left out. */
export const dependentsOf = (rel) => graph().dependentsOf(rel).filter((f) => !isTestPath(f));

/**
 * The blast radius of changing one file.
 * @returns {{file, exists, exports, exportCount, dependents, dependentCount, tests, testCount,
 *            routes, routeCount, sensitive, risk}}
 */
export function blastRadius(relFile) {
  const rel = toPosix(String(relFile || ''));
  let src = null;
  try { src = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'); } catch { /* missing/new file */ }
  const importers = graph().dependentsOf(rel);
  const tests = importers.filter(isTestPath);
  const dependents = importers.filter((f) => !isTestPath(f));
  const routes = dependents.filter((f) => ROUTE_RE.test(f));
  const exportsList = src ? exportsOf(rel, src) : [];
  const sensitive = SENSITIVE_RE.test(rel);
  const count = dependents.length;
  const risk = sensitive || count >= 12 ? 'high' : count >= 4 ? 'medium' : 'low';
  return {
    file: rel,
    exists: src != null,
    exports: exportsList.slice(0, 24),
    exportCount: exportsList.length,
    dependents: dependents.slice(0, 40),
    dependentCount: dependents.length,
    tests: tests.slice(0, 40),
    testCount: tests.length,
    routes: routes.slice(0, 20),
    routeCount: routes.length,
    sensitive,
    risk,
  };
}

/** Combined blast radius across all files a task targets. */
export function blastRadiusForTask(task) {
  const files = (task?.files || []).filter((f) => typeof f === 'string' && f.trim());
  if (!files.length) return null;
  const per = files.slice(0, 6).map(blastRadius);
  const dependentCount = per.reduce((s, r) => s + r.dependentCount, 0);
  const testCount = per.reduce((s, r) => s + r.testCount, 0);
  const routeCount = per.reduce((s, r) => s + r.routeCount, 0);
  const sensitive = per.some((r) => r.sensitive);
  const risk = per.some((r) => r.risk === 'high') ? 'high' : per.some((r) => r.risk === 'medium') ? 'medium' : 'low';
  const callers = [...new Set(per.flatMap((r) => r.dependents))].slice(0, 20);
  return { files: per, dependentCount, testCount, routeCount, sensitive, risk, callers };
}

/**
 * A compact brief handed to the implementer: the callers it must not break and the risk of the
 * change, so behaviour-preserving edits stay behaviour-preserving. Null when nothing to say.
 */
export function blastRadiusBlurb(task) {
  const b = blastRadiusForTask(task);
  if (!b) return null;
  const known = b.files.filter((r) => r.exists && (r.dependentCount || r.exportCount || r.testCount));
  if (!known.length && b.risk === 'low') return null;
  const lines = ['BLAST RADIUS — what this change can break:'];
  for (const r of known) {
    const api = r.exports.length ? ` public API: ${r.exports.slice(0, 8).join(', ')}${r.exports.length > 8 ? '…' : ''};` : '';
    lines.push(`- ${r.file} —${api} imported by ${r.dependentCount} module(s)${r.testCount ? `, covered by ${r.testCount} test(s)` : ', not directly tested'}${r.routeCount ? `, feeds ${r.routeCount} route module(s)` : ''}.`);
  }
  if (b.callers.length) lines.push(`Callers that must keep working: ${b.callers.slice(0, 10).join(', ')}${b.callers.length > 10 ? '…' : ''}.`);
  lines.push(
    b.risk === 'high'
      ? `Risk: HIGH${b.sensitive ? ' (sensitive area — auth/payment/migration)' : ' (wide reach)'}. Preserve every exported signature and its behaviour exactly; do not rename or remove exports.`
      : b.risk === 'medium'
        ? 'Risk: medium. Keep the exported API stable — several modules depend on it.'
        : 'Keep the exported API stable.',
  );
  return lines.join('\n');
}

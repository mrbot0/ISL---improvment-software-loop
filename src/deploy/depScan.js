import path from 'node:path';
import { spawn } from 'node:child_process';
import { emit } from '../bus.js';
import { REPO_ROOT } from '../config.js';
import { projectCache } from '../core/projectCache.js';
import { getSetting, setSetting } from '../db.js';
import { announceCriticalVulnerabilities } from '../core/governance.js';
import { readDependencies } from '../core/dependencyManifests.js';
import { audit } from '../platform/platformDb.js';
import { log } from '../logger.js';
import { askOsv } from './osv.js';

const lg = log.for('dependencies');
/** Beyond this many npm projects the rest is said to be unchecked: each one takes seconds, one after the other. */
const MAX_NPM = 12;

/**
 * KNOWN VULNERABILITIES IN THE DEPENDENCIES.
 *
 * The most serious holes of an application are often not in the code anybody here writes, but in what it
 * depends on. npm projects are asked to `npm audit`, which knows more about them; everything else (Python,
 * Go, Rust, Ruby, PHP, .NET, Java, Dart, Elixir, and npm projects locked by Yarn or pnpm) is looked up on
 * osv.dev, once somebody has agreed to send it the names of the packages.
 *
 * What could not be checked is said, never counted as clean.
 */

const LOOKUP = 'dependencyLookup';
/** May the names and versions of the packages be sent to osv.dev? No, until a person says so. */
export const lookupAllowed = () => getSetting(LOOKUP, false) === true;
export function allowLookup(on, actor = 'system') {
  setSetting(LOOKUP, on === true);
  audit('dependencies.lookup_changed', { actor, detail: { allowed: on === true, host: 'api.osv.dev' } });
  return lookupAllowed();
}

function npmAudit(cwd, timeoutMs = 60_000) {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    let child;
    try {
      // shell:true so the OS resolves `npm` (npm.cmd on Windows — Node 22 blocks spawning a
      // .cmd directly). The args are fixed and safe, so shell quoting isn't a concern here.
      child = spawn('npm audit --json', { cwd, windowsHide: true, shell: true });
    } catch {
      return finish(null);
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish(null);
    }, timeoutMs);
    if (timer.unref) timer.unref();
    child.stdout?.on('data', (d) => (out += d));
    child.on('error', () => { clearTimeout(timer); finish(null); }); // npm not found, etc.
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        const v = j.metadata?.vulnerabilities || null;
        // npm v7+ advisory map: package -> { severity, via: [{title,url,...}] }
        const top = [];
        for (const [name, info] of Object.entries(j.vulnerabilities || {})) {
          const via = (info.via || []).find((x) => typeof x === 'object');
          if (info.severity === 'critical' || info.severity === 'high') {
            top.push({ name, severity: info.severity, title: via?.title || '', url: via?.url || '' });
          }
        }
        finish({ vulnerabilities: v, top: top.slice(0, 12) });
      } catch {
        finish(null);
      }
    });
  });
}

// A dependency scan runs npm audit across several projects (slow, needs network), so the last
// result is cached and served instantly; the dashboard triggers a fresh scan in the background.
const lastScan = projectCache('dependency-scan'); // of the active project: another one has other libraries
export function getLastDependencyScan() {
  return lastScan.peek() ?? null;
}

const none = () => ({ critical: 0, high: 0, moderate: 0, low: 0, info: 0, unrated: 0, total: 0 });

/** Scan everything the repository depends on. Returns the counts for each project and the worst advisories. */
export async function scanDependencies({ root = REPO_ROOT, auditNpm = npmAudit, ask = askOsv } = {}) {
  const asked = REPO_ROOT;
  const sets = readDependencies(root);
  const isNpm = (s) => s.ecosystem === 'npm' && /(?:package-lock|npm-shrinkwrap)\.json$/.test(s.file);
  const totals = none();
  const about = (s) => ({ dir: s.dir, ecosystem: s.ecosystem, packages: s.packages.length, ...(s.loose ? { loose: s.loose } : {}) });
  const count = (vulnerabilities) => { for (const k of Object.keys(totals)) totals[k] += vulnerabilities[k] || 0; };

  // One project at a time: npm audit is slow, but two of them at once slow each other down.
  const byNpm = [];
  for (const [i, s] of sets.filter(isNpm).entries()) {
    const res = i < MAX_NPM ? await auditNpm(path.join(root, s.dir)) : null;
    if (!res?.vulnerabilities) { byNpm.push({ ...about(s), status: 'unavailable' }); continue; }
    count(res.vulnerabilities);
    byNpm.push({ ...about(s), status: 'ok', vulnerabilities: res.vulnerabilities, top: res.top });
  }

  // A list nobody can read, and one with no exact version in it: there is nothing to ask about them.
  const mute = (s) => s.unreadable || !s.packages.length;
  const byOsv = sets.filter((s) => !isNpm(s) && mute(s)).map((s) => ({ ...about(s), status: s.unreadable ? 'unreadable' : 'loose' }));
  const others = sets.filter((s) => !isNpm(s) && !mute(s));
  let problem = null;
  if (others.length && !lookupAllowed()) {
    byOsv.push(...others.map((s) => ({ ...about(s), status: 'held' })));
  } else if (others.length) {
    try {
      const found = await ask(others);
      others.forEach((s, i) => {
        const vulnerabilities = none();
        for (const v of found[i]) { vulnerabilities[v.severity]++; vulnerabilities.total++; }
        count(vulnerabilities);
        byOsv.push({ ...about(s), status: 'ok', vulnerabilities, top: found[i].slice(0, 12) });
      });
    } catch (err) {
      problem = err.message;
      lg.warn(`the vulnerabilities could not be looked up: ${err.message}`);
      byOsv.push(...others.map((s) => ({ ...about(s), status: 'unavailable' })));
    }
  }

  const scan = { projects: [...byNpm, ...byOsv], totals, lookup: lookupAllowed(), ...(problem ? { problem } : {}), scannedAt: Date.now() };
  if (REPO_ROOT === asked) lastScan.set(scan); // the operator can open another project while this one is being scanned
  emit('dependencies.checked', { critical: totals.critical, high: totals.high });
  try { announceCriticalVulnerabilities(scan); } catch { /* the scan matters more than its announcement */ }
  return scan;
}

// Background scan guard so overlapping triggers don't stack npm-audit runs.
let _scanning = false;
export function isDependencyScanRunning() {
  return _scanning;
}
export function startDependencyScan(opts = {}) {
  if (_scanning) return false;
  _scanning = true;
  scanDependencies(opts)
    .catch(() => {})
    .finally(() => { _scanning = false; });
  return true;
}

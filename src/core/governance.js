import fs from 'node:fs';
import path from 'node:path';
import { db, getSetting, setSetting } from '../db.js';
import { REPO_ROOT, PRODUCT_DIRS } from '../config.js';
import { matches } from '../glob.js';
import { SECRET_RULES } from '../iteration/securityGate.js';
import { scanFiles } from '../iteration/structuralScan.js';
import { getHealthGuard } from './autonomy.js';
import { emit } from '../bus.js';
import { LOCKFILES } from './lockfiles.js';

/**
 * ENTERPRISE GOVERNANCE — the controls an organisation needs before it lets an autonomous agent
 * near its code. Five capabilities, all deterministic:
 *
 *   1. QUALITY GATES      — per-project thresholds (min score, max risk, required checks) that a
 *                           change must clear. The organisation's bar, not the model's opinion.
 *   2. PROTECTED PATHS    — globs the fleet may never touch autonomously (payments, migrations,
 *                           infra, licences). A list the operator saved is a hard boundary, whatever any
 *                           model says; the built-in one holds the change for a person.
 *   3. REPO SECRET SCAN   — the whole working tree, not just the diff: finds credentials that were
 *                           already committed before ISL arrived.
 *   4. LICENCE INVENTORY  — every dependency licence, flagged by policy (copyleft/unknown), so a
 *                           legal review has real data.
 *   5. ANNOUNCEMENTS      — the two facts worth telling other tools about that no single step of a run
 *                           knows: the health fell, a scan found a critical vulnerability. Who is told,
 *                           and how, is in src/connect.
 */

/* ───────────────────────────── 1. quality gates ───────────────────────────── */

const DEFAULT_GATES = {
  minScore: 60,          // a change below this never commits
  maxRisk: 'medium',     // highest blast risk allowed to auto-land
  requireTests: false,   // the change must touch or add a test
  requireGreenBuild: true,
  blockOnHighCve: false, // refuse to promote while a critical CVE is open
};

const RISK_RANK = { low: 0, medium: 1, high: 2 };

function readGates(s) {
  const score = s.minScore == null || s.minScore === '' ? NaN : Number(s.minScore);
  return {
    minScore: Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : DEFAULT_GATES.minScore,
    maxRisk: s.maxRisk in RISK_RANK ? s.maxRisk : DEFAULT_GATES.maxRisk,
    requireTests: s.requireTests != null ? !!s.requireTests : DEFAULT_GATES.requireTests,
    requireGreenBuild: s.requireGreenBuild != null ? !!s.requireGreenBuild : DEFAULT_GATES.requireGreenBuild,
    blockOnHighCve: s.blockOnHighCve != null ? !!s.blockOnHighCve : DEFAULT_GATES.blockOnHighCve,
  };
}

export const getQualityGates = () => readGates(getSetting('qualityGates', null) || {});

export function setQualityGates(patch = {}) {
  setSetting('qualityGates', readGates({ ...getQualityGates(), ...patch }));
  return getQualityGates();
}

/**
 * The score a run must reach: the target of the project, or the gate when it asks for more. The gate counts
 * only once it was saved, so its suggested value cannot raise a target somebody lowered on purpose.
 */
export function scoreBar(target) {
  const gate = getSetting('qualityGates', null) ? getQualityGates().minScore : 0;
  return gate > target ? { min: gate, because: ` (quality gate minScore = ${gate})` } : { min: target, because: '' };
}

/** Why a change of this risk may not land without a person, or null. */
export function riskAboveGate(risk) {
  const { maxRisk } = getQualityGates();
  return RISK_RANK[risk] > RISK_RANK[maxRisk] ? `quality gate maxRisk = ${maxRisk}: this change is ${risk} risk` : null;
}

/* ──────────────────────────── 2. protected paths ──────────────────────────── */

const DEFAULT_PROTECTED = [
  '**/migrations/**', '**/*.env*', '**/secrets/**', 'LICENSE', 'LICENSE.*', '**/terraform/**', ...LOCKFILES,
];

/**
 * True once the operator saved a list, even an empty one. A saved list is a hard boundary: the agents cannot
 * write there and a change that does it anyway is refused. The built-in list only makes the change wait for a
 * person and keeps it out of the automatic release: as a hard boundary it would stop every change to a
 * database schema, which needs a migration.
 */
export const protectedPathsSaved = () => Array.isArray(getSetting('protectedPaths', null));

export const getProtectedPaths = () => (protectedPathsSaved() ? getSetting('protectedPaths') : DEFAULT_PROTECTED);

/** Save the list of the operator. `null` forgets it and goes back to the built-in one. */
export function setProtectedPaths(list) {
  const clean = Array.isArray(list) ? list.map((p) => String(p).trim()).filter(Boolean).slice(0, 200) : null;
  setSetting('protectedPaths', clean);
  return getProtectedPaths();
}

const fromRoot = (p) => String(p).trim().replace(/\\/g, '/').replace(/^\.?\/+/, '').toLowerCase();

/**
 * Whether a rule covers a file. Case does not count, because LICENSE and license are one file on some systems.
 * A rule that names a folder (`payments`, `payments/`) covers what is inside: a rule that never matches is
 * worse than no rule.
 */
export function covers(rule, file) {
  const rel = fromRoot(file);
  const glob = fromRoot(rule).replace(/\/+$/, '');
  if (!glob) return false;
  return matches(rel, glob) || (!/[*?{]/.test(glob.split('/').at(-1)) && matches(rel, `${glob}/**`));
}

/** Which of these files are protected, and by which rule. */
export function protectedViolations(files = []) {
  const rules = getProtectedPaths();
  return files.flatMap((f) => {
    const rule = rules.find((r) => covers(r, f));
    return rule ? [{ file: String(f).replace(/\\/g, '/'), rule }] : [];
  });
}

/** The same, for a hard boundary: empty while the operator has saved no list. */
export const forbiddenPaths = (files = []) => (protectedPathsSaved() ? protectedViolations(files) : []);

/** The rules a planner or an implementer has to know before it starts. Empty when there are none. */
export function operatorRulesBrief() {
  const lines = [];
  const closed = protectedPathsSaved() ? getProtectedPaths() : [];
  if (closed.length) {
    lines.push(`PROTECTED PATHS, set by the operator: ${closed.join(', ')}. No task may create, edit, move or delete a file that matches one of them: such a change is refused. Plan other work instead.`);
  }
  if (getQualityGates().requireTests) lines.push('A TEST IS REQUIRED, set by the operator: a batch that adds or edits no test file is refused. Plan the test in the same task as the code it covers.');
  return lines.join('\n');
}

/* ─────────────────────────── 3. repo-wide secret scan ─────────────────────── */

const SECRET_PATTERNS = [
  { id: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/, severity: 'critical' },
  { id: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/, severity: 'critical' },
  { id: 'aws-secret', re: /\baws_secret_access_key\s*[=:]\s*['"][A-Za-z0-9/+=]{40}['"]/i, severity: 'critical' },
  { id: 'stripe-live', re: /\bsk_live_[0-9a-zA-Z]{16,}\b/, severity: 'critical' },
  { id: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/, severity: 'critical' },
  { id: 'slack-token', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/, severity: 'high' },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/, severity: 'high' },
  // The keys the check on a new change knows too, and that have a shape of their own.
  ...SECRET_RULES.filter((r) => ['anthropic-key', 'openai-key', 'npm-token', 'telegram-bot', 'webhook-address'].includes(r.kind)).map((r) => ({ id: r.kind, re: r.re, severity: 'critical' })),
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, severity: 'medium' },
  { id: 'generic-password', re: /\b(password|passwd|pwd|secret|api_?key|token)\s*[=:]\s*['"][^'"\s]{8,}['"]/i, severity: 'medium' },
  { id: 'connection-string', re: /\b(mongodb(\+srv)?|postgres(ql)?|mysql|redis):\/\/[^\s'"]*:[^\s'"@]+@/i, severity: 'high' },
];

// Sample/example files legitimately contain placeholder credentials.
const SECRET_IGNORE = /(\.example|\.sample|\.template|\.md$|test|spec|fixture|mock|__tests__)/i;

/** Scan the whole working tree for committed credentials (not just the current diff). */
export function scanRepoSecrets(options) {
  const work = lookForSecrets(options);
  for (;;) { const step = work.next(); if (step.done) return step.value; }
}
/** The same, giving way to the requests in between: a large repository is thousands of files. */
export async function scanRepoSecretsQuietly(options) {
  const work = lookForSecrets(options);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    await new Promise((go) => { setImmediate(go); });
  }
}
function* lookForSecrets({ root = REPO_ROOT, maxFindings = 200 } = {}) {
  const files = scanFiles({ root, dirs: PRODUCT_DIRS });
  const findings = [];
  let scanned = 0;
  for (const f of files) {
    if (findings.length >= maxFindings) break;
    if (SECRET_IGNORE.test(f.file)) continue;
    let text;
    try {
      const abs = path.join(root, f.file);
      if (fs.statSync(abs).size > 400_000) continue;
      text = fs.readFileSync(abs, 'utf8');
    } catch { continue; }
    if (++scanned % 25 === 0) yield;
    const lines = text.split('\n');
    for (const p of SECRET_PATTERNS) {
      for (let i = 0; i < lines.length; i++) {
        if (!p.re.test(lines[i])) continue;
        findings.push({
          file: f.file, line: i + 1, kind: p.id, severity: p.severity,
          // Never echo the secret itself — just enough context to locate it.
          excerpt: lines[i].trim().slice(0, 40).replace(/[A-Za-z0-9_\-+/=]{12,}/g, '••••'),
        });
        break; // one finding per pattern per file is enough to act on
      }
    }
  }
  const bySeverity = findings.reduce((a, f) => ({ ...a, [f.severity]: (a[f.severity] || 0) + 1 }), {});
  return { scanned, total: findings.length, bySeverity, findings: findings.slice(0, maxFindings), scannedAt: Date.now() };
}

/* ───────────────────────────── 4. licence inventory ───────────────────────── */

const COPYLEFT = /^(GPL|AGPL|LGPL|SSPL|EUPL|CDDL|MPL)/i;
const PERMISSIVE = /^(MIT|ISC|BSD|Apache|Unlicense|CC0|0BSD|Python|Zlib)/i;

/**
 * Package roots are where `node_modules` actually lives — NOT the product source dirs
 * (`backend/server`, `frontend/app`), which never contain one. Discover them by walking shallowly
 * for a directory that has both a package.json and an installed tree.
 */
function npmRoots(root, depth = 0, out = []) {
  if (depth > 3 || out.length >= 12) return out;
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  const names = new Set(entries.filter((e) => e.isDirectory() || e.isFile()).map((e) => e.name));
  if (names.has('package.json') && names.has('node_modules')) out.push(path.relative(REPO_ROOT, root).split(path.sep).join('/') || '.');
  for (const e of entries) {
    if (e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.') && !['dist', 'build', 'coverage'].includes(e.name)) {
      npmRoots(path.join(root, e.name), depth + 1, out);
    }
  }
  return out;
}

/** Read installed dependency licences from node_modules (no network). */
export function licenceInventory({ root = REPO_ROOT, maxDirs = 8 } = {}) {
  const projects = [];
  const seen = new Map(); // licence → count
  const flagged = [];

  const dirs = npmRoots(root).slice(0, maxDirs);
  for (const d of [...new Set(dirs)]) {
    const nm = path.join(root, d, 'node_modules');
    if (!fs.existsSync(nm)) continue;
    let pkgs = 0;
    let entries;
    try { entries = fs.readdirSync(nm, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const scoped = e.name.startsWith('@');
      const subdirs = scoped ? (() => { try { return fs.readdirSync(path.join(nm, e.name)); } catch { return []; } })() : [null];
      for (const sub of subdirs) {
        const pkgDir = sub ? path.join(nm, e.name, sub) : path.join(nm, e.name);
        try {
          const pj = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
          const lic = typeof pj.license === 'string' ? pj.license : (pj.license?.type || pj.licenses?.[0]?.type || 'UNKNOWN');
          pkgs++;
          seen.set(lic, (seen.get(lic) || 0) + 1);
          if (COPYLEFT.test(lic)) flagged.push({ name: pj.name, version: pj.version, license: lic, why: 'copyleft — review before shipping' });
          else if (!PERMISSIVE.test(lic)) flagged.push({ name: pj.name, version: pj.version, license: lic, why: 'unrecognised licence — needs review' });
        } catch { /* not a package */ }
      }
    }
    if (pkgs) projects.push({ dir: d, packages: pkgs });
  }

  const byLicence = [...seen.entries()].map(([license, count]) => ({ license, count, category: COPYLEFT.test(license) ? 'copyleft' : PERMISSIVE.test(license) ? 'permissive' : 'unknown' }))
    .sort((a, b) => b.count - a.count);
  return { projects, byLicence, flagged: flagged.slice(0, 100), flaggedCount: flagged.length, scannedAt: Date.now() };
}

/* ───────────────────────────── 5. announcements ───────────────────────────── */

let announced = null; // the snapshot the last announcement was about

/**
 * Say that the health of the code fell, when the last snapshot is the one that went past the guard of the
 * operator. Call it after a snapshot is written; a second call for the same snapshot says nothing.
 */
export function announceHealthDrop() {
  const rows = db.prepare('SELECT id, score FROM health_snapshots ORDER BY id DESC LIMIT 11').all();
  const guard = getHealthGuard();
  const dropAt = (i) => (rows[i] ? Math.max(...rows.slice(i, i + 10).map((r) => r.score)) - rows[i].score : 0);
  if (!rows.length || announced === rows[0].id || dropAt(0) < guard || dropAt(1) >= guard) return false;
  announced = rows[0].id;
  emit('health.dropped', { health: rows[0].score, peak: rows[0].score + dropAt(0), drop: dropAt(0), guard });
  return true;
}

/** Say that a finished dependency scan found critical vulnerabilities. Call it with the result of the scan. */
export function announceCriticalVulnerabilities(scan) {
  const critical = scan?.totals?.critical || 0;
  if (!critical) return false;
  const packages = (scan.projects || []).flatMap((p) => (p.top || []).filter((t) => t.severity === 'critical').map((t) => t.name));
  emit('cve.critical', { critical, packages: [...new Set(packages)], scannedAt: scan.scannedAt ?? null });
  return true;
}

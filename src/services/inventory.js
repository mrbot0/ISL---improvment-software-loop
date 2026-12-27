import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../config.js';
import { isTestPath, projectRoots, repoFiles } from '../core/projectRoots.js';
import { LANGUAGES, isCodeLanguage, languageOf } from '../languages.js';

/**
 * A static read of how well the services actually hang together.
 *
 * This is not a linter and it does not pretend to be sound — it is a cheap,
 * honest sweep for the handful of integration defects that account for most real
 * outages in a system shaped like this one: a call that leaves the process with no
 * timeout, a retry wrapped around something that must not be retried, an error
 * swallowed into a misleading success. It gives the Services manager something
 * concrete to point at and the planner something specific to fix, instead of
 * "improve the services".
 */

/** The languages the checks below can read. In any other one a service is listed, and not judged. */
const READS = new Set(['javascript', 'typescript']);
/** A script or a container file sets a service up; it is the service itself only when there is nothing else. */
const isSetup = (key) => LANGUAGES[key].family === 'ops';

/** Calls that leave the process. These are the ones that need a timeout and a failure path. */
const OUTBOUND = /\b(?:fetch|axios(?:\.\w+)?|got|superagent|http\.request|https\.request)\s*\(/g;
const HAS_TIMEOUT = /\b(?:timeout|signal|AbortSignal|AbortController|timeoutMs|deadline)\b/;

/** Actual retry machinery — not the word "retry" in a comment. */
const RETRY_CODE = /\b(?:pRetry|p_retry|retryPolicy|withRetry|maxRetries|retryCount|backoff)\b|\bfor\s*\([^)]*attempt|\bwhile\s*\([^)]*attempt/i;
const NON_IDEMPOTENT = /\b(?:charge|capture|refund|transfer|withdraw|createPayment|createOrder|placeOrder)\s*\(/i;

/**
 * Evidence that the author DID think about double delivery. A retry over an
 * operation guarded by an idempotency key or an event-id dedup is not a bug — it is
 * the correct design, and flagging it would send an agent to "fix" working code.
 */
const IDEMPOTENT = /\b(?:idempoten\w*|idempotency[_-]?key|dedup\w*|eventId|event_id|upsert|ON CONFLICT)\b/i;

const SWALLOW = /catch\s*\([^)]*\)\s*\{\s*\}/g;
const CATCH_RETURN_OK = /catch\s*\([^)]*\)\s*\{[^}]{0,200}?res\.(?:json|send)\s*\(|catch\s*\([^)]*\)\s*\{[^}]{0,200}?res\.status\(\s*200/g;

/**
 * Comments are not code.
 *
 * The first version of this scanner matched raw source, and confidently reported two
 * CRITICAL "retry on a non-idempotent operation" findings. One was the word `retry`
 * inside the comment `// retry → DLQ`. The other was a handler whose comments
 * *explain its idempotency*. Both were correct code; both would have been handed to
 * an agent to "fix". A scanner that cries wolf is worse than no scanner, so strip the
 * prose before looking for defects.
 */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '') // block comments
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1') // line comments (leaving `http://` alone)
    .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""'); // string literals
}

function analyseFile(abs, rel) {
  let raw;
  try {
    raw = fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
  const src = stripComments(raw);
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  const findings = [];

  // An outbound call with nothing that looks like a deadline anywhere near it.
  for (const m of src.matchAll(OUTBOUND)) {
    const window = src.slice(Math.max(0, m.index - 200), m.index + 400);
    if (!HAS_TIMEOUT.test(window)) {
      findings.push({
        kind: 'no_timeout',
        severity: 'high',
        line: lineOf(m.index),
        detail: 'a call leaves the process with no timeout — a hung dependency takes the whole request with it',
      });
    }
  }

  // Retry around something that must not be retried — UNLESS the code guards against
  // double delivery, in which case retrying is exactly right.
  if (RETRY_CODE.test(src) && NON_IDEMPOTENT.test(src) && !IDEMPOTENT.test(raw)) {
    findings.push({
      kind: 'unsafe_retry',
      severity: 'critical',
      detail:
        'an operation that is not safe to repeat is retried — nothing in the file checks whether it already ' +
        'happened (no idempotency key, no deduplication), so one request can be carried out twice',
    });
  }

  // Errors quietly dropped.
  for (const m of src.matchAll(SWALLOW)) {
    findings.push({
      kind: 'swallowed_error',
      severity: 'medium',
      line: lineOf(m.index),
      detail: 'an empty catch block: the failure is discarded and the caller cannot tell',
    });
  }
  for (const m of src.matchAll(CATCH_RETURN_OK)) {
    findings.push({
      kind: 'error_as_success',
      severity: 'high',
      line: lineOf(m.index),
      detail: 'a catch block answers with a success response — the caller cannot distinguish failure from success',
    });
  }

  return findings.length ? { file: rel, findings } : null;
}

/** Which other services does this one talk to? Names appear in URLs and env vars. */
function crossRefs(files, names, selfName) {
  const hits = new Set();
  for (const { abs } of files) {
    let src;
    try {
      src = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    for (const n of names) {
      if (n === selfName) continue;
      const name = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-_]/g, '[-_]');
      const re = new RegExp(`\\b${name}[_-]?(?:service|svc|url|host|api)\\b|/${name}/|['"\`]${name}['"\`]`, 'i');
      if (re.test(src)) hits.add(n);
    }
  }
  return [...hits];
}

/** Where a program usually starts, in the languages where that is a file with a known name. */
const ENTRY = /^((src|app|cmd\/[^/]+)\/)?(index|main|server|app)\.\w+$|(^|\/)(manage\.py|Program\.(cs|fs|vb)|(App|Main|\w*Application)\.(java|kt|scala))$/;

/**
 * Inventory every service: its size, its language, whether it boots, who it talks
 * to, and what is wrong at its seams.
 */
export function inventoryServices() {
  const root = path.join(REPO_ROOT, 'services');
  let names = [];
  try {
    names = fs.readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
      .map((d) => d.name)
      .sort();
  } catch { /* the project has no services folder */ }
  if (!names.length) {
    return { services: [], totals: { services: 0, findings: 0, critical: 0, high: 0 }, health: null, scannedAt: Date.now() };
  }

  const services = names.map((name) => {
    const dir = path.join(root, name);
    const all = repoFiles(dir);
    const code = all
      .map((f) => ({ f, key: languageOf(path.posix.basename(f)) }))
      .filter(({ f, key }) => key && isCodeLanguage(key) && !isTestPath(f));
    const product = code.filter(({ key }) => !isSetup(key));
    const hasManifest = projectRoots(dir).length > 0;
    const hasDeps = ['node_modules', 'vendor', '.venv', 'venv', 'target'].some((d) => fs.existsSync(path.join(dir, d)));

    // The state that matters most here, and that a naive scan hides: a service
    // directory that has its dependencies installed and NO SOURCE AT ALL. It looks
    // like a service, it is counted like a service, and it does nothing. Reporting
    // that as "healthy, no findings" would be a lie of omission — an unimplemented
    // service is the largest integration gap there is.
    // A folder with only a container file or a script, and no manifest, is a ready-made program being set up.
    const source = (product.length || hasManifest || hasDeps ? product : code)
      .map(({ f, key }) => ({ abs: path.join(dir, f), rel: `services/${name}/${f}`, f, key }));
    const hasSource = source.length > 0;
    const state = hasSource ? 'implemented' : hasDeps || hasManifest ? 'scaffold' : 'empty';

    const uses = new Map();
    for (const { key } of source) uses.set(key, (uses.get(key) || 0) + 1);
    const main = [...uses].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const checked = READS.has(main);

    const issues = [];
    for (const f of source) {
      const r = READS.has(f.key) ? analyseFile(f.abs, f.rel) : null;
      if (r) issues.push(r);
    }
    const findings = issues.flatMap((i) => i.findings.map((f) => ({ ...f, file: i.file })));

    if (!hasSource) {
      findings.push({
        kind: 'not_implemented',
        severity: 'high',
        file: `services/${name}/`,
        detail:
          state === 'scaffold'
            ? `the ${name} service is set up but contains no source code — it is declared in the architecture ` +
              `and does nothing. Whatever the rest of the project expects of it is missing, or hard-coded somewhere else.`
            : `the ${name} service directory has no code in it — it appears in the architecture and is not a service at all.`,
      });
    }

    const bySeverity = findings.reduce((a, f) => ({ ...a, [f.severity]: (a[f.severity] || 0) + 1 }), {});

    // An unimplemented service is not "healthy with no findings" — it is a hole in
    // the architecture, and scoring it 100 would hide exactly the thing worth seeing.
    // One nobody could check has no score at all, unless its few readable files gave something away.
    const penalty = (bySeverity.critical || 0) * 30 + (bySeverity.high || 0) * 12 + (bySeverity.medium || 0) * 4;
    const health = hasSource ? Math.max(0, 100 - penalty) : 0;
    const scored = !hasSource || checked || findings.length > 0;

    return {
      name,
      language: main ? LANGUAGES[main].name : null,
      state,
      checked,
      files: source.length,
      entry: source.map(({ f }) => f).filter((f) => ENTRY.test(f)).sort((a, b) => a.length - b.length)[0] ?? null,
      hasTests: all.some(isTestPath),
      hasDockerfile: all.includes('Dockerfile'),
      hasDeps,
      dependsOn: crossRefs(source, names, name),
      findings,
      bySeverity,
      ...(scored && { health }),
    };
  });

  const all = services.flatMap((s) => s.findings);
  const implemented = services.filter((s) => s.state === 'implemented');
  const scaffolds = services.filter((s) => s.state !== 'implemented');

  const totals = {
    services: services.length,
    implemented: implemented.length,
    scaffolds: scaffolds.length,
    findings: all.length,
    critical: all.filter((f) => f.severity === 'critical').length,
    high: all.filter((f) => f.severity === 'high').length,
    medium: all.filter((f) => f.severity === 'medium').length,
    noTimeout: all.filter((f) => f.kind === 'no_timeout').length,
    unsafeRetry: all.filter((f) => f.kind === 'unsafe_retry').length,
    notImplemented: scaffolds.length,
  };

  // Health across the whole mesh, counting the empty ones for what they are and leaving out the unread ones.
  const scored = services.filter((s) => s.health != null);
  const health = scored.length ? Math.round(scored.reduce((a, s) => a + s.health, 0) / scored.length) : null;

  return { services, totals, health, scannedAt: Date.now() };
}

/**
 * Turn the worst integration findings into backlog-ready task seeds, so the
 * planner has something specific to hand the services agent rather than a vibe.
 */
export function integrationBacklog(limit = 5) {
  const { services } = inventoryServices();
  const rank = { critical: 3, high: 2, medium: 1 };
  return services
    .flatMap((s) => s.findings.map((f) => ({ ...f, service: s.name })))
    .sort((a, b) => (rank[b.severity] || 0) - (rank[a.severity] || 0))
    .slice(0, limit)
    .map((f) => ({
      title: `${f.service}: ${f.detail.split('—')[0].trim()}`,
      description: `${f.file}${f.line ? `:${f.line}` : ''} — ${f.detail}`,
      area: 'services',
      // Above the default 50 that research-sourced features get: a seam that can do
      // the same thing twice outranks a nice-to-have.
      priority: f.severity === 'critical' ? 95 : f.severity === 'high' ? 80 : 60,
      file: f.file,
    }));
}

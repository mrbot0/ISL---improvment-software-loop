import { db, registerSchema } from '../db.js';

/**
 * Per-project compliance store: the findings from checking the project's code
 * against the best-practices knowledge base, per language, plus a rolling record
 * of check runs. Registered so it lives in the active project's database.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS compliance_findings (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    ts         INTEGER NOT NULL,
    language   TEXT NOT NULL,
    rel_path   TEXT,
    line       INTEGER,
    category   TEXT NOT NULL DEFAULT 'maintainability',
    severity   TEXT NOT NULL DEFAULT 'medium',
    title      TEXT NOT NULL,
    message    TEXT NOT NULL,
    practice   TEXT,
    resolved   INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_comp_lang ON compliance_findings(language);
  CREATE INDEX IF NOT EXISTS idx_comp_resolved ON compliance_findings(resolved);

  CREATE TABLE IF NOT EXISTS compliance_runs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ts            INTEGER NOT NULL,
    languages     TEXT,
    files_checked INTEGER NOT NULL DEFAULT 0,
    violations    INTEGER NOT NULL DEFAULT 0,
    score         INTEGER
  );

  CREATE TABLE IF NOT EXISTS compliance_files (
    rel_path   TEXT PRIMARY KEY,
    language   TEXT NOT NULL,
    checked_at INTEGER NOT NULL
  );
  `);
});

const now = () => Date.now();
const J = (v) => JSON.stringify(v ?? null);
const P = (v, d = null) => {
  if (v == null) return d;
  try {
    return JSON.parse(v);
  } catch {
    return d;
  }
};

/** What was known about these files makes room for what the check has just found: the others keep theirs. */
export function clearFindingsOf(relPaths) {
  const gone = db.prepare('DELETE FROM compliance_findings WHERE resolved = 0 AND (rel_path = ? OR rel_path IS NULL)');
  for (const rel of relPaths) gone.run(rel);
}

/** When each file was last checked. */
export const filesChecked = () => new Map(db.prepare('SELECT rel_path, checked_at FROM compliance_files').all().map((r) => [r.rel_path, r.checked_at]));
export const noteFileChecked = (relPath, language) =>
  db.prepare('INSERT INTO compliance_files (rel_path, language, checked_at) VALUES (?, ?, ?) ON CONFLICT(rel_path) DO UPDATE SET language = excluded.language, checked_at = excluded.checked_at').run(relPath, language, now());
export function forgetFiles(relPaths) {
  for (const rel of relPaths) db.prepare('DELETE FROM compliance_files WHERE rel_path = ?').run(rel);
}

export function addComplianceFinding(f) {
  db.prepare(
    `INSERT INTO compliance_findings (ts, language, rel_path, line, category, severity, title, message, practice)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    now(),
    f.language,
    f.relPath ?? null,
    f.line ?? null,
    f.category || 'maintainability',
    f.severity || 'medium',
    String(f.title || 'Best-practice violation').slice(0, 200),
    String(f.message || '').slice(0, 1000),
    f.practice ?? null,
  );
}

const rowToFinding = (r) => ({
  id: r.id,
  ts: r.ts,
  language: r.language,
  relPath: r.rel_path,
  line: r.line,
  category: r.category,
  severity: r.severity,
  title: r.title,
  message: r.message,
  practice: r.practice,
  resolved: !!r.resolved,
});

export function listComplianceFindings({ onlyOpen = true, language = null, limit = 300 } = {}) {
  const where = [];
  const args = [];
  if (onlyOpen) where.push('resolved = 0');
  if (language) {
    where.push('language = ?');
    args.push(language);
  }
  args.push(limit);
  return db
    .prepare(`SELECT * FROM compliance_findings ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`)
    .all(...args)
    .map(rowToFinding);
}

export function resolveComplianceFinding(id) {
  db.prepare('UPDATE compliance_findings SET resolved = 1 WHERE id = ?').run(id);
}

export function recordComplianceRun({ languages, filesChecked, violations, score }) {
  db.prepare('INSERT INTO compliance_runs (ts, languages, files_checked, violations, score) VALUES (?, ?, ?, ?, ?)').run(
    now(),
    J(languages),
    filesChecked,
    violations,
    score,
  );
}

export function lastComplianceRun() {
  const r = db.prepare('SELECT * FROM compliance_runs ORDER BY id DESC LIMIT 1').get();
  return r ? { id: r.id, ts: r.ts, languages: P(r.languages, []), filesChecked: r.files_checked, violations: r.violations, score: r.score } : null;
}

export function complianceByLanguage() {
  const rows = db
    .prepare(
      `SELECT language,
              COUNT(*) violations,
              SUM(CASE WHEN severity IN ('high','critical') THEN 1 ELSE 0 END) severe
       FROM compliance_findings WHERE resolved = 0 GROUP BY language ORDER BY violations DESC`,
    )
    .all();
  return rows.map((r) => ({ language: r.language, violations: r.violations, severe: r.severe }));
}

export const countOpenViolations = () => db.prepare('SELECT COUNT(*) n FROM compliance_findings WHERE resolved = 0').get().n;

import { lastComplianceRun } from '../bestpractices/complianceDb.js';
import { db, registerSchema } from '../db.js';
import { companyFigures } from '../core/companyFigures.js';
import { inferArea } from '../core/decisionNetwork.js';
import { isTestPath } from '../core/projectRoots.js';
import { getLastDependencyScan } from '../deploy/depScan.js';
import { addFeature } from '../db_iteration.js';
import { lastCoverage } from './coverageRun.js';
import { scanFiles } from './structuralScan.js';

/**
 * TECHNICAL DEBT IN HOURS.
 *
 * What it would take to put right what is already known to be wrong. Nothing is measured here: this gives a time to
 * what the other checks found, always by the same rule, so that two areas and two months can be compared.
 * What was never measured is not a zero: it is named in `unknown`.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS debt_snapshots (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    ts         INTEGER NOT NULL,
    minutes    INTEGER NOT NULL,
    lines      INTEGER NOT NULL,
    kinds      TEXT NOT NULL,   -- JSON: minutes of each kind
    commit_sha TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_debt_ts ON debt_snapshots(ts DESC);
  `);
});

/** The rule, in minutes. The page shows it as it is. */
export const RULE = {
  tangled: { over: 15, base: 5, each: 1 }, //          a function with more branches than this
  long: { over: 80, base: 10, each: 5, every: 20 }, // a function longer than this
  bigFile: { over: 500, base: 60, each: 30, every: 250 },
  todo: { each: 10 },
  practice: { critical: 60, high: 30, medium: 15, low: 5 },
  untested: { each: 2 }, //                             a line no test goes through
  vulnerability: { critical: 60, high: 60, moderate: 30, low: 15, info: 5, unrated: 30 },
};
const steps = (value, { over, base, each, every = 1 }) => (value > over ? base + Math.ceil((value - over) / every) * each : 0);

/** How much of what the code cost is owed: the letters are the usual ones for this ratio. */
const LETTERS = [[0.05, 'A'], [0.1, 'B'], [0.2, 'C'], [0.5, 'D']];
export const letterOf = (minutes, lines, perLine) => (lines > 0 && perLine > 0 ? LETTERS.find(([most]) => minutes / (lines * perLine) <= most)?.[1] ?? 'E' : null);

const rows = (sql, ...args) => { try { return db.prepare(sql).all(...args); } catch { return []; } };

/** Every thing that is owed, with where it is and how long it takes. */
function whatIsOwed(files) {
  const items = [];
  const owe = (kind, path, minutes, n = null, name = null) => { if (minutes > 0) items.push({ kind, path, name, minutes, n }); };
  for (const f of rows('SELECT path, name, loc, complexity, todos FROM functions')) {
    if (isTestPath(f.path)) continue;
    owe('tangled', f.path, steps(f.complexity, RULE.tangled), f.complexity, f.name);
    owe('long', f.path, steps(f.loc, RULE.long), f.loc, f.name);
    owe('todo', f.path, f.todos * RULE.todo.each, f.todos, f.name);
  }
  for (const f of files) owe('bigFile', f.file, steps(f.lines, RULE.bigFile), f.lines);
  for (const f of rows('SELECT rel_path, severity, COUNT(*) AS n FROM compliance_findings WHERE resolved = 0 GROUP BY rel_path, severity')) {
    owe('practice', f.rel_path, f.n * (RULE.practice[f.severity] ?? RULE.practice.medium), f.n);
  }
  const coverage = lastCoverage();
  if (coverage?.available) {
    for (const [file, c] of Object.entries(coverage.files)) if (!isTestPath(file)) owe('untested', file, (c.lines - c.covered) * RULE.untested.each, c.lines - c.covered);
  }
  const scan = getLastDependencyScan();
  for (const p of scan?.projects ?? []) {
    for (const [severity, each] of Object.entries(RULE.vulnerability)) owe('vulnerability', null, (p.vulnerabilities?.[severity] ?? 0) * each, p.vulnerabilities?.[severity], p.dir);
  }
  const unknown = [
    !coverage?.available && 'untested',
    !scan && 'vulnerability',
    !lastComplianceRun() && 'practice',
    !rows('SELECT 1 FROM functions LIMIT 1').length && 'tangled',
  ].filter(Boolean);
  return { items, unknown };
}

const add = (sums, key, n) => { sums[key] = (sums[key] ?? 0) + n; };

/**
 * The debt of the open project: in all, by kind and by area, with the files it is in.
 * @param {{ since?: number, until?: number }} during  how far back its line goes: what is owed is always counted now
 */
export function technicalDebt({ since = 0, until = Number.MAX_SAFE_INTEGER } = {}) {
  const { hourly, minutesPerLine, currency, chosen } = companyFigures();
  const files = scanFiles().filter((f) => !f.isTest);
  const { items, unknown } = whatIsOwed(files);
  const areas = new Map();
  const areaOf = (name) => { if (!areas.has(name)) areas.set(name, { area: name, minutes: 0, lines: 0, kinds: {}, files: new Map() }); return areas.get(name); };
  const known = new Map(); // the area of a file is asked once
  const where = (file) => { if (!known.has(file)) known.set(file, inferArea([file])); return known.get(file); };
  const lines = files.reduce((n, f) => n + f.lines, 0);
  for (const f of files) areaOf(where(f.file)).lines += f.lines;

  const kinds = {};
  for (const i of items) {
    // A library belongs to the part of the project that asks for it.
    const a = areaOf(i.path ? where(i.path) : i.name && i.name !== '.' ? where(`${i.name}/package`) : inferArea([]));
    add(kinds, i.kind, i.minutes);
    a.minutes += i.minutes;
    add(a.kinds, i.kind, i.minutes);
    if (!i.path) continue;
    const f = a.files.get(i.path) ?? { file: i.path, minutes: 0, why: [] };
    f.minutes += i.minutes;
    f.why.push({ kind: i.kind, name: i.name, n: i.n, minutes: i.minutes });
    a.files.set(i.path, f);
  }
  const minutes = items.reduce((n, i) => n + i.minutes, 0);
  const money = (m) => Math.round((m / 60) * hourly);
  // Nobody has looked at the functions yet: little found is not little owed, and a grade would say it is.
  const graded = (m, n) => (unknown.includes('tangled') ? null : letterOf(m, n, minutesPerLine));
  const heaviest = (list) => list.sort((x, y) => y.minutes - x.minutes);
  return {
    minutes, lines, unknown, kinds, currency, hourly, chosen, rule: RULE, minutesPerLine,
    money: money(minutes),
    letter: graded(minutes, lines),
    areas: heaviest([...areas.values()].filter((a) => a.minutes > 0).map((a) => ({
      ...a, money: money(a.minutes), letter: graded(a.minutes, a.lines),
      files: heaviest([...a.files.values()].map((f) => ({ ...f, why: heaviest(f.why).slice(0, 6) }))).slice(0, 8),
    }))),
    trend: rows('SELECT ts, minutes, lines FROM debt_snapshots WHERE ts >= ? AND ts <= ? ORDER BY ts DESC, id DESC LIMIT 500', since, until).reverse(),
  };
}

/** Kept with the score of the code, so the two lines tell the same story. */
export function recordDebt({ commitSha = null } = {}) {
  const { minutes, lines, kinds } = technicalDebt();
  db.prepare('INSERT INTO debt_snapshots (ts, minutes, lines, kinds, commit_sha) VALUES (?, ?, ?, ?, ?)').run(Date.now(), Math.round(minutes), lines, JSON.stringify(kinds), commitSha);
  return minutes;
}

const TO_DO = {
  tangled: (w) => `${w.name} has about ${w.n} branches: take the deepest ones out into functions with a name`,
  long: (w) => `${w.name} is ${w.n} lines long: divide it`,
  bigFile: (w) => `the file has ${w.n} lines: move what belongs together into files of its own`,
  todo: (w) => `${w.name} still has ${w.n} notes of things to do: do them, or take away the ones that no longer hold`,
  practice: (w) => `${w.n} rules of good practice are not followed here`,
  untested: (w) => `${w.n} lines are not reached by any test: add tests that check what they do`,
};

/** The heaviest files of an area become work to do, one entry for each: a change stays small enough to be read. */
export function debtToBacklog({ area, max = 3 } = {}) {
  const found = technicalDebt().areas.find((a) => a.area === area);
  if (!found) throw Object.assign(new Error('nothing is owed in this area'), { status: 404 });
  const before = db.prepare('SELECT status FROM features WHERE substr(title, 1, length(?1)) = ?1');
  let added = 0;
  for (const f of found.files.slice(0, Math.min(8, Math.max(1, Number(max) || 3)))) {
    const title = `Pay back the technical debt in ${f.file}`.slice(0, 200);
    const same = before.all(title);
    if (same.some((e) => e.status !== 'done')) continue;
    addFeature({
      title: same.length ? `${title} (${same.length + 1})` : title, // done once already, and there is more by now
      area: found.area, source: 'structural', priority: 60,
      description: [`About ${Math.max(1, Math.round(f.minutes / 60))} h of work were put off in ${f.file}:`, ...f.why.map((w) => `- ${TO_DO[w.kind](w)}`),
        `Target file: ${f.file}`, 'What the code does must stay the same: the tests there are must pass as they are.'].join('\n'),
    });
    added++;
  }
  return { added };
}

import path from 'node:path';
import { isMigration } from '../agents/specialists.js';
import { REPO_ROOT } from '../config.js';
import { repoFiles } from '../core/projectRoots.js';
import { checkSchemaIntegrity } from '../runtime/schemaAgent.js';
import { gitAsync } from '../sandbox/worktree.js';
import { BaseManager } from './baseManager.js';
import { debounced, open, short } from './signals.js';

/*
 * Migrations have an order, and the name says it: 001_users.sql, V2__orders.sql, 20240131120000_add_column/migration.sql.
 * Two branches that each add "the next one" end with two of the same number, and which runs first depends on the tool.
 */
const NUMBER = /^[vV]?(\d{2,}|\d+(?=__))/;
/** @returns {{ total, folders, sameNumber: [{ folder, number, names }], last: string|null }} */
export function lookAtMigrations(files = repoFiles(REPO_ROOT)) {
  const byFolder = new Map();
  for (const f of files.filter((x) => isMigration(x) && !/(__init__\.py|\.toml|\.json|\.md|\.lock)$/.test(x))) {
    const alone = /^(migration|up|down)\.\w+$/i.test(path.posix.basename(f)); // the folder has the name, the file is always called the same
    const name = path.posix.basename(alone ? path.posix.dirname(f) : f);
    const folder = path.posix.dirname(alone ? path.posix.dirname(f) : f);
    if (!byFolder.has(folder)) byFolder.set(folder, new Set());
    byFolder.get(folder).add(name.replace(/[._-](up|down|undo)(?=\.\w+$)/i, '')); // the way there and the way back are one
  }
  const sameNumber = [];
  let total = 0;
  let last = null;
  for (const [folder, names] of byFolder) {
    const byNumber = new Map();
    total += names.size;
    for (const n of [...names].sort()) {
      const number = NUMBER.exec(n)?.[1];
      if (!number) continue;
      byNumber.set(number, [...(byNumber.get(number) || []), n]);
      if (!last || Number(number) > Number(last.number)) last = { number, name: n };
    }
    for (const [number, same] of byNumber) if (same.length > 1) sameNumber.push({ folder, number, names: same });
  }
  return { total, folders: byFolder.size, sameNumber, last: last?.name ?? null };
}

/** Migrations written once and changed later: where they had already run, nobody runs them again. */
export async function changedAfterwards(root = REPO_ROOT, days = 90) {
  const out = await gitAsync(['log', `--since=${days}.days`, '--diff-filter=M', '--name-only', '--format=', '--max-count=2000'], root).catch(() => '');
  return [...new Set(out.split('\n').map((l) => l.trim()).filter((f) => f && isMigration(f) && !/(__init__\.py|\.toml|\.json|\.md|\.lock)$/.test(f)))];
}

/** The database of the project: its schema, the order of its migrations, and whether the code still matches it. */
export class DataManager extends BaseManager {
  constructor() {
    super('Data', { icon: 'database', accent: 'sky', role: 'Schema, migrations & integrity' });
    this.schema = null;
    this.order = { total: 0, folders: 0, sameNumber: [], last: null };
    this.rewritten = [];
    this.answers.is_the_schema_aligned = () => (this.schema ? { ...this.schema, summary: this.schema.summary } : null);
    this.answers.are_the_migrations_in_order = () => {
      const m = lookAtMigrations();
      if (!m.total) return { summary: 'this project has no migrations' };
      return { ...m, summary: m.sameNumber.length ? `${m.sameNumber.length} number(s) are used twice, the first is ${m.sameNumber[0].number} in ${m.sameNumber[0].folder}` : `${m.total} migration(s), each with its own number; the last is ${m.last}` };
    };
    const look = debounced(() => this.look(), 1500);
    this.on('iteration.finished', (e) => { if (['committed', 'promoted'].includes(e?.status)) look(); });
    for (const e of ['project.source_changed', 'deploy.promoted']) this.on(e, look);
    this.every(30 * 60_000, look);
  }

  /** What takes time is read apart, and the brief is written again when it is there. */
  async look() {
    const root = REPO_ROOT;
    try {
      const [schema, rewritten] = await Promise.all([checkSchemaIntegrity({ root }), changedAfterwards(root)]);
      if (this._stopped || root !== REPO_ROOT) return;
      Object.assign(this, { schema, rewritten, order: lookAtMigrations() });
      this.analyze();
    } catch (err) { this.reportError('look at the database', err); }
  }

  start() { super.start(); this.look(); }

  analyze() {
    const m = this.order;
    const s = this.schema;
    const wrong = s?.checked ? s.drift.filter((d) => d.severity === 'error') : [];
    const stats = { migrations: m.total, sameNumber: m.sameNumber.length, rewrittenMigrations: this.rewritten.length, tablesChecked: s?.checked ? s.models : null, tablesThatDiffer: s?.checked ? wrong.length : null };
    const recommendations = [];
    let status = m.total || s?.models ? 'watching' : 'idle';
    let headline = !m.total && !s?.models ? 'This project has no schema or migrations that ISL can read.' : `${m.total} migration(s) in order${s?.checked ? `, and ${s.models} table(s) like the code says` : ''}.`;
    if (m.sameNumber.length) {
      const [first] = m.sameNumber;
      status = 'alert';
      headline = `Two migrations have the same number: ${first.names.slice(0, 2).join(', ')}.`;
      recommendations.push({ topic: `number:${first.folder}:${first.number}`, text: `Give one of the migrations with number ${first.number} in ${first.folder} the next free number, before they run in a different order in two places.`, action: open('explorer') });
    }
    if (wrong.length) {
      const [d] = wrong;
      if (status !== 'alert') headline = `The code uses columns the database does not have: ${short(wrong.map((x) => `${x.model}.${x.fields.join('/')}`).join(', '), 120)}.`;
      status = 'alert';
      recommendations.push({ topic: `drift:${d.model}`, text: `Add a migration for ${d.model}: the table ${d.table} has no ${d.fields.join(', ')}.`, action: { do: 'run_agent', agent: 'database', instruction: `The table ${d.table} of the running database has no column ${d.fields.join(', ')}, which ${d.file} declares for ${d.model}. Add the migration that is missing, and nothing else.` } });
    }
    if (this.rewritten.length) recommendations.push({ topic: `rewritten:${this.rewritten[0]}`, text: `${this.rewritten[0]} was changed after it was written${this.rewritten.length > 1 ? `, and so were ${this.rewritten.length - 1} more` : ''}. Where it had already run, the change never arrived: add a new migration instead.`, action: open('explorer') });
    this.setBrief({ status, headline, stats, recommendations, found: { sameNumber: m.sameNumber.slice(0, 20), rewritten: this.rewritten.slice(0, 20), drift: (s?.drift || []).slice(0, 20) }, summary: s && !s.checked && s.models === 0 && m.total ? `The running database was not compared: ${s.reason}.` : '' });
  }
}

import { isSealed, seal } from './platform/secretBox.js';

/**
 * HOW AN OLD DATABASE BECOMES A NEW ONE.
 *
 * A new database is created with the tables as they are today (each module writes its own). One made by an
 * earlier version is brought here by these steps, in order, once: the number of the last one done is in the
 * file itself (`PRAGMA user_version`), so everybody can tell which version wrote it.
 *
 * To change a table that already exists: change its CREATE TABLE, and add a step at the END of the list. A
 * step that shipped is never edited: some database has already done it.
 */

const columnsOf = (db, table) => new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name));

/** Add the columns a table does not have yet. A table that is not there will be created complete. */
function addColumns(db, tables) {
  for (const [table, columns] of Object.entries(tables)) {
    const have = columnsOf(db, table);
    if (!have.size) continue;
    for (const [name, type] of Object.entries(columns)) if (!have.has(name)) db.exec(`ALTER TABLE "${table}" ADD COLUMN ${name} ${type}`);
  }
}

/** What was added to the tables of a project before the steps had a number. */
const BEFORE_NUMBERS = {
  runs: { tokens_in: 'INTEGER NOT NULL DEFAULT 0', tokens_out: 'INTEGER NOT NULL DEFAULT 0', llm_calls: 'INTEGER NOT NULL DEFAULT 0' },
  proposals: { confidence: 'INTEGER' },
  iterations: {
    failure_kind: 'TEXT', failure_code: 'TEXT', failure_title: 'TEXT', failure_explanation: 'TEXT', failure_remedy: 'TEXT',
    resume_from: 'TEXT', resumable: 'INTEGER NOT NULL DEFAULT 0', pending_diff: 'TEXT', restart_of: 'INTEGER',
    restarts: 'INTEGER NOT NULL DEFAULT 0', isolation: 'TEXT', behaviour_json: 'TEXT', coverage_json: 'TEXT', mutation_json: 'TEXT',
    waves_json: 'TEXT', workbench_score: 'INTEGER', parallel_saved_ms: 'INTEGER NOT NULL DEFAULT 0', dismissed: 'INTEGER NOT NULL DEFAULT 0',
  },
  tasks: { agent: 'TEXT', wave: 'INTEGER', error: 'TEXT', area: 'TEXT' },
  review_queue: { authored_by: 'TEXT', policy_json: 'TEXT', files_json: 'TEXT', manual_release: 'TEXT', approvals_json: 'TEXT', decision_note: 'TEXT' },
  improvement_signals: { patch: 'TEXT', apply_to: "TEXT NOT NULL DEFAULT 'none'", topic: 'TEXT' },
};

/** The database of one project. */
export const PROJECT_STEPS = [
  ['the columns added before the steps had a number', (db) => addColumns(db, BEFORE_NUMBERS)],
  ['the address and the key of a webhook are kept encrypted', (db) => {
    if (!columnsOf(db, 'webhooks').size) return;
    const update = db.prepare('UPDATE webhooks SET url = ?, secret = ? WHERE id = ?');
    for (const h of db.prepare('SELECT id, url, secret FROM webhooks').all()) {
      update.run(isSealed(h.url) ? h.url : seal(h.url), h.secret && !isSealed(h.secret) ? seal(h.secret) : h.secret, h.id);
    }
  }],
  ['an item of the backlog knows who saw it, who should do it and which stage it is', (db) => addColumns(db, {
    features: { agent: 'TEXT', asked_by: 'TEXT', parent_id: 'INTEGER', stage: 'INTEGER' },
    agents: { prompt_version: 'INTEGER' },
    runs: { prompt_version: 'INTEGER' },
    tasks: { proof: 'TEXT' },
  })],
  ['a task says how many tokens it used, and an agent has a limit on them', (db) => addColumns(db, { agents: { max_tokens: 'INTEGER' }, tasks: { tokens: 'INTEGER' } })],
  ['a run keeps the rule its score was made with', (db) => addColumns(db, { iterations: { score_rule: 'TEXT' } })],
  ['a conversation with the assistant belongs to a person', (db) => {
    addColumns(db, { messages: { thread: 'INTEGER' } });
    const said = columnsOf(db, 'messages').size ? db.prepare('SELECT MIN(ts) AS first, MAX(ts) AS last FROM messages').get() : {};
    if (!said.first) return;
    db.exec('CREATE TABLE IF NOT EXISTS chat_threads (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
    const { lastInsertRowid } = db.prepare("INSERT INTO chat_threads (owner, title, created_at, updated_at) VALUES (NULL, 'Everybody', ?, ?)").run(said.first, said.last);
    db.prepare('UPDATE messages SET thread = ?').run(lastInsertRowid);
  }],
  ['a person can add an agent', (db) => addColumns(db, { agents: { custom: 'TEXT' } })],
  ['a message can go to a chat or to an email address', (db) => addColumns(db, { webhooks: { kind: "TEXT NOT NULL DEFAULT 'webhook'", name: 'TEXT', settings: 'TEXT' } })],
  ['a new instruction can be tried on half of the passes, and a person can read each report from outside first', (db) => {
    const trackers = columnsOf(db, 'trackers');
    addColumns(db, { agents: { trial: 'TEXT' }, trackers: { ask: 'INTEGER NOT NULL DEFAULT 0' } });
    if (trackers.size && !trackers.has('ask')) db.exec("UPDATE trackers SET ask = 1 WHERE kind = 'jira'");
  }],
  ['a review is given to a person, with a day to decide by, and a notice can be for one person', (db) => addColumns(db, {
    review_queue: { assigned_to: 'TEXT', assigned_by: 'TEXT', assigned_at: 'INTEGER', due_at: 'INTEGER', reminded_at: 'INTEGER', handed_json: 'TEXT' },
    notifications: { for_user: 'TEXT' },
  })],
  ['a run says whether its code is somebody else\'s', (db) => addColumns(db, { iterations: { copied_json: 'TEXT' } })],
  ['a released change can be taken back', (db) => addColumns(db, { deployment_commits: { taken_back: 'INTEGER NOT NULL DEFAULT 0' } })],
  ['the errors of production are counted, and a whole release can be taken back', (db) => addColumns(db, {
    trackers: { least: 'INTEGER', watch: 'INTEGER NOT NULL DEFAULT 1' }, deployments: { undoes: 'INTEGER' },
  })],
  ['ISL can look after the pull request by itself', (db) => addColumns(db, { trackers: { keep: "TEXT NOT NULL DEFAULT 'look'" } })],
];

/** The database shared by all the projects: people, sessions, the record. */
export const PLATFORM_STEPS = [
  ['the columns added before the steps had a number', (db) => addColumns(db, { audit: { prev_hash: 'TEXT', row_hash: 'TEXT' } })],
  ['an invitation has a code, and a person can have a second factor', (db) => addColumns(db, {
    users: { invite_hash: 'TEXT', invite_expires: 'INTEGER', totp_secret: 'TEXT', totp_since: 'INTEGER', totp_step: 'INTEGER', recovery_codes: 'TEXT' },
  })],
  ['a person has rights on ISL itself, a role has an end, and a project can be closed', (db) => addColumns(db, {
    users: { rights: 'TEXT' }, sessions: { proved_at: 'INTEGER' }, project_roles: { expires_at: 'INTEGER' }, projects: { closed: 'INTEGER NOT NULL DEFAULT 0' },
  })],
  ['the company can say who somebody is, and what a password has to be', (db) => addColumns(db, {
    users: { source: 'TEXT', external_id: 'TEXT', pass_set_at: 'INTEGER', pass_before: 'TEXT' }, sessions: { via: 'TEXT' },
  })],
  ['an account remembers whether the directory of the company suspended it', (db) => addColumns(db, { users: { suspended_by: 'TEXT' } })],
  ['a call to a model says who asked for it, and how many people it hid', (db) => addColumns(db, { model_usage: { person: 'TEXT' }, egress_ledger: { masked: 'INTEGER NOT NULL DEFAULT 0' } })],
  ['a project says whether it is a new software, and what was answered when it was added', (db) => addColumns(db, { projects: { kind: 'TEXT', brief: 'TEXT' } })],
];

export const versionOf = (db) => db.prepare('PRAGMA user_version').get().user_version;

/**
 * Do the steps a database has not done yet. Call it before the tables are created: an index on a new column
 * needs the column first.
 *
 * Each step is done whole or not at all. A database written by a later version is refused: this one would not
 * know what it holds, and would write over it.
 * @returns {number} how many steps were done
 */
export function migrate(db, steps, name = 'This database') {
  let done = 0;
  for (;;) {
    const at = versionOf(db);
    if (at > steps.length) {
      throw new Error(`${name} was written by a newer version of ISL (its schema is ${at}, this version knows up to ${steps.length}). Update ISL, or go back to a backup made with this version.`);
    }
    if (at === steps.length) return done;
    db.exec('PRAGMA secure_delete = ON'); // what a step replaces is really gone from the file
    db.exec('BEGIN IMMEDIATE');
    try {
      // Somebody else may have done it while this waited for its turn.
      if (versionOf(db) === at) {
        steps[at][1](db);
        db.exec(`PRAGMA user_version = ${at + 1}`);
        done++;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`${name} could not be brought to version ${at + 1} (${steps[at][0]}): ${err.message}`, { cause: err });
    }
  }
}

import zlib from 'node:zlib';
import { db, registerSchema } from '../db.js';
import { log } from '../logger.js';

/**
 * The whole conversation of an agent: what it was told, what it asked the tools, what they answered, what it decided.
 *
 * When a run goes wrong this is the only thing that says why. It is written one step at a time, together with the
 * drafts the agent had at that point, so a run that is cut short can also be taken up from its last complete step.
 * It stays in the database of the project, like the code it speaks of. Writing it never stops a run.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS conversations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id       INTEGER,            -- the pass of a single agent
    iteration_id INTEGER,            -- or the run of the loop, and which of its tasks
    task_id      INTEGER,
    job_id       INTEGER,            -- the queue job that can take it up again
    agent_id     TEXT NOT NULL,
    model        TEXT,
    base_commit  TEXT,
    title        TEXT,
    status       TEXT NOT NULL DEFAULT 'running', -- running | done | error | cancelled | left
    state        BLOB,               -- the drafts and counters after the last complete step
    started_at   INTEGER NOT NULL,
    finished_at  INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_conv_run ON conversations(run_id);
  CREATE INDEX IF NOT EXISTS idx_conv_iter ON conversations(iteration_id);
  CREATE TABLE IF NOT EXISTS conversation_messages (
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    seq   INTEGER NOT NULL,
    step  INTEGER NOT NULL,
    role  TEXT NOT NULL,             -- system | user | assistant | tool
    tool  TEXT,
    body  BLOB NOT NULL,             -- JSON, compressed
    at    INTEGER NOT NULL,
    PRIMARY KEY (conversation_id, seq)
  );`);
});

const KEEP = 150; // conversations; about a third of a megabyte each before compression
const lg = log.for('transcript');
const pack = (v) => zlib.deflateRawSync(Buffer.from(JSON.stringify(v)));
const unpack = (b) => JSON.parse(zlib.inflateRawSync(Buffer.from(b)).toString());
const quietly = (what, fn, otherwise = null) => { try { return fn(); } catch (err) { lg.debug(`${what}: ${err.message}`); return otherwise; } };

function write(id, step, messages) {
  const from = db.prepare('SELECT COALESCE(MAX(seq), 0) n FROM conversation_messages WHERE conversation_id = ?').get(id).n;
  const put = db.prepare('INSERT INTO conversation_messages (conversation_id, seq, step, role, tool, body, at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  messages.forEach(({ role, tool = null, images, ...body }, i) /* a picture weighs more than all the rest */ => put.run(id, from + i + 1, step, role, tool, pack(body), Date.now()));
}

function together(fn) {
  db.exec('SAVEPOINT transcript');
  try { fn(); db.exec('RELEASE transcript'); } catch (err) { db.exec('ROLLBACK TO transcript; RELEASE transcript'); throw err; }
}

const REC = { runId: 'run_id', iterationId: 'iteration_id', taskId: 'task_id', jobId: 'job_id', agentId: 'agent_id', model: 'model', base: 'base_commit', title: 'title' };

/** One conversation being written. Every method is safe to call when it could not be opened. */
class Transcript {
  constructor(id) { this.id = id; }

  /** Everything said in one step, and what the agent had in hand at the end of it: both, or neither. */
  step(n, messages, state = undefined) {
    if (!this.id || !messages.length) return;
    quietly('step not written', () => together(() => {
      write(this.id, n, messages);
      if (state !== undefined) db.prepare('UPDATE conversations SET state = ? WHERE id = ?').run(pack(state), this.id);
    }));
  }

  close(status = 'done') {
    if (!this.id) return;
    // An interrupted one keeps what it had in hand: it is what lets it go on.
    quietly('not closed', () => db.prepare(`UPDATE conversations SET status = ?, finished_at = ?${status === 'error' ? '' : ', state = NULL'} WHERE id = ?`).run(status, Date.now(), this.id));
  }
}

export function openTranscript(about, opening) {
  const id = quietly('not opened', () => {
    let made;
    together(() => {
      const keys = Object.keys(REC);
      made = Number(db.prepare(`INSERT INTO conversations (${keys.map((k) => REC[k]).join(', ')}, started_at) VALUES (${keys.map(() => '?').join(', ')}, ?)`)
        .run(...keys.map((k) => about[k] ?? null), Date.now()).lastInsertRowid);
      write(made, 0, opening);
      const old = db.prepare("SELECT id FROM conversations WHERE status <> 'running' ORDER BY id DESC LIMIT -1 OFFSET ?").all(KEEP);
      for (const o of old) {
        db.prepare('DELETE FROM conversation_messages WHERE conversation_id = ?').run(o.id);
        db.prepare('DELETE FROM conversations WHERE id = ?').run(o.id);
      }
    });
    return made;
  });
  return new Transcript(id);
}

/** What a process that died was writing. It is not being written any more, and can still be taken up again. */
export const reapConversations = () => quietly('not reaped', () => db.prepare("UPDATE conversations SET status = 'error', finished_at = ? WHERE status = 'running'").run(Date.now()).changes, 0);

const messagesOf = (id) => db.prepare('SELECT * FROM conversation_messages WHERE conversation_id = ? ORDER BY seq').all(id)
  .map((r) => ({ seq: r.seq, step: r.step, role: r.role, tool: r.tool, at: r.at, ...unpack(r.body) }));

/**
 * The conversation a queue job had begun and not finished, when it can still go on: from the same commit, because the
 * drafts were made on that code.
 * @returns {{runId, transcript, messages, state, steps}|null}
 */
export function unfinished(jobId, base) {
  if (jobId == null) return null;
  return quietly('nothing to take up again', () => {
    const c = db.prepare("SELECT * FROM conversations WHERE job_id = ? AND run_id IS NOT NULL AND status IN ('running', 'error') ORDER BY id DESC LIMIT 1").get(jobId);
    if (!c) return null;
    const messages = messagesOf(c.id).filter((m) => m.step > 0);
    if (!messages.length || !c.state || c.base_commit !== base) {
      db.prepare("UPDATE conversations SET status = 'left', state = NULL, finished_at = COALESCE(finished_at, ?) WHERE id = ?").run(Date.now(), c.id);
      return null;
    }
    db.prepare("UPDATE conversations SET status = 'running', finished_at = NULL WHERE id = ?").run(c.id);
    return { runId: c.run_id, model: c.model, transcript: new Transcript(c.id), messages, state: unpack(c.state), steps: messages.at(-1).step };
  });
}

const summary = (c) => ({
  id: c.id, runId: c.run_id, iterationId: c.iteration_id, taskId: c.task_id, agentId: c.agent_id, model: c.model, title: c.title, status: c.status,
  startedAt: c.started_at, finishedAt: c.finished_at, messages: c.n ?? undefined,
});

/** The conversations of one pass, or of one run of the loop. */
export function listConversations({ runId = null, iterationId = null }) {
  const [col, id] = runId != null ? ['run_id', runId] : ['iteration_id', iterationId];
  return db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM conversation_messages m WHERE m.conversation_id = c.id) n FROM conversations c WHERE ${col} = ? ORDER BY id`).all(id).map(summary);
}

export function readConversation(id) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  return c ? { ...summary(c), messages: messagesOf(id) } : null;
}

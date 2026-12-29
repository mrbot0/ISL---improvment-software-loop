import crypto from 'node:crypto';
import { connect, readAddress } from './postgres.js';

/**
 * WHAT IS KEPT IN POSTGRESQL: whose turn it is, which machines there are, and the last copy of the data.
 *
 * Every time is the time of PostgreSQL, so the clocks of the machines do not have to agree. A copy goes in only from the
 * machine whose turn it is, asked in the same question: one that was cut off and does not know it yet writes nothing.
 */
/** Whoever has the turn writes how long it lasts and stops in time by the same number, so it can be another one on each machine. */
export const TURN_S = Math.min(600, Math.max(9, Number(process.env.ISL_TURN_S) || 45));

const SET_UP = [
  `CREATE TABLE IF NOT EXISTS isl_turn (
     one boolean PRIMARY KEY DEFAULT true CHECK (one), isl text NOT NULL, epoch bigint NOT NULL DEFAULT 0,
     machine text, name text, since timestamptz, until timestamptz, not_machine text, not_until timestamptz, off_at timestamptz)`,
  `CREATE TABLE IF NOT EXISTS isl_machines (
     id text PRIMARY KEY, name text NOT NULL, version text NOT NULL, came timestamptz NOT NULL DEFAULT now(), seen timestamptz NOT NULL DEFAULT now(),
     has bigint, trouble text)`,
  'CREATE TABLE IF NOT EXISTS isl_copy (version bigint PRIMARY KEY, epoch bigint NOT NULL, at timestamptz NOT NULL DEFAULT now(), body bytea NOT NULL)',
  'CREATE TABLE IF NOT EXISTS isl_pieces (name bytea PRIMARY KEY, body bytea NOT NULL, at timestamptz NOT NULL DEFAULT now())',
];
const MINE = 'machine = $1 AND epoch = $2::text::bigint AND until > now()';
const ago = (column) => `(extract(epoch FROM now() - ${column}) * 1000)::float8`;

export async function openStore(address, options) {
  const line = await connect(readAddress(address), options);
  const { ask } = line;
  return {
    get closed() { return line.closed; },
    close: line.close,

    async setUp() {
      // Two machines that start together: one makes the tables while the other waits. The number is only a name for this wait.
      await ask('SELECT pg_advisory_lock(7878001)::text AS x');
      try {
        for (const sql of SET_UP) await ask(sql);
        await ask('INSERT INTO isl_turn (isl) VALUES ($1) ON CONFLICT DO NOTHING', [crypto.randomUUID()]);
      } finally { await ask('SELECT pg_advisory_unlock(7878001)::text AS x'); }
    },

    /** This machine is here, and what there is to know before deciding anything. */
    async look({ id, name, version, has = null, trouble = null }) {
      await ask(`INSERT INTO isl_machines (id, name, version, has, trouble) VALUES ($1, $2, $3, $4::text::bigint, $5)
        ON CONFLICT (id) DO UPDATE SET seen = now(), has = excluded.has, trouble = excluded.trouble`, [id, name, version, has, trouble]);
      await ask("DELETE FROM isl_machines WHERE seen < now() - interval '1 day'");
      const [turn] = await ask(`SELECT isl, epoch, machine, name, until > now() AS taken, ${ago('since')} AS "sinceMs",
          coalesce(not_machine = $1 AND not_until > now(), false) AS "notMe",
          coalesce(off_at > (SELECT came FROM isl_machines WHERE id = $1), false) AS off
        FROM isl_turn`, [id]);
      const [copy] = await ask(`SELECT version, epoch, ${ago('at')} AS "agoMs" FROM isl_copy ORDER BY version DESC LIMIT 1`);
      const machines = await ask(`SELECT id, name, version, has, trouble, ${ago('seen')} AS "seenMs", ${ago('came')} AS "cameMs" FROM isl_machines WHERE seen > now() - interval '1 hour' ORDER BY came, id`);
      return { turn: { ...turn, taken: !!turn.taken }, copy: copy ?? null, machines };
    },
    forget: (id) => ask('DELETE FROM isl_machines WHERE id = $1', [id]),

    /* -------------------------------- the turn ------------------------------- */

    /** @returns {Promise<number | null>} the number of this turn, or null when somebody else was first */
    async take({ id, name }) {
      const [got] = await ask(`UPDATE isl_turn SET machine = $1, name = $2, epoch = epoch + 1, since = now(), until = now() + $3::int4 * interval '1 second',
          not_machine = NULL, not_until = NULL, off_at = NULL
        WHERE (until IS NULL OR until <= now()) AND NOT coalesce(not_machine = $1 AND not_until > now(), false)
          AND NOT coalesce(off_at > (SELECT came FROM isl_machines WHERE id = $1), false)
        RETURNING epoch`, [id, name, TURN_S]);
      return got?.epoch ?? null;
    },
    /** @returns {Promise<boolean>} whether it is still the turn of this machine */
    keep: async ({ id, epoch }) => (await ask(`UPDATE isl_turn SET until = now() + $3::int4 * interval '1 second' WHERE ${MINE} RETURNING epoch`, [id, epoch, TURN_S], Math.min(5, TURN_S / 4) * 1000)).length > 0,
    /** `rest`: for how many seconds this machine does not want it back. `off`: a person turned ISL off, on every machine. */
    leave: ({ id, epoch, rest = 0, off = false }) => ask(`UPDATE isl_turn SET until = now(), not_machine = $1, not_until = now() + $3::int4 * interval '1 second',
        off_at = CASE WHEN $4::text = 'yes' THEN now() END WHERE machine = $1 AND epoch = $2::text::bigint`, [id, epoch, rest, off ? 'yes' : 'no']),

    /* -------------------------------- the copy ------------------------------- */

    lastCopy: async () => (await ask('SELECT version, epoch, body FROM isl_copy ORDER BY version DESC LIMIT 1'))[0] ?? null,
    /** The one before stays too: a machine may be in the middle of bringing it over. */
    async writeCopy({ id, epoch, version, body }) {
      const done = await ask(`WITH mine AS (SELECT 1 FROM isl_turn WHERE ${MINE} FOR UPDATE)
        INSERT INTO isl_copy (version, epoch, body) SELECT $3::text::bigint, $2::text::bigint, $4 FROM mine RETURNING version`, [id, epoch, version, body]);
      if (!done.length) return false;
      await ask('DELETE FROM isl_copy WHERE version < $1::text::bigint', [version - 1]);
      return true;
    },
    /** Those that are there, among these. */
    async have(names) {
      const there = new Set();
      for (let i = 0; i < names.length; i += 5000) for (const r of await ask('SELECT name FROM isl_pieces WHERE name = ANY($1::text::bytea[])', [arrayOf(names.slice(i, i + 5000))])) there.add(r.name.toString('hex'));
      return there;
    },
    async put(pieces) {
      if (!pieces.length) return;
      await ask(`INSERT INTO isl_pieces (name, body) VALUES ${pieces.map((_, i) => `($${2 * i + 1}, $${2 * i + 2})`).join(', ')} ON CONFLICT DO NOTHING`, pieces.flatMap((p) => [p.name, p.body]), 120_000);
    },
    get: (names) => ask('SELECT name, body FROM isl_pieces WHERE name = ANY($1::text::bytea[])', [arrayOf(names)], 120_000),
    /** Pieces no copy speaks of any more. Not the new ones: they may belong to a copy that is being written. */
    async sweep({ id, epoch, wanted }) {
      const old = await ask("SELECT name FROM isl_pieces WHERE at < now() - interval '10 minutes'");
      const gone = old.map((r) => r.name).filter((n) => !wanted.has(n.toString('hex')));
      for (let i = 0; i < gone.length; i += 1000) await ask(`DELETE FROM isl_pieces WHERE name = ANY($3::text::bytea[]) AND EXISTS (SELECT 1 FROM isl_turn WHERE ${MINE})`, [id, epoch, arrayOf(gone.slice(i, i + 1000))]);
      return gone.length;
    },
  };
}
const arrayOf = (names) => `{${names.map((n) => `"\\\\x${n.toString('hex')}"`).join(',')}}`;

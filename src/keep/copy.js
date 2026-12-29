import fs from 'node:fs';
import path from 'node:path';
import sqlite from 'node:sqlite';
import { isClosedFile, openDatabase } from '../sqlite.js';
import { NAME, PIECE, piecesOf } from './blocks.js';

/**
 * THE COPY OF THE DATA FOLDER: taken while ISL is working, and put in the folder of another machine.
 *
 * Everything ISL remembers goes in it, the backups too. Left out: what can be made again, what a program was writing, and
 * the file with the key, because the copy is closed with a key and what opens it does not travel with it.
 */
const LEFT_OUT = [/^(?:coverage|changed-coverage|aside|\.keep)(?:\/|$)/, /^secret\.key$/, /^keep\.json(?:\.part)?$/, /\.(?:log|part|taken|restoring|old|wipe)(?:\/|$)/, /-(?:wal|shm|journal)$/];
/** One that programs are writing in, and has to be asked for a copy of itself. Those in the backups are files like others. */
const isLive = (name) => name.endsWith('.db') && !/^(?:backups|archive)\//.test(name);
/** Copying a database while it is written came with Node 22.16: asked for here, so that an older one gives a reason and not an error of syntax. */
export const canCopy = typeof sqlite.backup === 'function';
const TOGETHER = 24; // pieces for each question: a megabyte and a half at most
const MOST_LIST = 256 * 1024 * 1024;

function namesIn(dir, at = '') {
  return fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => {
    const name = at ? `${at}/${e.name}` : e.name;
    if (LEFT_OUT.some((re) => re.test(name))) return [];
    return e.isDirectory() ? namesIn(dir, name) : e.isFile() ? [name] : []; // never a link: it can lead out of the folder
  });
}
/** The list comes from a file that was closed with the key, and a path in it still may not lead out of the folder. */
function placeIn(dir, name) {
  const to = path.resolve(dir, name);
  if (!to.startsWith(path.resolve(dir) + path.sep) || LEFT_OUT.some((re) => re.test(name))) throw new Error(`the copy speaks of a file that is not one of ISL: ${name}`);
  return to;
}
const listOf = (box, file) => { const names = []; let size = 0; for (const p of piecesOf(file)) { names.push(box.nameOf(p)); size += p.length; } return { names, size }; };
const what = (isl, version, epoch) => `copy ${isl} ${version} ${epoch}`;

/** @returns {{at: number, key: string, folder: string, schema: object, files: Array<{name: string, size: number, names: Buffer[]}>} | null} null: this key does not open it */
export function readCopy({ version, epoch, body }, { box, isl }) {
  const text = box.open(body, what(isl, version, epoch), MOST_LIST);
  if (!text) return null;
  const { files, ...rest } = JSON.parse(text);
  return { ...rest, version, epoch, files: files.map((f) => { const all = Buffer.from(f.names, 'base64'); return { name: f.name, size: f.size, names: Array.from({ length: all.length / NAME }, (_, i) => all.subarray(i * NAME, (i + 1) * NAME)) }; }) };
}

/* ------------------------------------ taking it ------------------------------------ */

const WAL_HEAD = 32;
const headOf = (file) => { const fd = fs.openSync(file, 'r'); try { const head = Buffer.alloc(WAL_HEAD); return fs.readSync(fd, head, 0, WAL_HEAD, 0) === WAL_HEAD ? head : null; } finally { fs.closeSync(fd); } };
/**
 * An encrypted database, as it is on the disk: SQLite would write its copy with other bytes every time, and all of it would
 * travel again. While somebody is reading, SQLite does not write in the file what that reader still has to find in the
 * journal, and does not begin the journal again if he needs it: the file and then the journal, taken while this connection
 * reads, are one moment of the database. When the journal began again meanwhile, nobody needed it: the file is all there is.
 */
async function copyClosed({ at, fd }, from, to) {
  const wal = `${from}-wal`;
  at.exec('BEGIN');
  try {
    at.prepare('SELECT COUNT(*) AS n FROM sqlite_master').get(); // from here on it is reading
    const head = fs.existsSync(wal) ? headOf(wal) : null;
    const out = fs.openSync(to, 'w', 0o600);
    try {
      const part = Buffer.alloc(1 << 20);
      for (let place = 0, n; (n = fs.readSync(fd, part, 0, part.length, place)) > 0; place += n) { fs.writeSync(out, part, 0, n, place); await new Promise((r) => { setImmediate(r); }); }
    } finally { fs.closeSync(out); }
    if (head) {
      fs.copyFileSync(wal, `${to}-wal`);
      if (!headOf(wal)?.equals(head)) fs.rmSync(`${to}-wal`);
    }
  } finally { at.exec('COMMIT'); }
  const db = openDatabase(to, { closed: true });
  try { db.exec('PRAGMA journal_mode = DELETE'); } finally { db.close(); } // what was in the journal goes in the file
}

/**
 * @param {object} o
 * @param {string} o.dir  the data folder
 * @param {ReturnType<typeof import('./blocks.js').boxFor>} o.box
 * @param {string} o.isl  which ISL this is: a copy of one does not open as a copy of another
 * @param {string} o.folder  which folder it is taken from: the one that wrote a copy is never behind it
 * @param {string|null} [o.databases]  which key the databases are encrypted with, if they are: never the key
 */
export function copier({ dir, box, isl, schema, folder, databases = null }) {
  const work = path.join(dir, '.keep');
  const open = new Map(); // the databases, each with a connection that only reads and says when somebody else wrote
  const known = new Map(); // name → { stamp, size, names, notBefore }
  let there = null; // the pieces PostgreSQL has: only this machine writes them, so it is asked once
  let last = null;

  const db = (name) => {
    if (!open.has(name)) {
      // The file is opened before the database and closed after it: closing it earlier would take away the locks of SQLite.
      const fd = fs.openSync(path.join(dir, name), 'r');
      try { const closed = !!isClosedFile(fd); open.set(name, { fd, closed, at: openDatabase(path.join(dir, name), { readOnly: true, closed }) }); } catch (err) { fs.closeSync(fd); throw err; }
    }
    return open.get(name);
  };
  const shut = (name) => { const { at, fd } = open.get(name); open.delete(name); try { at.close(); } finally { fs.closeSync(fd); } };
  const stampOf = (name) => {
    if (isLive(name)) return db(name).at.prepare('PRAGMA data_version').get().data_version;
    const { mtimeMs, size } = fs.statSync(path.join(dir, name));
    return `${mtimeMs} ${size}`;
  };

  async function send(file, store) {
    const names = []; let size = 0; let waiting = [];
    const go = async () => { const now = waiting; waiting = []; await store.put(now); for (const p of now) there.add(p.name.toString('hex')); };
    for (const piece of piecesOf(file)) {
      const name = box.nameOf(piece); const hex = name.toString('hex');
      names.push(name); size += piece.length;
      if (!there.has(hex) && !waiting.some((p) => p.hex === hex)) waiting.push({ name, hex, body: box.close(piece, hex) });
      if (waiting.length >= TOGETHER) await go();
      else if (names.length % 256 === 0) await new Promise((r) => { setImmediate(r); }); // whoever keeps the turn has to be heard
    }
    await go();
    return { names, size };
  }

  return {
    /**
     * What changed since the last time goes there. Nothing is written when nothing did.
     * @returns {Promise<{version: number, bytes: number, late: number} | null>} null: it is not the turn of this machine any more
     */
    async take(store, { id, epoch, version, everything = false }) {
      const started = Date.now();
      fs.mkdirSync(work, { recursive: true, mode: 0o700 });
      const list = namesIn(dir).sort();
      let changed = !last || last.length !== list.length || last.some((n, i) => n !== list[i]);
      const next = new Map();
      let late = 0;
      for (const [i, name] of list.entries()) {
        const before = known.get(name);
        let stamp;
        try { stamp = stampOf(name); } catch (err) { if (err.code === 'ENOENT') continue; throw err; } // it went away meanwhile
        if (before?.stamp === stamp) { next.set(name, before); continue; }
        // A big database that is written all the time: copying it takes a tenth of the time at most.
        if (before && !everything && Date.now() < before.notBefore) { next.set(name, before); late++; continue; }
        const from = Date.now();
        let file = path.join(dir, name);
        if (isLive(name)) { file = path.join(work, `${i}.db`); if (db(name).closed) await copyClosed(db(name), path.join(dir, name), file); else await sqlite.backup(db(name).at, file, { rate: 1 << 30 }); }
        if (!there) there = await store.have(listOf(box, file).names);
        let got;
        try { got = await send(file, store); } catch (err) { if (err.code === 'ENOENT') continue; throw err; }
        if (isLive(name)) for (const x of ['', '-wal', '-shm', '-journal']) fs.rmSync(file + x, { force: true });
        next.set(name, { stamp, ...got, notBefore: Date.now() + 10 * (Date.now() - from) });
        changed = true;
      }
      for (const name of [...open.keys()]) if (!next.has(name)) shut(name);
      if (!changed) return { version, bytes: 0, late };
      const files = [...next].map(([name, f]) => ({ name, size: f.size, names: Buffer.concat(f.names).toString('base64') }));
      const body = box.close(Buffer.from(JSON.stringify({ at: started, key: box.id, folder, schema, databases, files })), what(isl, version + 1, epoch));
      if (!await store.writeCopy({ id, epoch, version: version + 1, body })) return null;
      known.clear(); for (const [n, f] of next) known.set(n, f);
      last = [...next.keys()];
      return { version: version + 1, bytes: files.reduce((n, f) => n + f.size, 0), late };
    },
    /** The pieces the last copy speaks of. What is not among them can go away. */
    async sweep(store, me) {
      const wanted = new Set([...known.values()].flatMap((f) => f.names.map((n) => n.toString('hex'))));
      const gone = await store.sweep({ ...me, wanted });
      if (gone) there = null;
      return gone;
    },
    /** ISL is stopping, or has to replace the databases. What another connection counts afterwards says nothing about before. */
    close() {
      for (const name of [...open.keys()]) try { shut(name); } catch { /* it was closed */ }
      for (const [name, f] of known) if (isLive(name)) known.set(name, { ...f, stamp: null });
    },
  };
}

/* ------------------------------------ bringing it here ------------------------------------ */

/**
 * The folder becomes what the copy says. Nobody has the databases open: ISL is not running here. Only the pieces that are
 * different are written, in their place, so a machine that waits keeps up with little work.
 * @param {Map<string, {size: number, names: Buffer[]}>} here  what is in the folder, remembered between one time and the next
 */
export async function bring(copy, { dir, box, store, here }) {
  const wanted = new Set(copy.files.map((f) => f.name));
  for (const name of namesIn(dir)) if (!wanted.has(name)) { fs.rmSync(path.join(dir, name), { force: true }); here.delete(name); }
  let written = 0;
  for (const f of copy.files) {
    const to = placeIn(dir, f.name);
    if (!here.has(f.name)) here.set(f.name, fs.existsSync(to) ? listOf(box, to) : { size: -1, names: [] });
    const old = here.get(f.name);
    const missing = f.names.flatMap((n, i) => (old.names[i]?.equals(n) ? [] : [i]));
    if (!missing.length && old.size === f.size) continue;
    here.delete(f.name); // until it is whole
    fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
    for (const x of ['-wal', '-shm', '-journal']) if (f.name.endsWith('.db')) fs.rmSync(to + x, { force: true }); // of another database: it would be added to this one
    const fd = fs.openSync(to, fs.existsSync(to) ? 'r+' : 'w+', 0o600);
    try {
      for (let i = 0; i < missing.length; i += TOGETHER) {
        const some = missing.slice(i, i + TOGETHER);
        const got = new Map((await store.get(some.map((n) => f.names[n]))).map((p) => [p.name.toString('hex'), p.body]));
        for (const n of some) {
          const hex = f.names[n].toString('hex');
          const piece = got.has(hex) && box.open(got.get(hex), hex);
          if (!piece || !box.nameOf(piece).equals(f.names[n])) throw Object.assign(new Error(got.has(hex) ? `a piece of ${f.name} is not what ISL wrote` : `a piece of ${f.name} is not there any more`), { later: !got.has(hex) });
          fs.writeSync(fd, piece, 0, piece.length, n * PIECE);
          written++;
        }
      }
      fs.ftruncateSync(fd, f.size);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    here.set(f.name, { size: f.size, names: f.names });
  }
  return written;
}

/** What was in the folder and never reached the copy is kept to one side, whoever wants to look at it. The last three times. */
export function putAside(dir, now = Date.now()) {
  const home = path.join(dir, 'aside');
  const to = path.join(home, new Date(now).toISOString().slice(0, 19).replaceAll(':', '-'));
  for (const name of namesIn(dir).filter((n) => !n.startsWith('backups/'))) {
    fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true, mode: 0o700 });
    for (const x of ['', '-wal', '-shm']) if (fs.existsSync(path.join(dir, name + x))) fs.renameSync(path.join(dir, name + x), path.join(to, name + x));
  }
  for (const old of fs.readdirSync(home).sort().slice(0, -3)) fs.rmSync(path.join(home, old), { recursive: true, force: true });
  return to;
}

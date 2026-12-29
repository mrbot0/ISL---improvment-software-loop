import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { canClose, databaseKey, databaseKeyBefore, markOf } from '../closedDatabase.js';
import { AGENTS_ROOT, DATA_DIR, PLATFORM_DB_PATH, server as serverCfg } from '../config.js';
import { SHUTDOWN_EXIT_CODE } from '../core/shutdownCode.js';
import { PLATFORM_STEPS, PROJECT_STEPS } from '../migrations.js';
import { boxFor } from './blocks.js';
import { bring, canCopy, copier, putAside, readCopy } from './copy.js';
import { REASONS, whichData } from './decide.js';
import { TURN_S, openStore } from './store.js';
import { waitingServer } from './waiting.js';

/**
 * SEVERAL MACHINES, ONE ISL.
 *
 * Started instead of the server when ISL_POSTGRES is written. One machine at a time is at work: it has the turn, that it
 * renews every few seconds, and what changes in its data goes to PostgreSQL. The others keep a copy of the data in their
 * own folder and wait. When the one at work leaves, or is not heard of any more, another takes the turn and starts ISL.
 *
 * The whole of it rests on one rule: a machine that cannot renew the turn stops ISL BEFORE the turn ends. Two of them at
 * work would each decide, release and write to people on its own.
 */
const TURN_MS = TURN_S * 1000;
const RENEW_MS = TURN_MS / 9; // five seconds
/** After so long without an answer ISL is asked to stop, and later it is stopped: twenty seconds, and thirty. */
const ASK_TO_LEAVE_MS = (TURN_MS * 4) / 9;
const STOP_MS = (TURN_MS * 6) / 9;
const LOOK_MS = Math.max(500, Number(process.env.ISL_KEEP_LOOK_MS) || 3000);
const COPY_MS = Math.max(1, Number(process.env.ISL_COPY_EVERY) || 5) * 1000;
const SWEEP_MS = 10 * 60_000;
const SERVER = process.env.ISL_SERVER_ENTRY || path.join(AGENTS_ROOT, 'src/server.js');
const NOTE = path.join(DATA_DIR, 'keep.json');

const say = (text) => console.log(`[machine ${new Date().toISOString()}] ${text}`);
const schema = { platform: PLATFORM_STEPS.length, project: PROJECT_STEPS.length };
const me = { id: crypto.randomUUID(), name: (process.env.ISL_MACHINE || os.hostname()).trim().slice(0, 80), version: JSON.parse(fs.readFileSync(path.join(AGENTS_ROOT, 'package.json'), 'utf8')).version };

function readNote() { try { return JSON.parse(fs.readFileSync(NOTE, 'utf8')); } catch (err) { if (err.code === 'ENOENT') return null; throw new Error(`${NOTE} cannot be read: ${err.message}`); } }
let note = null;
function write(patch) {
  note = { folder: crypto.randomUUID(), version: 0, wrote: false, open: false, ...note, ...patch };
  fs.writeFileSync(`${NOTE}.part`, JSON.stringify(note), { mode: 0o600, flush: true });
  fs.renameSync(`${NOTE}.part`, NOTE);
}

/* ------------------------------------ PostgreSQL ------------------------------------ */

/** A connection that is opened again when it was lost. Two of them: a big copy must not hold up the turn. */
function line() {
  let at = null; // the connection, or the promise of one: who comes meanwhile waits for the same
  const drop = (one) => { if (at === one) at = null; one.then((s) => s.close(), () => { /* it was never opened */ }); };
  return {
    async use(work) {
      for (;;) {
        const one = at ??= openStore(process.env.ISL_POSTGRES);
        try {
          const store = await one;
          if (!store.closed) return await work(store);
          drop(one); // it fell while nobody was asking anything
        } catch (err) { if (err.later) drop(one); throw err; }
      }
    },
    close() { if (at) drop(at); },
  };
}
const forTurn = line();
const forData = line();

/* ------------------------------------ waiting ------------------------------------ */

let why = 'ISL is getting ready on this machine.';
let leaving = false; // this program was asked to stop
const here = new Map();
const boxes = { now: null, before: null };

/** The last copy, opened: null when there is none, false when no key opens it. */
async function lastCopy(store, isl) {
  const row = await store.lastCopy();
  if (!row) return null;
  const mine = readCopy(row, { box: boxes.now, isl });
  if (mine) return { ...mine, box: boxes.now };
  // Once a copy closed with the key of now was seen here, one closed with that of before is not believed.
  const old = boxes.before && note?.key !== boxes.now.id && readCopy(row, { box: boxes.before, isl });
  return old ? { ...old, box: boxes.before } : false;
}
const choose = (isl, copy) => whichData({ isl, copy, note, schema, keys: [databaseKey(), databaseKeyBefore()].filter(Boolean).map(markOf), hasData: fs.existsSync(PLATFORM_DB_PATH), from: (process.env.ISL_COPY_FROM || '').trim() });

async function makeLike(copy, store, isl) {
  if ((note.open || note.isl !== isl) && fs.existsSync(PLATFORM_DB_PATH)) {
    // ISL stopped here without warning and somebody else went on, or somebody chose the data of PostgreSQL: what is here is nowhere else.
    say(`the data that were only on this machine are in ${putAside(DATA_DIR)}`);
    here.clear();
  }
  const written = await bring(copy, { dir: DATA_DIR, box: copy.box, store, here });
  write({ isl, version: copy.version, wrote: false, open: false, key: copy.box.id });
  return written;
}

const now = () => ({ steady: performance.now(), wall: Date.now() });

/** @returns {Promise<{epoch: number, isl: string, version: number, from: string | null, taken: object} | {off: true} | null>} when it is the turn of this machine */
async function waitForTurn() {
  const door = waitingServer({ port: serverCfg.port, host: serverCfg.host, why: () => why });
  let ready = false; let trouble = null; let said = '';
  const tell = (text) => { why = text; if (text !== said) say(said = text); };
  try {
    for (;; await pause(LOOK_MS)) {
      if (leaving) return null;
      try {
        const got = await forData.use(async (store) => {
          if (!ready) { await store.setUp(); ready = true; }
          const { turn, copy: last } = await store.look({ ...me, has: note?.version ?? null, trouble });
          if (turn.off) return { off: true };
          const copy = last ? await lastCopy(store, turn.isl) : null;
          const { use, no } = choose(turn.isl, copy);
          if (no) { trouble = REASONS[no]; tell(trouble); return null; }
          trouble = null;
          if (use === 'copy' && (note?.version !== copy.version || note.open || note.isl !== turn.isl)) await makeLike(copy, store, turn.isl);
          if (turn.taken || turn.notMe) { tell('ISL is at work on another machine. This one has a copy of the data and takes its place if it stops.'); return null; }
          const taken = now();
          const epoch = await store.take(me);
          if (!epoch) return null;
          let end;
          try {
            end = await lastCopy(store, turn.isl); // the one before may have written its last copy between looking and taking
            const which = choose(turn.isl, end);
            if (which.no) throw new Error(REASONS[which.no]);
            if (which.use === 'copy' && note.version !== end.version) await makeLike(end, store, turn.isl);
          } catch (err) { await store.leave({ ...me, epoch }).catch(() => { /* the turn ends by itself */ }); throw err; }
          return { taken, epoch, isl: turn.isl, version: Math.max(end?.version ?? 0, note?.version ?? 0), from: turn.machine && turn.machine !== me.id ? turn.name : null };
        });
        if (got) return got;
      } catch (err) {
        if (!err.later) say(err.stack ?? err.message);
        tell(err.later ? `${err.message}. ISL asks again.` : err.message);
        forData.close();
      }
    }
  } finally { await door.close(); }
}

/* ------------------------------------ at work ------------------------------------ */

/** @returns {Promise<'handed over' | 'off' | 'left' | 'lost' | 'broken'>} */
async function work({ epoch, isl, version, from, taken }) {
  const mine = { id: me.id, epoch };
  const copy = copier({ dir: DATA_DIR, box: boxes.now, isl, schema, folder: note.folder, databases: markOf(databaseKey()) });
  let good = taken; // when the turn was certainly ours
  let ends = null; let endsAt = 0; // why ISL has to stop, and since when
  let child = null; let up = false;
  let copied = { at: Date.now(), version, error: null, late: 0 };
  write({ isl, version, wrote: true, open: true, key: boxes.now.id });
  say(`it is the turn of this machine${from ? `, after ${from}` : ''}`);

  const kill = () => { if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); };
  const ask = () => { if (child?.connected) child.send({ leave: true }, () => { /* it is leaving already */ }); else child?.kill(); };
  const stop = (reason, { now = false } = {}) => {
    if (!ends) { ends = reason; endsAt = Date.now(); say({ lost: 'the turn is of another machine: ISL stops here', silent: 'PostgreSQL has not answered for too long: ISL stops here before another machine starts', 'handed over': 'ISL goes to another machine' }[reason] ?? 'ISL is stopping'); }
    if (now) kill(); else ask();
  };
  /** How long since the turn was certainly of this machine. By the clock too: a computer that slept did not count the time. */
  const since = () => Math.max(performance.now() - good.steady, Date.now() - good.wall);

  let renewing = false;
  const renew = async () => {
    if (renewing) return;
    renewing = true;
    const asked = now();
    try { if (await forTurn.use((s) => s.keep(mine))) good = asked; else stop('lost', { now: true }); } catch (err) { if (!err.later) say(err.message); } finally { renewing = false; }
  };
  const timers = [setInterval(renew, RENEW_MS), setInterval(() => {
    if (leaving && !ends) stop('left');
    if (since() > STOP_MS) stop('silent', { now: true }); else if (since() > ASK_TO_LEAVE_MS) stop('silent');
    if (ends && Date.now() - endsAt > 15_000) kill(); // it was asked, and it does not leave
  }, TURN_MS / 45)];

  let taking = null;
  /** One copy at a time. @returns {Promise<boolean>} whether everything there was is in PostgreSQL */
  const takeCopy = (everything = false) => (taking ??= (async () => {
    try {
      const r = await forData.use((s) => copy.take(s, { ...mine, version, everything }));
      if (!r) { stop('lost', { now: true }); return false; }
      if (r.version !== version) { version = r.version; write({ version }); }
      copied = { at: Date.now(), version, error: null, late: r.late };
      return !r.late;
    } catch (err) {
      copied = { ...copied, error: err.message };
      if (!err.later) say(`the copy was not made: ${err.message}`);
      return false;
    }
  })().finally(() => { taking = null; }));

  const tell = async () => {
    let machines = [];
    try { machines = (await forData.use((s) => s.look({ ...me, has: version }))).machines; } catch { /* the copy says it too */ }
    if (child?.connected) child.send({ machines: { me: me.id, list: machines, epoch, copy: { version: copied.version, at: copied.at, error: copied.error, late: copied.late } } }, () => { /* it is stopping */ });
  };

  let copying = true;
  const loop = (async () => {
    let swept = Date.now();
    while (copying) {
      await pause(COPY_MS);
      if (!up || ends || !copying) continue;
      const done = await takeCopy();
      if (done && Date.now() - swept > SWEEP_MS) { swept = Date.now(); try { await forData.use((s) => copy.sweep(s, mine)); } catch (err) { say(`the old pieces are still there: ${err.message}`); } }
      await tell();
    }
  })();

  /** ISL, once. @returns {Promise<number | null>} how it ended */
  const once = () => new Promise((done) => {
    up = false;
    // The address of PostgreSQL stays here: ISL does not need it, and what ISL runs even less.
    child = spawn(process.execPath, [...process.execArgv, SERVER], { cwd: AGENTS_ROOT, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], windowsHide: true, env: { ...process.env, ISL_POSTGRES: '', ISL_KEPT: JSON.stringify({ name: me.name, epoch, from }) } });
    child.on('message', (m) => {
      if (m?.up) { up = true; takeCopy().then(tell); }
      if (m?.handOver) stop('handed over');
    });
    child.once('error', (err) => { say(`ISL did not start: ${err.message}`); done(1); });
    child.once('exit', (code) => done(code));
  });

  const falls = [];
  let result = null;
  await renew();
  while (!result) {
    if (ends) { result = ends; break; } // it ended while ISL was between one start and the next
    const code = await once();
    up = false;
    await taking;
    copy.close(); // a backup may be waiting to take the place of the databases
    if (code === SHUTDOWN_EXIT_CODE && !ends) ends = 'off';
    if (ends) { result = ends; break; }
    falls.push(Date.now());
    if (falls.filter((t) => Date.now() - t < 120_000).length >= 5) { say('ISL keeps stopping on this machine: another one may try'); result = 'broken'; break; }
    say(`ISL stopped (${code}): it starts again`);
    await takeCopy();
    copy.close();
    await pause(falls.length > 1 ? 5000 : 1000);
  }

  copying = false;
  ends ??= result;
  let whole = false;
  if (!['lost', 'silent'].includes(result)) {
    for (let i = 0; i < 5 && !whole && !['lost', 'silent'].includes(ends); i++) { if (i) await pause(2000); whole = await takeCopy(true); }
    copy.close();
    if (whole) write({ open: false });
    else say('the last changes are only on this machine: start it first');
    for (const t of timers) clearInterval(t);
    try { await forData.use((s) => s.leave({ ...mine, rest: { 'handed over': 60, broken: 300 }[result] ?? 0, off: result === 'off' })); } catch { /* the turn ends by itself */ }
  }
  for (const t of timers) clearInterval(t);
  copy.close();
  await loop;
  return result === 'silent' ? 'lost' : result;
}

/* ------------------------------------ the whole of it ------------------------------------ */

async function main() {
  if (!canCopy) throw new Error(`With ISL_POSTGRES this machine needs Node 22.16 or newer, and it has ${process.version}`);
  const key = (process.env.ISL_SECRET_KEY || '').trim();
  if (key.length < 16) throw new Error('With ISL_POSTGRES every machine needs the same ISL_SECRET_KEY, at least 16 characters: write it in .env, or say where it is in the vault');
  const before = (process.env.ISL_SECRET_KEY_BEFORE || '').trim();
  if (databaseKey() || databaseKeyBefore()) canClose();
  boxes.now = boxFor(key);
  boxes.before = before ? boxFor(before) : null;
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  fs.rmSync(path.join(DATA_DIR, '.keep'), { recursive: true, force: true }); // what a copy that was cut short left behind
  note = readNote();
  write({});
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { leaving = true; });
  process.on('unhandledRejection', (err) => say(`something went wrong: ${err?.stack ?? err}`));

  for (;;) {
    const turn = await waitForTurn();
    let end = turn?.off ? 'off' : 'left';
    if (turn?.epoch) end = await work(turn);
    if (leaving || end === 'off' || end === 'left') {
      try { await forData.use((s) => s.forget(me.id)); } catch { /* it is forgotten by itself */ }
      forData.close(); forTurn.close();
      return end === 'off' ? SHUTDOWN_EXIT_CODE : 0;
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (err) => { console.error(`[machine] ${err.message}`); process.exit(1); });
}

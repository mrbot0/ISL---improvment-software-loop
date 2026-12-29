import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { emit } from '../bus.js';
import { BASE_BRANCH, WORK_BRANCH } from '../config.js';
import { isTestPath, repoFiles } from '../core/projectRoots.js';
import { db, getSetting, registerSchema, setSetting, whichDb } from '../db.js';
import { addFeature } from '../db_iteration.js';
import { whyNotRun } from '../iteration/langRunners.js';
import { snapshotContract } from '../iteration/contractDiff.js';
import { languageOf } from '../languages.js';
import { log } from '../logger.js';
import { audit } from '../platform/platformDb.js';
import { runVerification } from '../sandbox/container.js';
import { createSandbox, removeWorktree, revParse, run } from '../sandbox/worktree.js';
import { attack } from './attackDriver.js';
import { INTERFACE } from './looks.js';
import { BOOT_ENV, freePort, healthPaths, hereOnly, pythonStart, serverIn } from './startServer.js';

/**
 * TRIAL ATTACKS ON THE APPLICATION WHILE IT RUNS.
 *
 * Reading the code finds what looks dangerous. This finds what gives way: a copy of the application is started, in the
 * container when there is one, and receives what an attacker would try first (see `attackDriver.js`). Only addresses that
 * read are tried, unless somebody says otherwise: a copy can be thrown away, a database it is connected to cannot.
 */
const lg = log.for('attacks');
registerSchema(() => db.exec(`
  CREATE TABLE IF NOT EXISTS attacks (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ts           INTEGER NOT NULL,
    commit_sha   TEXT,
    iteration_id INTEGER,
    writes       INTEGER NOT NULL DEFAULT 0,
    tried        INTEGER NOT NULL DEFAULT 0,
    live         INTEGER NOT NULL DEFAULT 0,
    left_out     INTEGER NOT NULL DEFAULT 0,
    isolated     INTEGER NOT NULL DEFAULT 0,
    why          TEXT,               -- why nothing could be tried
    findings     TEXT NOT NULL       -- JSON: kind, where, seen
  );
  CREATE INDEX IF NOT EXISTS idx_attacks_commit ON attacks(commit_sha);`));

/** What can give way: how much it weighs, what it means, what to do. */
export const KINDS = Object.freeze({
  'file-read': ['critical', 'It gives away files outside the folder they should come from', 'Resolve the name first, and refuse it when it leaves that folder.'],
  'private-file': ['critical', 'A file that should stay private can be downloaded', 'Serve only a folder made for that, never the one of the project.'],
  database: ['critical', 'What is written in the address or in the form becomes part of a query', 'Pass the values to the database as parameters, never inside the text of the query.'],
  script: ['critical', 'What is written in the address becomes part of the page', 'Escape every value before it goes into a page.'],
  template: ['critical', 'What is written in the address is carried out as a template', 'Give the value to the template as data, and never build a template with it.'],
  stops: ['critical', 'One request stops the whole application', 'Check the value and answer with an error, instead of letting the exception leave the handler.'],
  'other-site': ['critical', 'Any site can read it with the session of whoever is signed in', 'Allow only the sites you know: never answer with the origin that asked.'],
  'open-write': ['high', 'It writes without asking who is there, while other addresses do ask', 'Ask who is there, as the other addresses do.'],
  'open-door': ['high', 'It answers without asking who is there, while other addresses do ask', 'Ask who is there, as the other addresses do. If everybody may see it, say so in the code.'],
  redirect: ['high', 'It sends people to any site written in the address', 'Accept only paths of this application.'],
  slow: ['high', 'A long value keeps it busy for seconds', 'Limit the length first, and look at the regular expressions it goes through.'],
  inside: ['medium', 'Its errors show how it is made inside', 'Keep the details in the log, and answer with a plain message.'],
  'cookie-script': ['medium', 'A script in the page can read the cookie of the session', 'Add HttpOnly to it.'],
  fails: ['medium', 'An odd value gives an internal error', 'Check the value, and answer that it is wrong.'],
  'cookie-site': ['low', 'The cookie of the session does not say which sites may send it', 'Add SameSite=Lax or Strict to it.'],
  'no-policy': ['low', 'The pages do not say where scripts may come from', 'Add a Content-Security-Policy.'],
  framed: ['low', 'Another site can put these pages inside one of its own', 'Add frame-ancestors to the Content-Security-Policy.'],
  'no-sniff': ['low', 'The browser is left to guess what a file is', 'Add X-Content-Type-Options: nosniff.'],
  'says-what': ['low', 'It says which program it is made with', 'Take that header away.'],
  echo: ['low', 'It answers to TRACE, which repeats what the browser sent', 'Refuse the methods the application does not use.'],
});
const WEIGHT = { critical: 0, high: 1, medium: 2, low: 3 };
const told = (f) => { const [severity, what, how] = KINDS[f.kind]; return { ...f, severity, what, how }; };
const keyOf = (f) => `${f.kind} ${f.where}`;

/* ------------------------------ how it is asked for ------------------------------ */

const MODE = 'attacks';
/** `runs`: at every run that touches the server too. `writes`: also the requests that change something. */
export function attacksMode() { let m = {}; try { m = JSON.parse(getSetting(MODE, '{}')); } catch { /* as it starts */ } return { runs: m.runs === true, writes: m.writes === true }; }
export function setAttacksMode(m = {}) {
  const next = { ...attacksMode(), ...Object.fromEntries(['runs', 'writes'].filter((k) => typeof m[k] === 'boolean').map((k) => [k, m[k]])) };
  setSetting(MODE, JSON.stringify(next));
  return next;
}

/* ------------------------------------- the attack ------------------------------------- */

const ASKED_FOR = [
  /\b(?:req|request|ctx)\.(?:query|params|body)(?:\.|\[['"])([A-Za-z_]\w{0,30})/g, /\bsearchParams\.get\(\s*['"]([\w-]{1,30})['"]/g,
  /\brequest\.(?:args|form|values|GET|POST|query_params)(?:\.get\(\s*|\[)['"]([\w-]{1,30})['"]/g, /\bquery\.(?:get|getString)\(\s*['"]([\w-]{1,30})['"]/g,
];
const SPREAD = /\{([^{}]{1,300})\}\s*=\s*(?:await\s+)?(?:req|request|ctx)\.(?:query|body|request\.body)\b/g;
const USUAL = ['q', 'search', 'id', 'name', 'file', 'path', 'url', 'next', 'redirect', 'returnTo', 'page', 'sort', 'template', 'callback'];
const SOURCE = new Set(['javascript', 'typescript', 'python']);

/** The names the code reads from a request, its own before the usual ones, and the addresses it declares. */
function surface(root) {
  const { routes, mounts } = snapshotContract(root);
  const names = new Set();
  for (const f of repoFiles(root)) {
    if (!SOURCE.has(languageOf(f)) || isTestPath(f)) continue;
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    if (text.length > 500_000) continue;
    for (const re of ASKED_FOR) for (const m of text.matchAll(re)) names.add(m[1]);
    for (const m of text.matchAll(SPREAD)) for (const n of m[1].split(',')) { const w = /^\s*([A-Za-z_]\w{0,30})/.exec(n)?.[1]; if (w) names.add(w); }
    if (names.size > 40) break;
  }
  // A router does not say where it hangs, so its addresses are tried under every place where one does. Those that are not there say so.
  const places = [...new Set(Object.keys(mounts).map((k) => k.split(' → ')[0]))].slice(0, 12);
  const holds = new Set(Object.values(mounts));
  const all = Object.entries(routes).flatMap(([k, file]) => {
    const [method, at] = [k.slice(0, k.indexOf(' ')), k.slice(k.indexOf(' ') + 1)];
    if (!at.startsWith('/')) return [];
    return [at, ...(holds.has(file) ? [] : places.map((p) => `${p.replace(/\/$/, '')}${at === '/' ? '' : at}`))].map((p) => ({ method, path: p }));
  });
  const seen = new Set();
  return {
    names: [...new Set([...names].slice(0, 16).concat(USUAL))].slice(0, 26),
    routes: all.filter((r) => { const k = `${r.method} ${r.path}`; if (seen.has(k) || r.path.length > 120) return false; seen.add(k); return true; }).slice(0, 140),
  };
}

const longLine = (file) => { try { return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 24 && l.length < 200) ?? null; } catch { return null; } };

/**
 * Attack a copy of the project.
 * `itself`: the reason is in the application, and not in this machine or in the rules.
 * @returns {Promise<{why: string, itself?: boolean} | {findings: object[], tried: number, live: number, left: number, isolated: boolean}>}
 */
export async function attackCopy(root, { writes = attacksMode().writes, forMs = 45_000 } = {}) {
  const server = serverIn(root);
  if (!server) return { why: 'no server that ISL knows how to start was found', itself: true };
  const python = server.language === 'python';
  if (!server.bin) return { why: `there is no virtual environment for ${server.dir === '.' ? 'this project' : server.dir} on this machine`, itself: true };
  const { names, routes } = surface(root);
  const about = { paths: healthPaths(root, server.dir), names, routes, writes, forMs, mark: crypto.randomBytes(5).toString('hex'), entry: path.posix.basename(server.args.at(-1) ?? ''), entryLine: python ? null : longLine(path.join(root, server.dir, server.args[0])), env: BOOT_ENV, first: { NODE_ENV: 'production' }, second: { NODE_ENV: 'test' } };
  const cwd = path.join(root, server.dir), written = [];
  // In a file: with many addresses it would not fit in a command line of Windows.
  const order = (name, spec) => {
    const file = `.isl-attack-${about.mark}-${name}.cjs`;
    written.push(path.join(cwd, file));
    fs.writeFileSync(written.at(-1), `(${attack})(${JSON.stringify({ ...about, ...spec })}, require);\n`);
    return [file];
  };
  const args = (port) => (python ? pythonStart(root, server.dir, port).args : server.args);
  const r = await runVerification({
    worktree: root, projectDir: server.dir, language: server.language, timeoutMs: 150_000, command: 'node',
    args: order('inside', { cwd: server.dir === '.' ? '/work' : `/work/${server.dir}`, bin: python ? 'python3' : 'node', args: args(4173), port: 4173 }),
    here: async () => { const port = await freePort(); return run(process.execPath, order('here', { cwd, env: { ...BOOT_ENV, ...hereOnly(server.language) }, bin: server.bin, args: args(port), port }), { cwd, timeoutMs: 150_000 }); },
  }, run).finally(() => { for (const f of written) fs.rmSync(f, { force: true }); });
  if (r.refused) return { why: whyNotRun(r, 'the server') };
  let got;
  try { got = JSON.parse(String(r.output || '').trim().split('\n').at(-1)); } catch { return { why: 'the attack ended without an answer', itself: true }; }
  if (got.error && !got.tried) return { why: got.error === 'it does not start' || got.error === 'it never answered' ? `the server could not be started: ${got.error}` : got.error, itself: true };
  const findings = got.found.filter((f) => KINDS[f.kind]).sort((a, b) => WEIGHT[KINDS[a.kind][0]] - WEIGHT[KINDS[b.kind][0]]);
  return { findings, tried: got.tried, live: got.live, left: got.left, writes, isolated: !!r.isolated };
}

const keep = (r, { commit = null, iterationId = null }) => {
  db.prepare('INSERT INTO attacks (ts, commit_sha, iteration_id, writes, tried, live, left_out, isolated, why, findings) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(Date.now(), commit, iterationId, r.writes ? 1 : 0, r.tried ?? 0, r.live ?? 0, r.left ?? 0, r.isolated ? 1 : 0, r.why ?? null, JSON.stringify(r.findings ?? []));
  db.prepare('DELETE FROM attacks WHERE id <= (SELECT MAX(id) FROM attacks) - 300').run(); // the old ones say nothing about the code there is now
};
const fromRow = (r) => r && ({ id: r.id, at: r.ts, commit: r.commit_sha, runId: r.iteration_id, writes: !!r.writes, tried: r.tried, live: r.live, left: r.left_out, isolated: !!r.isolated, why: r.why, findings: JSON.parse(r.findings).filter((f) => KINDS[f.kind]).map(told) });

export const attacksCommitted = (iterationId, sha) => db.prepare('UPDATE attacks SET commit_sha = ? WHERE iteration_id = ?').run(sha, iterationId);

/** How a commit stands up to it. Asked once for each: the next run begins where this one ended. */
async function attackCommit(commit, { again = false } = {}) {
  const home = whichDb(), { writes } = attacksMode();
  const known = !again && fromRow(db.prepare('SELECT * FROM attacks WHERE commit_sha = ? AND writes = ? AND why IS NULL ORDER BY id DESC LIMIT 1').get(commit, writes ? 1 : 0));
  if (known) return known;
  let dir;
  try {
    dir = await createSandbox([], commit);
    const r = await attackCopy(dir, { writes });
    if (home !== whichDb()) throw Object.assign(new Error('another project was opened meanwhile'), { status: 409 });
    keep(r, { commit });
    return { ...r, findings: (r.findings ?? []).map(told) };
  } finally { if (dir) await removeWorktree(dir); }
}

/* ------------------------------ a change of a run ------------------------------ */

const SERVES = /\.(?:[cm]?[jt]s|py)$|(?:^|\/)(?:package(?:-lock)?\.json|requirements[^/]*\.txt|pyproject\.toml)$/i;

/** The shape of a check of the workbench. It fails only for something that weighs and was not there before. */
export async function checkAttacks(root, { iterationId, baseCommit, files, signal }) {
  const none = (detail) => ({ ok: true, skipped: true, detail });
  if (!attacksMode().runs) return null;
  if (files && !files.some((f) => SERVES.test(f) && !INTERFACE.test(f) && !isTestPath(f))) return none('the change does not touch the server');
  const look = async () => { const r = await attackCopy(root); if (signal?.aborted) throw new Error('interrupted'); return r; };
  let after = await look();
  // A machine that is busy can do this too: it is asked twice before it is held against the change.
  if (after.itself) after = await look();
  if (after.why && !after.itself) return none(after.why);
  const before = baseCommit ? await attackCommit(baseCommit).catch((e) => { lg.warn(e.message); return { why: e.message }; }) : { why: 'there is no commit to compare it with' };
  if (signal?.aborted) throw new Error('interrupted');
  // What cannot be tried any more has not passed: it would be the easiest way through.
  if (after.why) return before.why ? none(after.why) : { ok: false, detail: `before this change the application could be attacked, and now it cannot: ${after.why}` };
  if (iterationId != null) { db.prepare('DELETE FROM attacks WHERE iteration_id = ?').run(iterationId); keep(after, { iterationId }); }
  const had = new Set((before.findings ?? []).map(keyOf));
  const added = after.findings.filter((f) => !had.has(keyOf(f))).map(told);
  const bad = added.filter((f) => WEIGHT[f.severity] <= WEIGHT.high);
  const lines = added.map((f) => `${f.what}: ${f.where} (${f.seen}). ${f.how}`).join('\n');
  // With nothing to compare it with, nobody can say that this change did it. That is not the same as having passed.
  if (before.why) return { ok: true, ...(bad.length ? {} : { skipped: true }), detail: bad.length ? `the application gives way in ${bad.length} places, and nobody can say whether this change did it: the commit before could not be attacked` : 'there is nothing to compare it with: the commit before could not be attacked', ...(lines ? { output: lines } : {}) };
  if (bad.length) return { ok: false, detail: `the running application gives way where it did not before: ${bad.slice(0, 3).map((f) => `${f.kind} ${f.where}`).join(', ')}`, output: lines };
  return { ok: true, detail: after.left ? `${after.tried} attacks tried, nothing that weighs is new, and there was no time for ${after.left} addresses` : `${after.tried} attacks tried, nothing that weighs is new`, ...(lines ? { output: lines } : {}) };
}

/* ------------------------------------ for a person ------------------------------------ */

/** What the agents have made up to now, or the project itself before they begin. */
const tip = () => revParse(WORK_BRANCH) || revParse(BASE_BRANCH);
let going = null; // one at a time: the figures of two that share a machine say nothing
export const attacksNow = () => {
  const last = fromRow(db.prepare('SELECT * FROM attacks WHERE commit_sha IS NOT NULL ORDER BY id DESC LIMIT 1').get()) ?? null;
  return { mode: attacksMode(), going: !!going, last: last && { ...last, current: last.commit === tip() } };
};

/** Attack what the agents have made up to now. @returns {Promise<object>} */
export function attackNow({ by }) {
  if (going) throw Object.assign(new Error('they are already being tried'), { status: 409 });
  const commit = tip();
  if (!commit) throw Object.assign(new Error('there is no commit to try yet'), { status: 409 });
  const home = whichDb();
  audit('attacks.started', { actor: by, target: commit.slice(0, 8), detail: attacksMode() });
  emit('attacks.started', {});
  going = attackCommit(commit, { again: true })
    .catch((e) => { lg.warn(e.message); if (home === whichDb()) keep({ why: e.message }, { commit }); })
    .finally(() => { going = null; emit('attacks.finished', {}); });
  return going.then(() => attacksNow());
}

/** What was found becomes work for the agents. One entry for each kind: it is closed once, wherever it shows. */
export function attacksToWork(kinds, { by }) {
  const found = attacksNow().last?.findings ?? [];
  const wanted = [...new Set(found.map((f) => f.kind))].filter((k) => !kinds || kinds.includes(k));
  for (const kind of wanted) {
    const these = found.filter((f) => f.kind === kind);
    const [severity, what, how] = KINDS[kind];
    addFeature({
      title: `${what}${these.length === 1 ? ` (${these[0].where})` : ''}`.slice(0, 200), area: 'security', source: 'attacks', agent: null, askedBy: by,
      description: [`Seen on the running application, with a trial attack. ${how}`, ...these.slice(0, 20).map((f) => `- \`${f.where}\`: ${f.seen}`), 'Add a test that sends the same request and expects it to be refused.'].join('\n'),
      priority: { critical: 95, high: 80, medium: 55, low: 35 }[severity],
    });
  }
  return { added: wanted.length };
}

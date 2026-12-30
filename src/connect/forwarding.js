import crypto from 'node:crypto';
import { ACTIVE_PROJECT_ID, TEAM_OF } from '../config.js';
import { db } from '../db.js';
import { notifyOnce } from '../db_iteration.js';
import { log } from '../logger.js';
import { audit, getPlatformSetting, pdb, setPlatformSetting } from '../platform/platformDb.js';
import { getProject } from '../platform/projects.js';
import { readFigures } from '../platform/prometheus.js';
import { openSecret, referenceIn, seal } from '../platform/secretBox.js';
import { KINDS } from './forwardFormats.js';
import { ofField } from '../core/ofField.js';

/**
 * THE RECORD GOES WHERE THE COMPANY LOOKS.
 *
 * What was done in ISL, and what ISL sent to the models, is written in two ledgers. A company watches all of its systems
 * from one place, so ISL sends each entry there too, and the measures and the runs to whoever collects those.
 *
 * Each destination has its own place in each ledger, and moves on only when the others said yes: a service that was down
 * for a day gets that day when it is back. An entry can arrive twice, never not at all, unless it was moved to a file
 * before it left: then the gap is counted, shown and written in the ledger itself. Each entry carries its hash and the
 * one before, so whoever receives them can see by themselves that none is missing.
 */
const lg = log.for('forwarding');
const KEY = 'forwarding';
export const STREAMS = ['audit', 'egress', 'metrics', 'runs'];
const MOST = 10; //      destinations
const BATCH = 200; //    entries together
const ROUNDS = 10; //    batches in one go, so one destination far behind does not hold everything
const EVERY_MS = 30_000;
const METRICS_MS = 60_000;
const WORST_WAIT_MS = 15 * 60_000;
const WORTH_SAYING_MS = 60 * 60_000;

const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const saved = () => getPlatformSetting(KEY, []) || [];
/** Kept apart from the choices: whoever sends writes here all the time. The runs belong to the process that works on that project. */
const placeKey = (id, part) => `${KEY}.${id}.${part}`;
const readPlace = (id, part = 'record') => getPlatformSetting(placeKey(id, part), null) ?? {};
const writePlace = (id, part, place) => { if (saved().some((d) => d.id === id)) setPlatformSetting(placeKey(id, part), place); };
const placesOf = (id) => pdb.prepare("SELECT value FROM platform_settings WHERE key LIKE ? ESCAPE '!'").all(`${KEY}.${id}.%`).map((r) => JSON.parse(r.value));

/* ---------------------------------- the ledgers ---------------------------------- */

const parsed = (json) => { try { return JSON.parse(json); } catch { return json; } };
const GRAVE = /(denied|refused|failed|blocked|locked)/;
const ABOUT_ACCESS = /^(user|users|role|roles|group|groups|key|keys|signing|sso|scim|security|company|policy|auth|session|project)[._]/;
const LEDGERS = {
  audit: {
    table: 'audit',
    entry: (r) => ({ who: r.actor || 'system', what: r.action, title: r.action.replace(/[._]/g, ' '), on: r.target, detail: r.detail == null ? null : parsed(r.detail), severity: GRAVE.test(r.action) ? 7 : ABOUT_ACCESS.test(r.action) ? 5 : 3 }),
  },
  egress: {
    table: 'egress_ledger',
    entry: (r) => ({
      who: 'isl', what: `model_call.${r.decision}`, title: r.decision === 'allow' ? 'data sent to a model' : 'data kept from a model', on: r.host, severity: r.decision === 'allow' ? 3 : 7,
      detail: { project: r.project_id, purpose: r.purpose, provider: r.provider, model: r.model, destination: r.destination, reason: r.reason ?? undefined, bytes: r.bytes, secretsHidden: r.redactions, peopleHidden: r.masked, sha256: r.payload_sha },
    }),
  },
};
const entryOf = (record, r) => ({ record, id: r.id, ts: r.ts, ...LEDGERS[record].entry(r), hash: r.row_hash, before: r.prev_hash });
const lastEver = (table) => pdb.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(table)?.seq ?? 0;
const beforeFirst = (table) => (pdb.prepare(`SELECT MIN(id) AS id FROM ${table}`).get().id ?? lastEver(table) + 1) - 1;
const waitingIn = (table, after) => pdb.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE id > ?`).get(after).n;

/* ------------------------------------ choices ------------------------------------ */

const LOCAL = /^(localhost|127\.|\[?::1\]?$)/;
/** Whoever is on the way could read it, and the key with it. */
const inTheClear = (address) => { const u = new URL(address); return /^(http|syslog):$/.test(u.protocol) && !LOCAL.test(u.hostname); };

export function listForwarding() {
  return saved().map(({ key, ...d }) => {
    const places = placesOf(d.id);
    const record = readPlace(d.id);
    return {
      ...d, hasKey: !!key, keyInVault: referenceIn(key), inTheClear: inTheClear(d.address),
      sentAt: Math.max(0, ...places.map((p) => p.okAt || 0)) || null, error: places.find((p) => p.error)?.error ?? null, lost: record.lost ?? 0,
      waiting: ['audit', 'egress'].filter((s) => d.sends.includes(s)).reduce((n, s) => n + waitingIn(LEDGERS[s].table, record[s] ?? 0), 0),
    };
  });
}

function clean(body, old) {
  const kind = old?.kind ?? body.kind;
  if (!Object.hasOwn(KINDS, kind)) throw bad(`kind must be one of ${Object.keys(KINDS).join(', ')}`);
  const name = String(body.name ?? old?.name ?? '').trim().slice(0, 60);
  if (!name) throw ofField('name', bad('Give it a name.'));
  let url;
  try { url = new URL(String(body.address ?? old?.address ?? '').trim()); } catch { url = null; }
  if (!url?.hostname || !KINDS[kind].schemes.includes(url.protocol)) throw ofField('address', bad(`The address must start with ${KINDS[kind].schemes.map((s) => `${s}//`).join(' or ')}`));
  if (url.username || url.password) throw ofField('address', bad('Write the key in its field, not in the address.'));
  const sends = STREAMS.filter((s) => (body.sends ?? old?.sends ?? []).includes(s) && (s in LEDGERS || KINDS[kind][s]));
  if (!sends.length) throw bad('Choose what to send.');
  const header = String(body.header ?? old?.header ?? '').trim();
  if (header && !/^[\w-]{1,60}$/.test(header)) throw ofField('header', bad('This is not the name of a header.'));
  const typed = String(body.key ?? '').trim();
  if (/[^\x20-\x7e]/.test(typed)) throw ofField('key', bad('The key holds a character that no key has.'));
  // Or whoever changes the address would be sent the key of the old one, or read it on the way.
  const was = old && new URL(old.address);
  if (was && old.key && !typed) {
    if (was.host !== url.host) throw ofField('key', bad('The address leads to another computer: write the key again.'));
    if (inTheClear(url.href) && !inTheClear(old.address)) throw ofField('key', bad('With this address the key would be sent without encryption: write it again.'));
  }
  const key = typed ? seal(typed) : old?.key ?? null;
  if (kind === 'splunk' && !key) throw ofField('key', bad('Splunk wants a key.'));
  return { kind, name, address: url.href, sends, header: header || null, key, on: body.on ?? old?.on ?? true };
}

const store = (list, action, name, by, detail) => { setPlatformSetting(KEY, list); audit(action, { actor: by, target: name, detail }); };
const told = ({ kind, address, sends, on }) => ({ kind, host: new URL(address).host, sends, on });

/** @param {{fromTheStart?: boolean}} body  otherwise it starts from now */
export function addForwarding(body, by) {
  const list = saved();
  if (list.length >= MOST) throw bad(`No more than ${MOST} destinations.`);
  const d = { id: crypto.randomUUID().slice(0, 8), ...clean(body ?? {}, null), since: body?.fromTheStart ? 0 : Date.now() };
  store([...list, d], 'forwarding.added', d.name, by, told(d));
  writePlace(d.id, 'record', Object.fromEntries(Object.entries(LEDGERS).map(([s, { table }]) => [s, body?.fromTheStart ? beforeFirst(table) : lastEver(table)])));
  return listForwarding().find((x) => x.id === d.id);
}
export function changeForwarding(id, body, by) {
  const old = saved().find((d) => d.id === id);
  if (!old) throw bad('This destination is not there any more.', 404);
  const d = { ...old, ...clean(body ?? {}, old) };
  // A ledger that starts to be sent now starts from now: what came before was not meant for them.
  const place = readPlace(id);
  for (const s of Object.keys(LEDGERS)) if (d.sends.includes(s) && !old.sends.includes(s)) place[s] = lastEver(LEDGERS[s].table);
  store(saved().map((x) => (x.id === id ? d : x)), 'forwarding.changed', d.name, by, told(d));
  writePlace(id, 'record', { ...place, nextAt: 0 });
  return listForwarding().find((x) => x.id === id);
}
export function removeForwarding(id, by) {
  const old = saved().find((d) => d.id === id);
  if (!old) throw bad('This destination is not there any more.', 404);
  store(saved().filter((d) => d.id !== id), 'forwarding.removed', old.name, by, told(old));
  pdb.prepare('DELETE FROM platform_settings WHERE key LIKE ?').run(`${KEY}.${id}.%`);
}

/* ------------------------------------ sending ------------------------------------ */

const open = (d) => ({ ...d, key: d.key ? openSecret(d.key) : '' });

async function sendLedger(d, record, place) {
  const { table } = LEDGERS[record];
  for (let i = 0; i < ROUNDS; i++) {
    const after = place[record] ?? 0;
    const rows = pdb.prepare(`SELECT * FROM ${table} WHERE id > ? ORDER BY id LIMIT ?`).all(after, BATCH);
    if (!rows.length) return;
    const missing = rows[0].id - after - 1;
    if (missing > 0) {
      place.lost = (place.lost ?? 0) + missing;
      place[record] = rows[0].id - 1;
      writePlace(d.id, 'record', place);
      audit('forwarding.gap', { target: d.name, detail: { record, missing } });
    }
    const partly = await KINDS[d.kind].entries(d, rows.map((r) => entryOf(record, r)));
    if (partly?.refused) lg.warn(`${d.name} did not take ${partly.refused} of ${rows.length} entries: ${partly.why}`);
    place[record] = rows.at(-1).id;
    place.okAt = Date.now();
    writePlace(d.id, 'record', place);
    if (rows.length < BATCH) return;
  }
}

async function sendRuns(d, place) {
  const project = { id: ACTIVE_PROJECT_ID, name: getProject(ACTIVE_PROJECT_ID)?.name };
  const at = place.runAt ?? d.since ?? 0;
  const rows = db.prepare(`SELECT id, status, trigger, total_score AS score, files_changed AS files, tokens_in AS tokensIn, tokens_out AS tokensOut, commit_sha AS commitSha, started_at AS startedAt, finished_at AS finishedAt
    FROM iterations WHERE finished_at > ? OR (finished_at = ? AND id > ?) ORDER BY finished_at, id LIMIT 50`).all(at, at, place.runId ?? 0);
  if (!rows.length) return;
  const phases = db.prepare('SELECT id, phase, status, score, started_at AS startedAt, finished_at AS finishedAt FROM phases WHERE iteration_id = ? ORDER BY id');
  await KINDS[d.kind].runs(d, rows.map((r) => ({ ...r, phases: phases.all(r.id) })), project);
  Object.assign(place, { runAt: rows.at(-1).finishedAt, runId: rows.at(-1).id, okAt: Date.now() });
}
async function sendMetrics(d, place) {
  if (Date.now() - (place.metricsAt ?? 0) < METRICS_MS) return;
  await KINDS[d.kind].metrics(d, readFigures(), getProject(ACTIVE_PROJECT_ID)?.name);
  Object.assign(place, { metricsAt: Date.now(), okAt: Date.now() });
}

/** One part of one destination, or not yet: whoever does not answer is left alone longer and longer, up to a quarter of an hour. */
async function part(kept, name, work, now) {
  const { id, name: called } = kept;
  const place = readPlace(id, name);
  if (!now && (place.nextAt ?? 0) > Date.now()) return;
  try {
    await work(open(kept), place);
    Object.assign(place, { error: null, failures: 0, failingSince: null, nextAt: 0 });
  } catch (err) {
    const failures = (place.failures ?? 0) + 1;
    Object.assign(place, { error: String(err.message).slice(0, 300), failures, failingSince: place.failingSince ?? Date.now(), nextAt: Date.now() + Math.min(WORST_WAIT_MS, EVERY_MS * 2 ** (failures - 1)) });
    lg.warn(`nothing reached ${called}: ${err.message}`);
    if (Date.now() - place.failingSince > WORTH_SAYING_MS) {
      try { notifyOnce({ windowMs: 24 * 3600_000, kind: 'system', severity: 'error', title: `The record does not reach ${called}`, body: place.error, link: '#/admin?show=forwarding' }); } catch { /* no project is open */ }
    }
  }
  writePlace(id, name, place);
}

let working = null;
/** @param {{now?: boolean}} o  `now`: also who did not answer a moment ago */
export function forward({ now = false } = {}) {
  working ??= Promise.all(saved().filter((d) => d.on).flatMap((kept) => [
    // The ledgers are one for the whole of ISL: one process sends them.
    !TEAM_OF && kept.sends.some((s) => s in LEDGERS) && part(kept, 'record', async (d, place) => { for (const s of Object.keys(LEDGERS)) if (d.sends.includes(s)) await sendLedger(d, s, place); }, now),
    ACTIVE_PROJECT_ID && kept.sends.some((s) => !(s in LEDGERS)) && part(kept, ACTIVE_PROJECT_ID, async (d, place) => { if (d.sends.includes('runs')) await sendRuns(d, place); if (d.sends.includes('metrics')) await sendMetrics(d, place); }, now),
  ])).finally(() => { working = null; });
  return working;
}

/** One entry, to see that the address and the key are right. It is not in the ledger, and says so. */
export async function tryForwarding(id) {
  const d = saved().find((x) => x.id === id);
  if (!d) throw bad('This destination is not there any more.', 404);
  try {
    await KINDS[d.kind].entries(open(d), [{ record: 'test', id: 0, ts: Date.now(), who: 'isl', what: 'forwarding.test', title: 'a test from ISL', on: d.name, detail: null, severity: 3, hash: null, before: null }]);
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
}

/** Nobody waits for it: what goes wrong is in the log, and on the page. */
export const forwardSoon = () => { forward().catch((err) => lg.error(`forwarding stopped: ${err.message}`)); };

export function startForwarding() {
  setTimeout(forwardSoon, 20_000).unref();
  setInterval(forwardSoon, EVERY_MS).unref();
}

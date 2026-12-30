import { bus } from '../bus.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { mayCall } from '../core/outbound.js';
import { db, registerSchema, whichDb } from '../db.js';
import { getIteration, notifyOnce } from '../db_iteration.js';
import { log } from '../logger.js';
import { getProject } from '../platform/projects.js';
import { isInVault, isLost, openSecret, referenceIn, seal, unseal } from '../platform/secretBox.js';
import { takeOut } from '../platform/undo.js';
import { LOST_KEY, placeOf, send, shortAddress } from './channels.js';
import { sayIn } from './say.js';
import { ofField } from '../core/ofField.js';

/**
 * WHO IS TOLD WHEN SOMETHING HAPPENS.
 *
 * Each address says what it wants to hear about. Every message is written down before it is sent, so one that does not
 * arrive is tried again, later and later, for about fifteen hours, and whoever looks finds what was said and what the
 * other side answered. An address that is slow or gone never slows the work down.
 */
const lg = log.for('webhooks');
const MINUTE = 60_000;
/** How long after each failure. When they are over, it is given up. */
export const RETRY_AFTER = Object.freeze([MINUTE, 5 * MINUTE, 30 * MINUTE, 2 * 60 * MINUTE, 12 * 60 * MINUTE]);
const KEPT = 100; // for each address

export const WEBHOOK_EVENTS = Object.freeze(['iteration.committed', 'iteration.rolled_back', 'review.pending', 'cve.critical', 'health.dropped', 'promotion', 'warning', 'notice', 'digest']);
/** What an address with nothing chosen receives: not every notification, and not a summary nobody asked for. */
const USUAL = WEBHOOK_EVENTS.slice(0, 6);

registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS webhooks (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    url        TEXT NOT NULL,
    events     TEXT NOT NULL DEFAULT '[]',
    secret     TEXT,
    enabled    INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    last_status TEXT,
    last_at    INTEGER,
    kind       TEXT NOT NULL DEFAULT 'webhook',
    name       TEXT,
    settings   TEXT
  );
  CREATE TABLE IF NOT EXISTS deliveries (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    ts         INTEGER NOT NULL,
    webhook_id INTEGER NOT NULL,
    event      TEXT NOT NULL,
    message    TEXT NOT NULL,
    status     TEXT NOT NULL,             -- waiting | sent | failed
    tries      INTEGER NOT NULL DEFAULT 0,
    answer     TEXT,
    next_at    INTEGER,
    done_at    INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_deliveries_due ON deliveries(status, next_at);
  CREATE INDEX IF NOT EXISTS idx_deliveries_hook ON deliveries(webhook_id, id DESC);`);
});

const parse = (text, fallback) => { try { return JSON.parse(text) ?? fallback; } catch { return fallback; } };
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

/* ------------------------------ the addresses ------------------------------- */

const rowToHook = (r) => ({
  id: r.id, kind: r.kind, name: r.name, url: unseal(r.url), inVault: referenceIn(r.url), events: parse(r.events, []), enabled: !!r.enabled, settings: parse(r.settings, {}),
  hasSecret: !!r.secret, createdAt: r.created_at, lastStatus: r.last_status, lastAt: r.last_at,
});
export function listWebhooks() {
  try { return db.prepare('SELECT * FROM webhooks ORDER BY id DESC').all().map(rowToHook); } catch { return []; }
}
/** For the page. The address is often a secret in itself, so only who can change it reads all of it. */
export function webhooksFor({ writer = false } = {}) {
  const waiting = new Map(db.prepare("SELECT webhook_id AS id, COUNT(*) AS n FROM deliveries WHERE status = 'waiting' GROUP BY webhook_id").all().map((r) => [r.id, r.n]));
  // The key of a bot is never shown again, whoever asks.
  return listWebhooks().map((h) => ({ ...h, url: h.inVault ? null : writer && h.kind !== 'telegram' ? h.url : shortAddress(h.kind, h.url), waiting: waiting.get(h.id) || 0 }));
}

const chosen = (events) => { const list = (Array.isArray(events) ? events : []).filter((e) => WEBHOOK_EVENTS.includes(e)); return list.length ? list : [...USUAL]; };
const language = (l) => (/^[a-z]{2}$/.test(l || '') ? l : 'en');
const named = (name) => String(name || '').trim().slice(0, 60) || null;

/** The address, and how it is kept: an address that is in the vault stays there. The key of a bot is only a part of one. */
function placeAt(kind, where) {
  if (isInVault(where.token)) throw ofField('token', bad('For Telegram write the key of the bot itself'));
  return isInVault(where.url) ? { ...placeOf(kind, { ...where, url: openSecret(where.url) }), kept: where.url } : placeOf(kind, where);
}

export async function addWebhook({ kind = 'webhook', name = '', events = [], secret = '', language: spoken, ...where } = {}) {
  const { url, settings, kept } = placeAt(kind, where);
  if (kind !== 'email') await mayCall(url);
  const info = db.prepare('INSERT INTO webhooks (kind, name, url, events, secret, settings, enabled, created_at) VALUES (?,?,?,?,?,?,1,?)')
    .run(kind, named(name), kept ?? seal(url), JSON.stringify(chosen(events)), kind === 'webhook' && secret ? seal(String(secret)) : null, JSON.stringify({ ...settings, language: language(spoken) }), Date.now());
  return { id: Number(info.lastInsertRowid) };
}

/** `secret`: a text replaces it, null takes it away, and nothing leaves it as it is. The same for the address. */
export async function changeWebhook(id, patch = {}) {
  const r = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(Number(id));
  if (!r) throw bad('this address is no longer there', 404);
  const next = { ...r };
  let settings = parse(r.settings, {});
  if (['url', 'token', 'to'].some((k) => patch[k])) {
    const place = placeAt(r.kind, { chat: settings.chat, ...patch });
    if (r.kind !== 'email') await mayCall(place.url);
    next.url = place.kept ?? seal(place.url);
    settings = { ...settings, ...place.settings };
  }
  if (patch.language !== undefined) settings.language = language(patch.language);
  if (patch.name !== undefined) next.name = named(patch.name);
  if (patch.events !== undefined) next.events = JSON.stringify(chosen(patch.events));
  if (patch.enabled !== undefined) next.enabled = patch.enabled ? 1 : 0;
  if (patch.secret !== undefined && r.kind === 'webhook') next.secret = patch.secret ? seal(String(patch.secret)) : null;
  db.prepare('UPDATE webhooks SET name = ?, url = ?, events = ?, secret = ?, settings = ?, enabled = ? WHERE id = ?').run(next.name, next.url, next.events, next.secret, JSON.stringify(settings), next.enabled, r.id);
  return rowToHook(db.prepare('SELECT * FROM webhooks WHERE id = ?').get(r.id));
}

/** Its messages go away with it, and come back with it. */
export function removeWebhook(id) {
  const said = takeOut(db, 'deliveries', 'webhook_id = ?', Number(id));
  const hook = takeOut(db, 'webhooks', 'id = ?', Number(id));
  return { deleted: hook.deleted, putBack: () => { hook.putBack(); said.putBack(); } };
}

/* -------------------------------- what is said ------------------------------ */

const cut = (s, n = 200) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));
const loud = (severity) => ['warn', 'warning', 'error', 'critical'].includes(severity);

/** An event of ISL → which of the choices of the page it is. `iteration.finished` says how it went in its status. */
function choicesFor(e) {
  switch (e.type) {
    case 'iteration.finished': return ['committed', 'promoted'].includes(e.status) ? ['iteration.committed'] : e.status === 'rolled_back' ? ['iteration.rolled_back'] : [];
    case 'deploy.promoted': return ['promotion'];
    case 'proposal.created': return ['review.pending'];
    case 'health.dropped': return ['health.dropped'];
    case 'cve.critical': return ['cve.critical'];
    // One that says a message did not arrive would only make another one that does not arrive.
    // One for a single person is not for a chat that everybody reads.
    case 'notice.added': return e.kind === 'delivery' || e.forUser ? [] : loud(e.severity) ? ['warning', 'notice'] : ['notice'];
    default: return [];
  }
}

const SAID = {
  'iteration.committed': (p) => ['A change was applied', [runTitle(p), p.total != null && `Score ${p.total} out of 100`]],
  'iteration.rolled_back': (p) => ['A change was undone', [runTitle(p), p.error && cut(p.error)]],
  'review.pending': (p) => ['A proposal is waiting for you', [cut(p.title || p.proposal?.title || '')]],
  'cve.critical': (p) => ['A critical vulnerability was found', [(p.packages || []).slice(0, 10).join(', ')]],
  'health.dropped': (p) => ['The health of the code fell', [p.peak != null && `From ${p.peak} to ${p.health} out of 100`]],
  promotion: (p) => ['Something was released', [p.branch && cut(p.branch, 80)]],
  warning: (p) => [cut(p.title), [p.body && cut(p.body, 600)]],
  notice: (p) => [cut(p.title), [p.body && cut(p.body, 600)]],
  digest: (p) => [p.title, p.lines || []],
  test: () => ['This is a test from ISL', ['If you can read this, the address works.']],
};
function runTitle(p) { try { return cut(getIteration(p.iterationId)?.planTitle || ''); } catch { return ''; } }

async function messageFor(event, payload, locale) {
  const [title, lines] = SAID[event](payload);
  const say = await sayIn(locale);
  const project = getProject(ACTIVE_PROJECT_ID)?.name || null;
  const head = say(title);
  return { event, at: Date.now(), project, title: project ? `${project} · ${head}` : head, lines: lines.filter(Boolean).map(say) };
}

/* -------------------------------- the messages ------------------------------ */

const working = new Set(); // being sent now: the timer must not send them a second time

/** Try one now. It never fails: what went wrong is written on the message. */
async function attempt(id, now = Date.now()) {
  const d = db.prepare('SELECT d.*, w.kind, w.url, w.secret, w.settings, w.enabled FROM deliveries d JOIN webhooks w ON w.id = d.webhook_id WHERE d.id = ?').get(id);
  if (!d || d.status !== 'waiting' || working.has(id)) return null;
  const home = whichDb(); // the operator may open another project while the other side thinks
  working.add(id);
  let answer;
  let status = 'sent';
  let next = null;
  try {
    if (isLost(d.secret)) throw Object.assign(new Error(LOST_KEY), { http: 400 }); // one that has to be signed never leaves without its signature
    const secret = d.secret ? openSecret(d.secret) : null;
    answer = await send({ kind: d.kind, url: isInVault(d.url) ? openSecret(d.url) : unseal(d.url), settings: parse(d.settings, {}), secret, projectId: ACTIVE_PROJECT_ID }, parse(d.message, {}));
  } catch (e) {
    answer = cut(e.message, 160);
    // "This address does not exist" will not change in an hour. "Too many", "not now" and no answer at all may.
    const final = (e.http >= 400 && e.http < 500 && ![408, 425, 429].includes(e.http)) || e.refused || e.status === 400;
    status = final || d.tries >= RETRY_AFTER.length || d.event === 'test' ? 'failed' : 'waiting';
    if (status === 'waiting') next = now + RETRY_AFTER[d.tries];
    lg.warn(`${d.kind} ${d.webhook_id} did not take "${d.event}": ${answer}${next ? ', it will be tried again' : ''}`);
  } finally { working.delete(id); }
  try {
    if (home !== whichDb()) return null;
    db.prepare('UPDATE deliveries SET status = ?, answer = ?, tries = tries + 1, next_at = ?, done_at = ? WHERE id = ?').run(status, answer, next, next ? null : Date.now(), id);
    db.prepare('UPDATE webhooks SET last_status = ?, last_at = ? WHERE id = ?').run(answer, Date.now(), d.webhook_id);
    if (status === 'failed' && d.event !== 'test') {
      notifyOnce({ windowMs: 24 * 60 * MINUTE, kind: 'delivery', severity: 'warn', title: 'A message could not be delivered', body: `${d.kind}: ${answer}`, link: '#governance' });
    }
  } catch { /* the project was closed meanwhile */ }
  return { status, answer };
}

function write(hook, event, message) {
  const { lastInsertRowid } = db.prepare("INSERT INTO deliveries (ts, webhook_id, event, message, status, next_at) VALUES (?, ?, ?, ?, 'waiting', ?)").run(Date.now(), hook.id, event, JSON.stringify(message), Date.now());
  db.prepare('DELETE FROM deliveries WHERE webhook_id = ? AND id <= (SELECT id FROM deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)').run(hook.id, hook.id, KEPT);
  return Number(lastInsertRowid);
}

/** Say something to whoever asked to hear it. `events`: an address that chose two of them is told once. */
export async function dispatchWebhook(events, payload = {}) {
  const names = [].concat(events);
  const hooks = listWebhooks().filter((h) => h.enabled && h.events.some((e) => names.includes(e)));
  await Promise.all(hooks.map(async (h) => {
    const event = names.find((e) => h.events.includes(e));
    await attempt(write(h, event, { ...(await messageFor(event, payload, h.settings.language)), payload }));
  }));
  return hooks.length;
}

/** Send a message of trial, and say how it went. */
export async function tryWebhook(id) {
  const hook = listWebhooks().find((h) => h.id === Number(id));
  if (!hook) throw bad('this address is no longer there', 404);
  return attempt(write(hook, 'test', { ...(await messageFor('test', {}, hook.settings.language)), payload: {} }));
}

export const deliveriesOf = (id, limit = 50) => db.prepare('SELECT * FROM deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT ?').all(Number(id), limit).map((d) => {
  const m = parse(d.message, {});
  return { id: d.id, at: d.ts, event: d.event, title: m.title, status: d.status, tries: d.tries, answer: d.answer, nextAt: d.next_at, doneAt: d.done_at };
});

/** Send again one that failed, or one that is waiting for its turn. */
export async function sendAgain(id) {
  const taken = db.prepare("UPDATE deliveries SET status = 'waiting', tries = 0, next_at = ? WHERE id = ? AND status IN ('failed', 'waiting')").run(Date.now(), Number(id)).changes;
  if (!taken) throw bad('this message has already arrived', 409);
  return attempt(Number(id));
}

export async function retryDue(now = Date.now()) {
  let due = [];
  try { due = db.prepare("SELECT d.id FROM deliveries d JOIN webhooks w ON w.id = d.webhook_id WHERE d.status = 'waiting' AND d.next_at <= ? AND w.enabled = 1 ORDER BY d.id LIMIT 20").all(now); } catch { return 0; /* no project is open */ }
  for (const { id } of due) await attempt(id, now);
  return due.length;
}

/** Subscribe once. Safe to call again: a second subscription would double every message. */
let wired = false;
export function wireWebhooks() {
  if (wired) return false;
  wired = true;
  bus.on('event', (e) => {
    const names = choicesFor(e);
    if (names.length) dispatchWebhook(names, e).catch((err) => lg.warn(`${names[0]} was not sent: ${err.message}`));
  });
  setInterval(() => { retryDue().catch((err) => lg.warn(`trying again failed: ${err.message}`)); }, MINUTE / 2).unref();
  return true;
}

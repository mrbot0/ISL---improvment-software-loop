import crypto from 'node:crypto';
import { bus } from '../bus.js';
import { ACTIVE_PROJECT_ID, TEAM_OF } from '../config.js';
import { parseAddress, post } from '../core/outbound.js';
import { db } from '../db.js';
import { log } from '../logger.js';
import { isSilent } from '../platform/notices.js';
import { audit, getPlatformSetting, getUserPrefs, pdb, setPlatformSetting } from '../platform/platformDb.js';
import { getProject } from '../platform/projects.js';
import { roleFor } from '../platform/rbac.js';
import { seal, unseal } from '../platform/secretBox.js';
import { getUser } from '../platform/users.js';
import { sayIn } from './say.js';

/**
 * NOTIFICATIONS THAT ARRIVE WITH THE PAGE CLOSED.
 *
 * A browser that wants them gives an address at the service of who makes it (Google, Mozilla, Apple, Microsoft) and
 * two keys. ISL sends there a message only that browser can read (RFC 8291) and signs who it is from (RFC 8292). The
 * service in the middle sees that ISL has something to say to that browser, and when: not what. Both standards are
 * done here with `node:crypto`, so there is no library to trust with the keys.
 *
 * It is each person's own choice, one device at a time, and it follows what they asked for in Notifications: the kinds
 * left out and the hours of silence, in the time zone of the device.
 */
const lg = log.for('push');
const MINUTE = 60_000;
const DAY_S = 86_400;
const MOST = 10; // devices of one person
const TRY_AGAIN = [MINUTE, 10 * MINUTE];
/** Who runs a push service. Any other address would let a person make ISL call whatever they like. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /^web\.push\.apple\.com$/];
/** The hosts an administrator opened for webhooks do not count here: whoever is signed in can add a device. The tests put their own service in its place. */
export const pushServices = { accepts: (url) => url.protocol === 'https:' && !url.port && SERVICES.some((s) => s.test(url.hostname)) };
/** Who is sending, for the service that wants to complain: this program, not the person who runs it. */
const CONTACT = 'https://github.com/mrbot0/ISL---improvment-software-loop';

const b64 = (b) => Buffer.from(b).toString('base64url');
const un64 = (s) => Buffer.from(String(s || ''), 'base64url');
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const markOf = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('base64url');

/* ------------------------------- the two standards ------------------------------- */

const curve = () => crypto.createECDH('prime256v1');
const hkdf = (salt, key, info, length) => Buffer.from(crypto.hkdfSync('sha256', key, salt, info, length));

/** RFC 8291: `text` as only the browser with these keys can read it. The last two arguments are for the test. */
export function encrypt(text, { p256dh, auth }, { own = null, salt = crypto.randomBytes(16) } = {}) {
  const theirs = un64(p256dh);
  const mine = curve();
  if (own) mine.setPrivateKey(own); else mine.generateKeys();
  const from = mine.getPublicKey();
  const secret = hkdf(un64(auth), mine.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, from]), 32);
  const key = hkdf(salt, secret, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, secret, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(5);
  size.writeUInt32BE(4096);
  size[4] = from.length;
  return Buffer.concat([salt, size, from, body]);
}

/** RFC 8292: the signature that says the message is from the ISL the browser said yes to. */
export function signed(endpoint, keys, now = Date.now()) {
  const part = (o) => b64(JSON.stringify(o));
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + DAY_S / 2, sub: CONTACT })}`;
  const [x, y] = [un64(keys.public).subarray(1, 33), un64(keys.public).subarray(33)].map(b64);
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x, y, d: keys.private } });
  return `vapid t=${claim}.${b64(crypto.sign('sha256', Buffer.from(claim), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.public}`;
}

/** The keys of this ISL, made the first time. When the private one cannot be read any more, every device has to say yes again. */
function ownKeys() {
  const kept = getPlatformSetting('push.keys', null);
  const secret = kept && unseal(kept.private);
  if (secret) return { public: kept.public, private: secret };
  const pair = curve();
  pair.generateKeys();
  const keys = { public: b64(pair.getPublicKey()), private: b64(Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32)) };
  pdb.exec('DELETE FROM push_devices');
  setPlatformSetting('push.keys', { public: keys.public, private: seal(keys.private) });
  return keys;
}

/* ----------------------------------- the devices ---------------------------------- */

const shown = (r) => ({ id: r.id, mark: r.mark, name: r.name, everything: !!r.everything, createdAt: r.created_at, lastAt: r.last_at, lastAnswer: r.last_answer });
export const pushFor = (user) => ({ key: ownKeys().public, devices: pdb.prepare('SELECT * FROM push_devices WHERE user_id = ? ORDER BY id').all(user.id).map(shown) });

const zone = (z) => { try { return new Intl.DateTimeFormat('en', { timeZone: z }).resolvedOptions().timeZone; } catch { return null; } };

export function addDevice(user, { endpoint, keys, name, everything = false, timeZone } = {}) {
  const url = parseAddress(endpoint);
  if (!pushServices.accepts(url)) throw bad('This is not the address of a service that delivers notifications.');
  if (url.href.length > 2000 || un64(keys?.p256dh).length !== 65 || un64(keys?.auth).length !== 16) throw bad('The browser did not give the keys that are needed.');
  try { curve().setPrivateKey(Buffer.alloc(32, 1)); encrypt('', keys); } catch { throw bad('The browser did not give the keys that are needed.'); }
  ownKeys();
  const mark = markOf(endpoint);
  const mine = pdb.prepare('SELECT COUNT(*) AS n FROM push_devices WHERE user_id = ? AND mark <> ?').get(user.id, mark).n;
  if (mine >= MOST) throw bad(`At most ${MOST} devices. Remove one you no longer use.`, 409);
  // The same browser with another person signed in: from now on it is theirs.
  pdb.prepare(`INSERT INTO push_devices (user_id, mark, address, name, everything, time_zone, created_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(mark) DO UPDATE SET user_id = excluded.user_id, address = excluded.address, name = excluded.name, everything = excluded.everything, time_zone = excluded.time_zone`)
    .run(user.id, mark, seal(JSON.stringify({ endpoint, p256dh: keys.p256dh, auth: keys.auth })), String(name || '').trim().slice(0, 60) || 'Browser', +!!everything, zone(timeZone), Date.now());
  audit('push.device_added', { actor: user.email, target: user.email, detail: { name: String(name || '').slice(0, 60), service: url.hostname } });
  return shown(pdb.prepare('SELECT * FROM push_devices WHERE mark = ?').get(mark));
}

const own = (user, id) => pdb.prepare('SELECT * FROM push_devices WHERE id = ? AND user_id = ?').get(Number(id), user.id) ?? (() => { throw bad('this device is no longer there', 404); })();
export function changeDevice(user, id, { everything }) {
  pdb.prepare('UPDATE push_devices SET everything = ? WHERE id = ?').run(+!!everything, own(user, id).id);
  return shown(own(user, id));
}
export function removeDevice(user, id) {
  const { name } = own(user, id);
  pdb.prepare('DELETE FROM push_devices WHERE id = ?').run(Number(id));
  audit('push.device_removed', { actor: user.email, target: user.email, detail: { name } });
}

/* ------------------------------------ sending ------------------------------------- */

const cut = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));
const loud = (severity) => ['warn', 'warning', 'error', 'critical'].includes(severity);
/** `iteration:206` and `#governance` as addresses of the dashboard. */
const placeOf = (link) => { const [tab, id] = String(link || '').replace(/^#?\/?/, '').split(':'); return !tab ? 'notifications' : tab === 'iteration' ? `iterations${/^\d+$/.test(id || '') ? `/${id}` : ''}` : tab; };

/** @returns {Promise<string>} what the service answered. A browser that said no is forgotten. */
async function deliver(device, message, { urgent = false, tries = 0, wait = TRY_AGAIN } = {}) {
  const at = JSON.parse(unseal(device.address) || 'null');
  if (!at || !pushServices.accepts(new URL(at.endpoint))) { pdb.prepare('DELETE FROM push_devices WHERE id = ?').run(device.id); return 'the address could not be read any more'; }
  let answer; let again = false;
  try {
    const { status } = await post(at.endpoint, {
      headers: {
        Authorization: signed(at.endpoint, ownKeys()), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        TTL: String(DAY_S), Urgency: urgent ? 'high' : 'normal', Topic: markOf(message.tag).slice(0, 32), // a newer one about the same thing takes its place
      },
      body: encrypt(JSON.stringify(message), at),
    });
    if (status === 404 || status === 410) { pdb.prepare('DELETE FROM push_devices WHERE id = ?').run(device.id); return 'the browser does not want them any more'; }
    answer = status < 300 ? 'sent' : `HTTP ${status}`;
    again = status === 429 || status >= 500;
  } catch (e) { answer = cut(e.message, 160); again = !e.refused; }
  pdb.prepare('UPDATE push_devices SET last_at = ?, last_answer = ? WHERE id = ?').run(Date.now(), answer, device.id);
  if (again && tries < wait.length) setTimeout(() => { deliver(device, message, { urgent, tries: tries + 1, wait }).catch(() => {}); }, wait[tries]).unref();
  else if (answer !== 'sent') lg.warn(`a notification did not reach a device: ${answer}`);
  return answer;
}

/** Who has to be told about this, on which devices. */
export function devicesFor({ kind, severity, forUser = null }, { projectId = ACTIVE_PROJECT_ID, now = new Date() } = {}) {
  const people = new Map();
  const personOf = (id) => { if (!people.has(id)) { const u = getUser(id); people.set(id, u && u.status === 'active' && roleFor(projectId, u) ? { ...u, quiet: getUserPrefs(id).quiet, zone: getUserPrefs(id).zone } : null); } return people.get(id); };
  return pdb.prepare('SELECT * FROM push_devices').all().filter((d) => {
    if (forUser && d.user_id !== forUser) return false;
    const who = personOf(d.user_id);
    return who && (d.everything || forUser || loud(severity)) && !(who.quiet?.kinds || []).includes(kind) && !isSilent(who.quiet, now, who.zone || d.time_zone);
  });
}

async function write(device, { title, body, link, severity }, options) {
  const say = await sayIn(getUserPrefs(device.user_id).locale);
  const project = getProject(ACTIVE_PROJECT_ID)?.name;
  return deliver(device, { title: cut(say(title), 120), body: cut([body && say(body), project].filter(Boolean).join('\n'), 400), link: `/${TEAM_OF ? `?project=${TEAM_OF}` : ''}#/${placeOf(link)}`, tag: `${ACTIVE_PROJECT_ID}: ${title}` }, { urgent: loud(severity), ...options });
}

/** What is for one person goes round without its words: the pages of everybody hear what happens. They are read again here. */
const noticeOf = (e) => { const n = db.prepare('SELECT title, body FROM notifications WHERE id = ?').get(e.noticeId); return { ...e, title: n?.title ?? '', body: n?.body ?? null }; };

/** Tells everybody who asked to be told. @returns {Promise<number>} to how many devices */
export async function pushNotice(notice, options) {
  const to = devicesFor(notice);
  await Promise.all(to.map((d) => write(d, notice, options)));
  return to.length;
}

export const tryDevice = async (user, id) => write(own(user, id), { title: 'This is a test from ISL', body: 'If you can read this, the notifications work.', link: 'notifications', severity: 'info' }, { wait: [] });

let wired = false;
export function wirePush() {
  if (wired) return false;
  wired = true;
  bus.on('notice.added', (e) => { pushNotice(e.forUser ? noticeOf(e) : e).catch((err) => lg.warn(`a notification was not sent: ${err.message}`)); });
  return true;
}

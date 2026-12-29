import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';

/**
 * WHAT ISL NEEDS OF POSTGRESQL, and nothing more: one connection, one question at a time, text, numbers and bytes.
 *
 * The questions are a handful, all written in `store.js`, and none comes from a person. Values always travel beside the
 * question, never inside it.
 */

const bad = (message, more) => Object.assign(new Error(message), more);
/** The network, or a server that is starting: worth asking again. */
const later = (message) => bad(message, { later: true });
const LOCAL = new Set(['localhost', '127.0.0.1', '::1']);

/** `postgres://user:password@host:5432/database?sslmode=verify-full&sslrootcert=/path/ca.pem` */
export function readAddress(text) {
  let url;
  try { url = new URL(text); } catch { throw bad('ISL_POSTGRES is not an address: write it like postgres://isl:password@db.example.com/isl'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) throw bad('ISL_POSTGRES is not an address: write it like postgres://isl:password@db.example.com/isl');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const mode = url.searchParams.get('sslmode') ?? (LOCAL.has(host) ? 'disable' : 'verify-full');
  if (!['verify-full', 'disable'].includes(mode)) throw bad('sslmode is verify-full, or disable on a network where nobody else listens');
  const user = decodeURIComponent(url.username) || 'postgres';
  return { host, port: Number(url.port) || 5432, user, password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.slice(1)) || user, secure: mode !== 'disable', ca: url.searchParams.get('sslrootcert') };
}

/* ------------------------------------ signing in ------------------------------------ */

const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest();
const sha256 = (what) => crypto.createHash('sha256').update(what).digest();
const xor = (a, b) => Buffer.from(a.map((x, i) => x ^ b[i]));

/** SCRAM-SHA-256 (RFC 7677): the password never travels, and the server proves that it knows it too. */
export function scram(password, nonce = crypto.randomBytes(18).toString('base64')) {
  const first = `n=,r=${nonce}`;
  let proves = null;
  return {
    first: `n,,${first}`,
    answer(said) {
      const { r, s, i } = Object.fromEntries(said.split(',').map((x) => [x[0], x.slice(2)]));
      const rounds = Number(i);
      if (!r?.startsWith(nonce) || r === nonce || !s || !(rounds >= 4096 && rounds <= 10_000_000)) throw bad('PostgreSQL did not answer the sign-in as it should');
      const salted = crypto.pbkdf2Sync(password.normalize('NFKC'), Buffer.from(s, 'base64'), rounds, 32, 'sha256');
      const key = hmac(salted, 'Client Key');
      const last = `c=biws,r=${r}`;
      const all = `${first},${said},${last}`;
      proves = hmac(hmac(salted, 'Server Key'), all);
      return `${last},p=${xor(key, hmac(sha256(key), all)).toString('base64')}`;
    },
    check(said) {
      const v = Buffer.from(/^v=([^,]+)/.exec(said)?.[1] ?? '', 'base64');
      if (!proves || v.length !== proves.length || !crypto.timingSafeEqual(v, proves)) throw bad('Whoever answered is not the PostgreSQL that knows this password');
      proves = null;
    },
    /** It was asked for the password and never proved that it knows it. */
    get halfway() { return proves !== null; },
  };
}

/* ------------------------------------ messages ------------------------------------ */

const text = (s) => Buffer.from(`${s}\0`);
const int32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const int16 = (n) => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const message = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from(type), int32(body.length + 4), body]); };

const inArray = (x) => `"${String(x).replace(/["\\]/g, '\\$&')}"`;
/** Bytes go as they are; the rest as text, that PostgreSQL reads according to where it goes. */
function value(v) {
  if (v === null || v === undefined) return [0, null];
  if (Buffer.isBuffer(v)) return [1, v];
  return [0, Buffer.from(Array.isArray(v) ? `{${v.map(inArray).join(',')}}` : String(v))];
}
function question(sql, values) {
  const given = values.map(value);
  return Buffer.concat([
    message('P', text(''), text(sql), int16(0)),
    message('B', text(''), text(''), int16(given.length), ...given.map(([how]) => int16(how)), int16(given.length), ...given.flatMap(([, b]) => (b ? [int32(b.length), b] : [int32(-1)])), int16(1), int16(1)),
    message('D', Buffer.from('P'), text('')), message('E', text(''), int32(0)), message('S'),
  ]);
}

/** What the columns of `store.js` are. Another kind has to be turned into one of these in the question. */
const KINDS = {
  16: (b) => b[0] === 1, 17: (b) => Buffer.from(b), 20: (b) => Number(b.readBigInt64BE()), 23: (b) => b.readInt32BE(),
  25: (b) => b.toString(), 701: (b) => b.readDoubleBE(), 1043: (b) => b.toString(),
};
function columns(b) {
  const list = [];
  for (let n = b.readInt16BE(0), at = 2; n > 0; n--) {
    const end = b.indexOf(0, at);
    list.push({ name: b.toString('utf8', at, end), kind: b.readInt32BE(end + 7) });
    at = end + 19;
  }
  return list;
}
function row(b, cols) {
  const it = {};
  let at = 2;
  for (const { name, kind } of cols) {
    const size = b.readInt32BE(at); at += 4;
    if (size < 0) { it[name] = null; continue; }
    if (!KINDS[kind]) throw bad(`the column ${name} is of a kind ISL does not read (${kind})`);
    it[name] = KINDS[kind](b.subarray(at, at + size)); at += size;
  }
  return it;
}
function problem(b) {
  const f = {};
  for (let at = 0; b[at];) { const end = b.indexOf(0, at + 1); f[String.fromCharCode(b[at])] = b.toString('utf8', at + 1, end); at = end + 1; }
  // Starting, stopping, too many connections, a connection that was cut: the next time may be the good one.
  return bad(`PostgreSQL: ${f.M}`, { code: f.C, later: /^(57P|53|08|40)/.test(f.C ?? '') });
}

/* ------------------------------------ the connection ------------------------------------ */

function socketTo({ host, port, secure, ca }, ms) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    const no = (err) => { socket.destroy(); reject(err.later === undefined ? later(`PostgreSQL does not answer (${err.code ?? err.message})`) : err); };
    socket.setTimeout(ms, () => no(later('PostgreSQL does not answer (time is up)')));
    socket.once('error', no);
    const ready = (s) => { s.setTimeout(0); s.off('error', no); resolve(s); };
    socket.once('connect', () => {
      socket.setNoDelay(true); socket.setKeepAlive(true, 10_000);
      if (!secure) return ready(socket);
      socket.write(Buffer.concat([int32(8), int32(80877103)]));
      return socket.once('data', (b) => {
        // One letter and nothing else: what came with it would be believed as if it had been encrypted.
        if (b.length !== 1 || b[0] !== 0x53) return no(bad('This PostgreSQL does not encrypt the connection: turn it on there, or write sslmode=disable if nobody else is on that network', { later: false }));
        let trusted;
        try { trusted = ca ? fs.readFileSync(ca) : undefined; } catch (err) { return no(bad(`sslrootcert cannot be read: ${err.message}`, { later: false })); }
        const safe = tls.connect({ socket, host, servername: net.isIP(host) ? '' : host, ca: trusted, minVersion: 'TLSv1.2' });
        safe.once('error', (err) => no(/^(ERR_TLS|CERT|SELF|DEPTH|UNABLE)/.test(err.code ?? '') ? bad(`The certificate of PostgreSQL is not good: ${err.message}`, { later: false }) : err));
        return safe.once('secureConnect', () => { socket.setTimeout(0); ready(safe); });
      });
    });
  });
}

/**
 * @param {ReturnType<typeof readAddress>} to
 * @returns {Promise<{ask: (sql: string, values?: Array, ms?: number) => Promise<Array<object>>, close: () => void, readonly closed: boolean}>}
 */
export async function connect(to, { waitMs = 8000 } = {}) {
  const socket = await socketTo(to, waitMs);
  let hears = null; // who is listening: signing in first, then the question that was asked
  let over = null;
  const end = (err) => { if (over) return; over = err; socket.destroy(); hears?.no(err); };
  socket.on('error', (err) => end(later(`PostgreSQL does not answer (${err.code ?? err.message})`)));
  socket.on('close', () => end(later('PostgreSQL closed the connection')));

  let parts = []; let have = 0; let need = 5;
  socket.on('data', (chunk) => {
    parts.push(chunk); have += chunk.length;
    if (have < need) return;
    let all = parts.length > 1 ? Buffer.concat(parts) : parts[0];
    try {
      while (all.length >= 5 && all.length > all.readInt32BE(1)) {
        const size = all.readInt32BE(1) + 1;
        if (size < 5) throw bad('PostgreSQL does not speak as it should');
        hears?.on(String.fromCharCode(all[0]), all.subarray(5, size));
        all = all.subarray(size);
      }
    } catch (err) { end(err); return; }
    parts = [all]; have = all.length; need = all.length >= 5 ? all.readInt32BE(1) + 1 : 5;
  });

  const listen = (ms, start, on) => new Promise((yes, reject) => {
    if (over) { reject(over); return; }
    const timer = setTimeout(() => end(later('PostgreSQL does not answer (time is up)')), ms);
    const done = (fn) => (x) => { clearTimeout(timer); hears = null; fn(x); };
    const ok = done(yes); const no = done(reject);
    hears = { on: (type, body) => on(type, body, ok, no), no };
    start();
  });

  const shake = scram(to.password);
  await listen(waitMs, () => {
    const about = Buffer.concat([int32(196608), text('user'), text(to.user), text('database'), text(to.database), text('application_name'), text('ISL'), text('client_encoding'), text('UTF8'), Buffer.from([0])]);
    socket.write(Buffer.concat([int32(about.length + 4), about]));
  }, (type, b, ok, no) => {
    if (type === 'E') { end(problem(b)); return; }
    if (type === 'Z') { if (shake.halfway) no(bad('Whoever answered is not the PostgreSQL that knows this password')); else ok(); return; }
    if (type !== 'R') return;
    const how = b.readInt32BE(0);
    if (how === 0) return;
    if (how === 10 && b.toString('utf8', 4).split('\0').includes('SCRAM-SHA-256')) socket.write(message('p', text('SCRAM-SHA-256'), int32(Buffer.byteLength(shake.first)), Buffer.from(shake.first)));
    else if (how === 11) socket.write(message('p', Buffer.from(shake.answer(b.toString('utf8', 4)))));
    else if (how === 12) shake.check(b.toString('utf8', 4));
    else if (how === 3 && to.secure) socket.write(message('p', text(to.password))); // as it is, and only where nobody else can read it
    else no(bad('This PostgreSQL asks for the password in a way ISL does not use: turn on scram-sha-256 there'));
  }).catch((err) => { end(err); throw err; });

  let turn = Promise.resolve();
  const ask = (sql, values = [], ms = 30_000) => {
    const mine = turn.then(() => {
      let cols = []; let failed = null; const rows = [];
      return listen(ms, () => socket.write(question(sql, values)), (type, b, ok, no) => {
        if (type === 'T') cols = columns(b);
        else if (type === 'D') rows.push(row(b, cols));
        else if (type === 'E') failed = problem(b);
        else if (type === 'Z') (failed ? no(failed) : ok(rows));
      });
    });
    turn = mine.catch(() => {});
    return mine;
  };
  /** Whoever is waiting for an answer is told: it will not come, and they would wait for ever. */
  const close = () => {
    if (over) return;
    over = later('the connection was closed');
    hears?.no(over);
    socket.end(message('X'));
    setTimeout(() => socket.destroy(), 2000).unref();
  };
  return { ask, close, get closed() { return !!over; } };
}

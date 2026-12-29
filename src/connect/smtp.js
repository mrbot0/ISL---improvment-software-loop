import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { lookupOfOurs, refuseNever } from '../core/outbound.js';

/**
 * SENDING AN EMAIL, through the server that an administrator names.
 *
 *   tls        encrypted from the first byte (port 465).
 *   starttls   it asks to encrypt before saying anything else (port 587). A server that cannot is refused, not used in clear.
 *   none       in clear, for a server of this network. A password is never sent this way.
 */
const TIMEOUT_MS = 15_000;
const EOL = '\r\n';
const oneLine = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();
const encoded = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`);
/** Before an address, a name with a comma or a dot in it would be read as something else. */
const called = (s) => (/^[\w ]+$/.test(s) ? s : /^[\x20-\x7e]*$/.test(s) ? `"${s.replace(/["\\]/g, '\\$&')}"` : encoded(s));
const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+$/;
export const isAddress = (s) => ADDRESS.test(String(s || ''));

/** The message as it travels. Everything a person wrote is encoded, so nothing of it can be taken for a header. */
export function compose({ from, name = 'ISL', to, subject, text, date = new Date() }) {
  const body = Buffer.from(String(text).replace(/\r?\n/g, EOL), 'utf8').toString('base64').replace(/.{76}/g, `$&${EOL}`);
  return [
    `From: ${called(oneLine(name))} <${oneLine(from)}>`, `To: ${to.map(oneLine).join(', ')}`, `Subject: ${encoded(oneLine(subject).slice(0, 200))}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@${oneLine(from).split('@')[1]}>`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', 'Auto-Submitted: auto-generated', '', body,
  ].join(EOL);
}

/** One line of commands at a time, one answer for each. */
function talk(socket) {
  let pending = '';
  let waiting = null;
  let ended = null;
  const settle = () => {
    const lines = pending.split(EOL);
    const last = lines.findIndex((l) => /^\d{3}(?: |$)/.test(l));
    if (!waiting || last < 0) { if (waiting && ended) { const w = waiting; waiting = null; w.reject(ended); } return; }
    const said = lines.slice(0, last + 1);
    pending = lines.slice(last + 1).join(EOL);
    const w = waiting;
    waiting = null;
    w.resolve({ code: Number(said.at(-1).slice(0, 3)), lines: said.map((l) => l.slice(4)) });
  };
  const over = (err) => { ended ??= err; settle(); };
  const onData = (d) => { pending += d.toString('utf8'); if (pending.length > 100_000) socket.destroy(new Error('the server answers too much')); else settle(); };
  socket.on('data', onData);
  socket.on('error', over);
  socket.on('close', () => over(new Error('the server closed the connection')));
  const answer = () => new Promise((resolve, reject) => { waiting = { resolve, reject }; settle(); });
  return {
    async say(line, wanted) {
      if (line !== null) socket.write(line + EOL);
      const a = await answer();
      if (!wanted.includes(a.code)) throw Object.assign(new Error(`the mail server answered ${a.code}: ${a.lines.at(-1).slice(0, 160)}`), { code: a.code });
      return a;
    },
    leave() { socket.removeListener('data', onData); if (pending) throw new Error('the server sent something before the encryption started'); },
  };
}

const connected = (socket, event) => new Promise((resolve, reject) => {
  socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('no answer in time')));
  socket.once(event, resolve);
  socket.once('error', reject);
});

/** @returns {Promise<void>} when the server has taken the message */
export async function sendMail({ host, port, security = 'starttls', user = '', password = '', from, name, trust }, { to, subject, text }) {
  const list = (Array.isArray(to) ? to : [to]).map(oneLine).filter(Boolean);
  if (!host || !isAddress(from)) throw Object.assign(new Error('the mail server is not set up'), { status: 409 });
  if (!list.length || !list.every(isAddress)) throw Object.assign(new Error('this is not an email address'), { status: 400 });
  if (security === 'none' && password) throw Object.assign(new Error('a password is never sent without encryption: choose TLS or STARTTLS'), { status: 400 });
  refuseNever(host);
  const where = { host, port: Number(port) || (security === 'tls' ? 465 : 587), lookup: lookupOfOurs(host) };
  const secure = { servername: net.isIP(host) ? undefined : host, ca: trust };
  let socket = security === 'tls' ? tls.connect({ ...where, ...secure }) : net.connect(where);
  try {
    await connected(socket, security === 'tls' ? 'secureConnect' : 'connect');
    let line = talk(socket);
    await line.say(null, [220]);
    const me = '[127.0.0.1]'; // the name of this machine is nobody's business
    let can = (await line.say(`EHLO ${me}`, [250])).lines;
    if (security === 'starttls') {
      if (!can.some((l) => /^STARTTLS\b/i.test(l))) throw new Error('this server cannot encrypt the connection');
      await line.say('STARTTLS', [220]);
      line.leave(); // whatever arrived in clear must not be read as if it were encrypted
      socket = tls.connect({ socket, ...secure });
      await connected(socket, 'secureConnect');
      line = talk(socket);
      can = (await line.say(`EHLO ${me}`, [250])).lines;
    }
    if (user) {
      const ways = can.find((l) => /^AUTH[ =]/i.test(l)) || '';
      if (/\bLOGIN\b/i.test(ways) && !/\bPLAIN\b/i.test(ways)) {
        await line.say('AUTH LOGIN', [334]);
        await line.say(Buffer.from(user).toString('base64'), [334]);
        await line.say(Buffer.from(password).toString('base64'), [235]);
      } else await line.say(`AUTH PLAIN ${Buffer.from(`\0${user}\0${password}`).toString('base64')}`, [235]);
    }
    await line.say(`MAIL FROM:<${from}>`, [250]);
    for (const one of list) await line.say(`RCPT TO:<${one}>`, [250, 251]);
    await line.say('DATA', [354]);
    await line.say(`${compose({ from, name, to: list, subject, text }).replace(/^\./gm, '..')}${EOL}.`, [250]);
    await line.say('QUIT', [221]).catch(() => {}); // it has been taken already
  } finally { socket.destroy(); }
}

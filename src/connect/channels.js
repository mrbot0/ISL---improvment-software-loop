import crypto from 'node:crypto';
import { post } from '../core/outbound.js';
import { redactText } from '../core/egress.js';
import { appendEgress, audit, getPlatformSetting, setPlatformSetting } from '../platform/platformDb.js';
import { nameOfHere } from '../platform/look.js';
import { openSecret, referenceIn, seal } from '../platform/secretBox.js';
import { isAddress, sendMail } from './smtp.js';
import { ofField } from '../core/ofField.js';

/**
 * THE PLACES A MESSAGE CAN GO TO, and how each of them wants it written.
 *
 * A build server wants the facts and works them out; a person wants a sentence. So `webhook` receives the event as it
 * is, signed, and the others receive a title and a few lines in the language somebody chose for them.
 */
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const plain = ({ title, lines = [] }) => [title, ...lines].filter(Boolean).join('\n');
const json = { 'content-type': 'application/json' };

export const KINDS = Object.freeze({
  webhook: {
    write: (m) => ({ headers: { ...json, 'x-isl-event': m.event }, body: JSON.stringify({ event: m.event, at: m.at, title: m.title, payload: m.payload ?? {} }) }),
  },
  slack: {
    // `<`, `>` and `&` have a meaning of their own there: written by an agent, they could make a link that says something else.
    write: (m) => { const t = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); return { headers: json, body: JSON.stringify({ text: [`*${t(m.title)}*`, ...m.lines.map(t)].join('\n'), unfurl_links: false }) }; },
  },
  teams: {
    // A card reads Markdown: a title written by an agent could otherwise become a link that says something else.
    write: ({ title, lines }, _settings, t = (s) => s.replace(/[\\`*_[\]()]/g, '\\$&')) => ({
      headers: json,
      body: JSON.stringify({ type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
        body: [{ type: 'TextBlock', text: t(title), weight: 'Bolder', wrap: true }, ...lines.map((l) => ({ type: 'TextBlock', text: t(l), wrap: true, spacing: 'Small' }))],
      } }] }),
    }),
  },
  telegram: {
    write: (m, { chat }) => ({ headers: json, body: JSON.stringify({ chat_id: chat, text: plain(m).slice(0, 4000), link_preview_options: { is_disabled: true } }) }),
  },
  email: {},
});

/** What a person types, made into an address to call and what else is needed. The address is a secret: it is kept encrypted. */
export function placeOf(kind, { url = '', token = '', chat = '', to = '' } = {}) {
  if (!Object.hasOwn(KINDS, kind)) throw bad('unknown kind of address');
  if (kind === 'telegram') {
    if (!/^\d{5,}:[\w-]{20,}$/.test(token.trim())) throw ofField('token', bad('This is not the key of a Telegram bot: it looks like 123456789:ABC…'));
    if (!/^(-?\d{3,}|@\w{4,})$/.test(String(chat).trim())) throw ofField('chat', bad('Write the chat as a number, or as @name for a public channel'));
    return { url: `https://api.telegram.org/bot${token.trim()}/sendMessage`, settings: { chat: String(chat).trim() } };
  }
  if (kind === 'email') {
    const list = [...new Set((Array.isArray(to) ? to : String(to).split(/[\s,;]+/)).map((a) => a.trim()).filter(Boolean))];
    if (!list.length || list.length > 20 || !list.every(isAddress)) throw ofField('to', bad('Write from one to twenty email addresses'));
    return { url: `mailto:${list.join(',')}`, settings: {} };
  }
  return { url: String(url).trim(), settings: {} };
}

/** Said to who may not read the address: where it goes, not how to write there. */
export function shortAddress(kind, url) {
  if (!url) return null;
  if (kind === 'email') { const list = url.slice('mailto:'.length).split(','); return list.map((a) => `${a[0]}…@${a.split('@')[1]}`).join(', '); }
  if (kind === 'telegram') return 'api.telegram.org';
  return url.replace(/^(https?:\/\/)(?:[^/@]*@)?([^/?#]+).*$/i, '$1$2/…');
}

/* ------------------------------- the mail server ---------------------------- */

const MAIL = 'mail.server';
export function mailServer() {
  const { password, ...m } = getPlatformSetting(MAIL, null) || {};
  return { host: '', port: 587, security: 'starttls', user: '', from: '', ...m, hasPassword: !!password, passwordInVault: referenceIn(password) };
}
export function setMailServer(patch = {}, actor = 'system') {
  const { password: kept, ...before } = getPlatformSetting(MAIL, null) || {};
  const next = { host: '', port: 587, security: 'starttls', user: '', from: '', ...before };
  for (const k of ['host', 'user', 'from']) if (patch[k] !== undefined) next[k] = String(patch[k]).trim().slice(0, 200);
  if (patch.port !== undefined) next.port = Number(patch.port);
  if (patch.security !== undefined) next.security = patch.security;
  if (next.host && !/^(?:\[[\da-f:.]+\]|[a-z\d](?:[a-z\d.-]*[a-z\d])?)$/i.test(next.host)) throw ofField('host', bad('This is not the name of a mail server'));
  if (!Number.isInteger(next.port) || next.port < 1 || next.port > 65_535) throw ofField('port', bad('The port is a number from 1 to 65535'));
  if (!['tls', 'starttls', 'none'].includes(next.security)) throw bad('unknown kind of encryption');
  if (next.host && !isAddress(next.from)) throw ofField('from', bad('Write the address the messages are sent from'));
  // Another server, or another user, must not receive the password of the one before.
  const moved = next.host !== before.host || next.user !== before.user || next.port !== before.port;
  const password = patch.password ? seal(String(patch.password)) : moved || patch.password === '' ? null : kept;
  if (next.security === 'none' && password) throw ofField('security', bad('a password is never sent without encryption: choose TLS or STARTTLS'));
  setPlatformSetting(MAIL, { ...next, password });
  audit('mail.server_changed', { actor, detail: { ...next, password: password ? 'set' : 'none' } });
  return mailServer();
}
const mailWith = () => { const m = getPlatformSetting(MAIL, null) || {}; return { ...m, password: m.password ? openSecret(m.password) : '' }; };

/* ----------------------------------- sending -------------------------------- */

const clean = (v) => (typeof v === 'string' ? redactText(v).text : Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v);
export const LOST_KEY = 'it was encrypted with another key: remove it and add it again';

/**
 * Send one message. A secret found in it is taken out before, and that it left is written in the record of what goes out.
 * @returns {Promise<string>} what the other side answered, in a word
 */
export async function send({ kind, url, settings = {}, secret = null, projectId = null }, message) {
  if (!url) throw new Error(LOST_KEY);
  const m = clean(message);
  // Written down whatever the answer is: a message that was refused at the other end has left all the same.
  const record = (host, bytes, err = null) => appendEgress({
    purpose: 'notify', provider: kind, host, destination: 'remote', decision: err?.refused ? 'deny' : 'allow', reason: err ? String(err.message).slice(0, 200) : null,
    bytes: err?.refused ? 0 : bytes, parts: 1, projectId, payloadSha: crypto.createHash('sha256').update(JSON.stringify(m)).digest('hex'),
  });
  if (kind === 'email') {
    const server = mailWith();
    const text = `${plain(m)}\n`;
    const mail = { to: url.slice('mailto:'.length).split(','), subject: m.project ? `[${m.project}] ${m.title}` : m.title, text };
    await sendMail({ ...server, name: nameOfHere() }, mail).catch((err) => { record(server.host || '', Buffer.byteLength(text), err); throw err; });
    record(server.host || '', Buffer.byteLength(text));
    return 'taken by the mail server';
  }
  const { headers, body } = KINDS[kind].write(m, settings);
  if (secret) headers['x-isl-signature'] = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
  const { host } = new URL(url);
  const { status } = await post(url, { headers, body }).catch((err) => { record(host, Buffer.byteLength(body), err); throw err; });
  const failed = status < 200 || status > 299 ? Object.assign(new Error(`HTTP ${status}`), { http: status }) : null;
  record(host, Buffer.byteLength(body), failed);
  if (failed) throw failed;
  return `HTTP ${status}`;
}

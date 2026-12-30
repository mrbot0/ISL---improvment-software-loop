import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { db, openProjectDb } from '../src/db.js';
import { notify } from '../src/db_iteration.js';
import { redactText } from '../src/core/egress.js';
import { setInsideHosts } from '../src/core/outbound.js';
import { compose, sendMail } from '../src/connect/smtp.js';
import { mailServer, placeOf, send, setMailServer, shortAddress } from '../src/connect/channels.js';
import { digestMessage, digestSending, lastMoment, sendDigestIfDue, setDigestSending } from '../src/connect/digestSender.js';
import { sayIn } from '../src/connect/say.js';
import { RETRY_AFTER, addWebhook, changeWebhook, deliveriesOf, dispatchWebhook, listWebhooks, removeWebhook, retryDue, sendAgain, tryWebhook, webhooksFor, wireWebhooks } from '../src/connect/webhooks.js';
import { pdb } from '../src/platform/platformDb.js';
import { startFakeMail, textOf } from './helpers/fakeMail.js';
import { tempDir } from './tempDir.js';

openProjectDb(path.join(tempDir('connect'), 'project.db'));

const listen = async (t, answer = () => 200) => {
  const seen = [];
  const server = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { seen.push({ url: req.url, headers: req.headers, body: JSON.parse(b) }); res.statusCode = answer(seen.length); res.end(); }); });
  await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); });
  const host = `127.0.0.1:${server.address().port}`;
  setInsideHosts([host]);
  t.after(() => { server.close(); for (const h of listWebhooks()) removeWebhook(h.id); });
  return { seen, url: `http://${host}/hook/very-secret` };
};
const row = (id) => db.prepare('SELECT * FROM deliveries WHERE webhook_id = ? ORDER BY id DESC').get(id);

test('a message that does not arrive is tried again, later and later, and then given up', async (t) => {
  let up = false;
  const s = await listen(t, () => (up ? 200 : 503));
  const { id } = await addWebhook({ url: s.url, events: ['promotion'] });
  await dispatchWebhook('promotion', { branch: 'main' });
  assert.deepEqual([row(id).status, row(id).tries, row(id).answer], ['waiting', 1, 'HTTP 503']);
  assert.equal(await retryDue(), 0, 'not before its time');
  const t0 = row(id).next_at;
  assert.equal(await retryDue(t0), 1);
  assert.equal(row(id).next_at, t0 + RETRY_AFTER[1], 'the second wait is longer');
  up = true;
  await retryDue(row(id).next_at);
  assert.deepEqual([row(id).status, row(id).tries, row(id).next_at], ['sent', 3, null]);
  up = false;
  await dispatchWebhook('promotion', {});
  while (row(id).status === 'waiting') await retryDue(row(id).next_at);
  assert.deepEqual([row(id).status, row(id).tries], ['failed', RETRY_AFTER.length + 1]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'delivery'").get().n, 1, 'and a person is told');
  up = true;
  assert.equal((await sendAgain(row(id).id)).status, 'sent');
  await assert.rejects(sendAgain(row(id).id), { status: 409 });
});

test('an address that does not exist is not asked again', async (t) => {
  const s = await listen(t, (n) => (n === 1 ? 404 : 429));
  const { id } = await addWebhook({ url: s.url, events: ['promotion'] });
  await dispatchWebhook('promotion', {});
  assert.equal(row(id).status, 'failed');
  await dispatchWebhook('promotion', {});
  assert.equal(row(id).status, 'waiting', '"too many" is a reason to wait');
});

test('an address is switched off, corrected, tried, and taken away with a way back', async (t) => {
  const s = await listen(t);
  const { id } = await addWebhook({ url: s.url, events: ['promotion'], name: 'Build server', secret: 'k' });
  await changeWebhook(id, { enabled: false });
  assert.equal(await dispatchWebhook('promotion', {}), 0);
  await changeWebhook(id, { enabled: true, events: ['cve.critical', 'invented'], name: 'CI' });
  assert.deepEqual(listWebhooks().map((h) => [h.name, h.events, h.hasSecret, h.url]), [['CI', ['cve.critical'], true, s.url]], 'what was not named stays');
  await changeWebhook(id, { secret: null });
  assert.equal(listWebhooks()[0].hasSecret, false);
  assert.equal((await tryWebhook(id)).status, 'sent');
  assert.equal(s.seen[0].body.event, 'test');
  assert.equal(webhooksFor({ writer: false })[0].url.includes('very-secret'), false);
  const { deleted, putBack } = removeWebhook(id);
  assert.deepEqual([deleted, listWebhooks().length, deliveriesOf(id).length], [1, 0, 0]);
  putBack();
  assert.deepEqual([listWebhooks()[0].name, deliveriesOf(id).length], ['CI', 1]);
  await assert.rejects(changeWebhook(999, {}), { status: 404 });
  await assert.rejects(changeWebhook(id, { url: 'http://192.168.1.1/' }), /inside this network/);
});

test('each place receives the message the way it reads it', async (t) => {
  const s = await listen(t);
  const m = { event: 'warning', at: 1, title: 'Shop · <b>Bad</b> & worse', lines: ['key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD'], payload: { note: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD' } };
  const before = pdb.prepare('SELECT COUNT(*) AS n FROM egress_ledger').get().n;
  await send({ kind: 'slack', url: s.url }, m);
  await send({ kind: 'teams', url: s.url }, m);
  await send({ kind: 'telegram', url: s.url, settings: { chat: '-1001' } }, m);
  await send({ kind: 'webhook', url: s.url, secret: 'k' }, m);
  const [slack, teams, telegram, hook] = s.seen.map((r) => r.body);
  assert.match(slack.text, /^\*Shop · &lt;b&gt;Bad&lt;\/b&gt; &amp; worse\*/);
  assert.equal(teams.attachments[0].content.body[0].text, m.title);
  assert.deepEqual([telegram.chat_id, telegram.text.startsWith('Shop')], ['-1001', true]);
  assert.equal(hook.event, 'warning');
  assert.match(s.seen[3].headers['x-isl-signature'], /^sha256=[\da-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(s.seen), /sk-ant-api03/, 'a secret never leaves');
  assert.equal(pdb.prepare('SELECT COUNT(*) AS n FROM egress_ledger').get().n - before, 4, 'and that something left is written');
});

test('a card for Teams cannot be given a link by what an agent wrote', async (t) => {
  const s = await listen(t);
  await send({ kind: 'teams', url: s.url }, { event: 'notice', at: 1, title: '[Sign in](https://bad.example)', lines: ['a_b *c*'] });
  assert.deepEqual(s.seen[0].body.attachments[0].content.body.map((b) => b.text), ['\\[Sign in\\]\\(https://bad.example\\)', 'a\\_b \\*c\\*']);
});

test('what left is written down also when the other side refused it, and a refused address is not a message that left', async (t) => {
  const s = await listen(t, () => 500);
  const last = () => pdb.prepare('SELECT decision, reason, bytes FROM egress_ledger ORDER BY id DESC LIMIT 1').get();
  const m = { event: 'notice', at: 1, title: 'x', lines: [] };
  await assert.rejects(send({ kind: 'webhook', url: s.url }, m), /HTTP 500/);
  assert.deepEqual([last().decision, last().reason, last().bytes > 0], ['allow', 'HTTP 500', true]);
  await assert.rejects(send({ kind: 'webhook', url: 'http://192.168.77.1/x' }, m), /inside this network/);
  assert.deepEqual([last().decision, last().bytes], ['deny', 0]);
});

test('the key of a bot is recognised inside its address too', () => {
  const token = `123456789:AA${'x'.repeat(33)}`;
  assert.doesNotMatch(redactText(`POST https://api.telegram.org/bot${token}/sendMessage failed`).text, /x{33}/);
});

test('what a person types is checked before it is kept', () => {
  assert.throws(() => placeOf('pigeon', {}), /unknown kind/);
  assert.throws(() => placeOf('toString', {}), /unknown kind/);
  assert.throws(() => placeOf('telegram', { token: 'no', chat: '1234' }), /key of a Telegram bot/);
  const bot = placeOf('telegram', { token: '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', chat: '@channel' });
  assert.match(bot.url, /^https:\/\/api\.telegram\.org\/bot1234/);
  assert.equal(shortAddress('telegram', bot.url), 'api.telegram.org');
  assert.throws(() => placeOf('email', { to: 'nobody' }), /email addresses/);
  assert.equal(shortAddress('email', placeOf('email', { to: 'anna@example.test; bruno@example.test' }).url), 'a…@example.test, b…@example.test');
});

test('an email is written so that nothing in it can become a header', async (t) => {
  const mail = await startFakeMail({ offers: ['AUTH PLAIN'] });
  t.after(() => mail.close());
  const server = { host: '127.0.0.1', port: mail.port, security: 'none', from: 'isl@example.test' };
  await sendMail(server, { to: ['anna@example.test'], subject: 'Perché\r\nBcc: other@example.test', text: '.first line\nsecond: è' });
  const [head] = mail.got.messages[0].split('\n\n');
  assert.doesNotMatch(head, /^Bcc/m);
  assert.match(head, /^Subject: =\?UTF-8\?B\?/m);
  assert.equal(textOf(mail.got.messages[0]), '.first line\nsecond: è');
  assert.match(compose({ from: 'a@b.test', to: ['c@d.test'], subject: 'x', text: 'y' }), /\r\n\r\neQ==$/);
  await assert.rejects(sendMail({ ...server, password: 'p' }, { to: 'a@b.test', subject: '', text: '' }), /without encryption/);
  await assert.rejects(sendMail({ ...server, security: 'starttls', user: 'u', password: 'p' }, { to: 'a@b.test', subject: '', text: '' }), /cannot encrypt/);
  assert.equal(mail.got.lines.some((l) => /^AUTH/.test(l)), false, 'the password never travelled');
  await assert.rejects(sendMail(server, { to: 'a@b.test>\r\nRCPT TO:<x@y.test', subject: '', text: '' }), /not an email address/);
  await assert.rejects(sendMail({ ...server, host: '169.254.169.254' }, { to: 'a@b.test', subject: '', text: '' }), /inside this network/);
});

test('the password of the mail server is kept encrypted, never shown, and not given to another server', () => {
  setMailServer({ host: 'mail.example.test', user: 'u', from: 'isl@example.test', password: 'a-password-for-this-test' });
  assert.equal(mailServer().hasPassword, true);
  assert.doesNotMatch(JSON.stringify([mailServer(), pdb.prepare('SELECT * FROM platform_settings').all()]), /a-password-for-this-test/);
  assert.equal(setMailServer({ from: 'loop@example.test' }).hasPassword, true);
  assert.equal(setMailServer({ host: 'other.example.test' }).hasPassword, false);
  assert.throws(() => setMailServer({ port: 0 }), /port/);
  assert.throws(() => setMailServer({ host: 'a b' }), /name of a mail server/);
});

test('a warning reaches who asked, once, in the language chosen for them', async (t) => {
  const s = await listen(t);
  await addWebhook({ kind: 'slack', url: s.url, events: ['warning', 'notice'], language: 'it' });
  wireWebhooks();
  notify({ kind: 'system', severity: 'error', title: 'The automatic backup failed', body: null });
  for (let i = 0; i < 100 && !s.seen.length; i++) await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(s.seen.length, 1);
  assert.doesNotMatch(s.seen[0].body.text, /The automatic backup failed/);
  assert.equal((await sayIn('it'))('A change was applied'), 'Una modifica è stata applicata');
  assert.equal((await sayIn('zz'))('A change was applied'), 'A change was applied');
});

test('the summary is sent at its hour, once, and late when ISL was off', async (t) => {
  const s = await listen(t);
  const at = (d, h, m = 0) => new Date(2026, 2, d, h, m).getTime(); // the 2nd of March 2026 is a Monday
  assert.equal(lastMoment({ every: 'day', hour: 8 }, at(3, 7)), at(2, 8));
  assert.equal(lastMoment({ every: 'week', hour: 8, weekday: 1 }, at(8, 12)), at(2, 8));
  setDigestSending({ every: 'day', hour: 8 }, at(3, 10));
  assert.equal(await sendDigestIfDue(at(4, 9)), 0, 'nobody asked for it');
  await addWebhook({ url: s.url, events: ['digest'] });
  assert.equal(digestSending().listeners, 1);
  assert.equal(await sendDigestIfDue(at(3, 11)), 0, 'today\'s hour had passed before it was chosen');
  assert.equal(await sendDigestIfDue(at(4, 15)), 1);
  assert.equal(await sendDigestIfDue(at(4, 16)), 0);
  assert.match(s.seen[0].body.title, /What happened in the last day$/);
  assert.equal(digestMessage('week').title, 'What happened this week');
  assert.throws(() => setDigestSending({ hour: 24 }), { status: 400 });
});

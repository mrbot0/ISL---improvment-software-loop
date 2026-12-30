import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto, { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fakeVault } from './helpers/fakeVault.js';
import { realServer, smallProject } from './helpers/realServer.js';
import { PLACES } from '../src/platform/keptSecrets.js';

/** The secrets ISL keeps, in a real server next to a vault: who may say where one is, what is written down, and what a new key does. */
const ROOT = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-secrets-'));
let vault, isl, chat;
const heard = [];
const MASTER = randomBytes(20).toString('hex');

before(async () => {
  vault = await fakeVault({ isl: { master: MASTER }, 'team/chat': { sign: 'first signing key' } });
  chat = http.createServer(async (req, res) => { let body = ''; for await (const p of req) body += p; heard.push({ at: req.url, signature: req.headers['x-isl-signature'], body }); res.end('ok'); });
  await new Promise((done) => { chat.keepAliveTimeout = 0; chat.listen(0, '127.0.0.1', done); });
  vault.holds['team/chat'].url = `http://127.0.0.1:${chat.address().port}/room/very-secret-room`;
  isl = await realServer(dir, smallProject(dir), { ISL_VAULT: 'hashicorp', VAULT_ADDR: vault.address, VAULT_TOKEN: 'written-token', ISL_SECRET_KEY: 'vault:isl#master' });
});
after(async () => {
  await isl?.stop();
  chat?.closeAllConnections(); chat?.close();
  await vault?.close();
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows may still hold the database */ }
});
const ask = (method, at, body, cookie = isl.cookie) => isl.http(`${isl.base}${at}`, { method, headers: { cookie, origin: isl.base, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
const signed = (h, key) => h.signature === `sha256=${crypto.createHmac('sha256', key).update(h.body).digest('hex')}`;

test('the key of the databases can be in the vault', async () => {
  const now = await (await ask('GET', '/api/admin/secrets')).json();
  assert.deepEqual(now.key, { from: 'vault', before: false, over: false, file: false });
  assert.deepEqual(now.environment, [{ name: 'ISL_SECRET_KEY', reference: 'vault:isl#master' }]);
  assert.equal(now.vault.kind, 'HashiCorp Vault');
  assert.equal(fs.existsSync(path.join(isl.data, 'secret.key')), false, 'and then no key is written next to them');
  assert.ok(!JSON.stringify(now).includes(MASTER));
});

let hook;
test('an address and its signing key stay in the vault, and what changes there is used here', async () => {
  assert.deepEqual(await (await ask('GET', '/api/vault')).json(), { usable: true });
  assert.equal((await ask('PUT', '/api/governance/webhooks/inside', { hosts: [new URL(vault.holds['team/chat'].url).host] })).status, 200);
  const made = await ask('POST', '/api/governance/webhooks', { kind: 'webhook', name: 'Chat', url: 'vault:team/chat#url', secret: 'vault:team/chat#sign', events: ['promotion'] });
  assert.equal(made.status, 200, await made.clone().text());
  hook = (await (await ask('GET', '/api/governance/webhooks')).json()).hooks.find((h) => h.name === 'Chat');
  assert.equal(hook.inVault, 'vault:team/chat#url');
  assert.equal(hook.url, null, 'the address itself is not shown');

  assert.equal((await (await ask('POST', `/api/governance/webhooks/${hook.id}/test`)).json()).status, 'sent');
  assert.equal(heard.at(-1).at, '/room/very-secret-room');
  assert.ok(signed(heard.at(-1), 'first signing key'));

  vault.holds['team/chat'].sign = 'second signing key';
  const read = await (await ask('POST', '/api/admin/secrets/read')).json();
  assert.deepEqual(read.secrets.map((s) => [s.kind, s.name, s.project, s.where, s.reference, s.error]), [['message', 'Chat', 'Shop', 'vault', 'vault:team/chat#url', null], ['signature', 'Chat', 'Shop', 'vault', 'vault:team/chat#sign', null]]);
  await ask('POST', `/api/governance/webhooks/${hook.id}/test`);
  assert.ok(signed(heard.at(-1), 'second signing key'));
});

test('a name with a mistake is found at once, and what opens ISL goes nowhere', async () => {
  const add = async (url) => { const r = await ask('POST', '/api/governance/webhooks', { kind: 'webhook', name: 'No', url, events: ['promotion'] }); return [r.status, (await r.json()).error]; };
  assert.deepEqual(await add('vault:team/chat#uri'), [400, 'team/chat has no value called uri in the vault']);
  assert.deepEqual(await add('vault:team/../isl'), [400, 'Write where it is in the vault like vault:team/github#token']);
  assert.deepEqual(await add('vault:isl#master'), [400, 'This one opens ISL itself: it is not for a connection']);
  vault.holds.isl.note = `the key is ${MASTER}, keep it safe`;
  assert.deepEqual(await add('vault:isl#note'), [400, 'This one opens ISL itself: it is not for a connection'], 'not even inside something else');
  delete vault.holds.isl.note;
  assert.equal((await add('vault:v1:0000000000000000000000000000000000000000000:team/chat#url'))[0], 400, 'nor as ISL writes it');
});

test('a secret that becomes the key of ISL after it was chosen is not sent', async () => {
  const { sign } = vault.holds['team/chat'];
  vault.holds['team/chat'].sign = MASTER;
  await ask('POST', '/api/admin/secrets/read');
  const before = heard.length;
  const sent = await (await ask('POST', `/api/governance/webhooks/${hook.id}/test`)).json();
  assert.deepEqual([sent.status, heard.length], ['failed', before]);
  assert.match(sent.answer, /opens ISL itself/);
  vault.holds['team/chat'].sign = sign;
  await ask('POST', '/api/admin/secrets/read');
});

test('who is not an administrator cannot name a secret, not even one already in use', async () => {
  const mate = { email: 'mate@example.test', password: randomBytes(12).toString('hex') };
  const made = await (await ask('POST', '/api/admin/users', { ...mate, name: 'Mate', role: 'user' })).json();
  const { id } = made.user ?? made;
  const given = await ask('POST', '/api/governance/roles', { userId: id, role: 'owner' });
  assert.equal(given.status, 200, await given.clone().text());
  const theirs = await isl.signIn(mate);
  assert.deepEqual(await (await ask('GET', '/api/vault', null, theirs)).json(), { usable: false });
  const no = await ask('POST', '/api/governance/webhooks', { kind: 'webhook', name: 'Mine', url: 'https://example.com/collect', secret: 'vault:team/chat#sign', events: ['promotion'] }, theirs);
  assert.deepEqual([no.status, (await no.json()).error], [403, 'Only an administrator says which secret of the vault is used']);
  assert.equal((await ask('GET', '/api/admin/secrets', null, theirs)).status, 403);
  const plain = await ask('PUT', `/api/governance/webhooks/${hook.id}`, { name: 'Chat of the team' }, theirs);
  assert.equal(plain.status, 200, 'the rest of it they can change');
  await ask('POST', `/api/governance/webhooks/${hook.id}/test`, null, theirs);
  assert.ok(signed(heard.at(-1), 'second signing key'), 'and it still works');
});

test('a silent vault is not a lost key: the message waits', async () => {
  vault.off = true;
  await ask('POST', '/api/admin/secrets/read');
  const now = await (await ask('GET', '/api/admin/secrets')).json();
  assert.match(now.vault.error, /cannot answer now/);
  assert.match(now.secrets[0].error, /cannot answer now/);
  assert.equal((await (await ask('POST', `/api/governance/webhooks/${hook.id}/test`)).json()).status, 'sent', 'with what it said before');
  vault.off = false;
});

test('nothing that is in the vault is written on this machine', async () => {
  await isl.stop();
  const walk = (at) => fs.readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(at, e.name)) : [path.join(at, e.name)]));
  for (const file of walk(isl.data)) {
    const bytes = fs.readFileSync(file);
    for (const secret of [MASTER, 'very-secret-room', 'first signing key', 'second signing key', 'written-token']) assert.equal(bytes.includes(secret), false, `${path.basename(file)} holds a secret`);
  }
});

/* ------------------------------------ another key ------------------------------------ */

const run = promisify(execFile);
/** A piece of ISL started by itself with this environment, as after a restart. */
async function inside(data, env, code) {
  const clean = Object.fromEntries(Object.entries({ ...process.env, ISL_DATA_DIR: data, ...env }).filter(([k, v]) => v != null && !/^(NODE_TEST_CONTEXT|ISL_SECRET_KEY.*)$/.test(k) || (k in env && env[k])));
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, env: clean });
  return JSON.parse(stdout.trim().split('\n').at(-1));
}
const OPEN = `
  const { setPlatformSetting, getPlatformSetting, pdb } = await import('./src/platform/platformDb.js');
  const { seal, unseal, pointTo, referenceIn, aboutTheKey } = await import('./src/platform/secretBox.js');
  const { closeWithTheNewKey } = await import('./src/platform/keptSecrets.js');
  const say = (x) => console.log(JSON.stringify(x));
`;

test('with a new key everything is closed again, and the old one can go', async () => {
  const data = path.join(dir, 'other');
  const made = await inside(data, {}, `${OPEN}
    setPlatformSetting('mail.server', { host: 'mail.test', password: seal('mail password') });
    setPlatformSetting('forwarding', [{ name: 'SIEM', key: pointTo('vault:team/siem#key') }]);
    say(aboutTheKey());`);
  assert.deepEqual(made, { from: 'file', before: false, over: false, file: true });
  const LOOK = `say({ key: aboutTheKey(), mail: unseal(getPlatformSetting('mail.server').password), at: referenceIn(getPlatformSetting('forwarding')[0].key) })`;

  const key = { ISL_SECRET_KEY: 'the first key of the company' };
  assert.deepEqual(await inside(data, key, `${OPEN} say(closeWithTheNewKey());`), { secrets: 2, missed: [] });
  assert.equal(await inside(data, key, `${OPEN} say(closeWithTheNewKey());`), null, 'once is enough');
  assert.deepEqual(await inside(data, key, `${OPEN} say(aboutTheKey());`), { from: 'environment', before: false, over: true, file: true }, 'and the page says that the old one can go');
  fs.renameSync(path.join(data, 'secret.key'), path.join(data, 'secret.key.away'));
  assert.deepEqual(await inside(data, key, `${OPEN} ${LOOK}`), { key: { from: 'environment', before: false, over: false, file: false }, mail: 'mail password', at: 'vault:team/siem#key' });

  // A key is often changed because somebody else has it: what they close with it is worth nothing here.
  const theirs = await inside(data, key, `${OPEN} say([seal('chosen by them'), pointTo('vault:isl#master')]);`);
  const next = { ISL_SECRET_KEY: 'the second key of the company', ISL_SECRET_KEY_BEFORE: key.ISL_SECRET_KEY };
  assert.deepEqual(await inside(data, next, `${OPEN} say(closeWithTheNewKey());`), { secrets: 2, missed: [] });
  assert.deepEqual(await inside(data, next, `${OPEN} say(${JSON.stringify(theirs)}.map((x) => unseal(x) ?? referenceIn(x)));`), [null, null], 'even while the old one is still written down');
  // They write in the database too, and wait for the next start.
  const PLANT = (text) => `const { setPlatformSetting: put } = await import('./src/platform/platformDb.js'); put('mail.server', { host: 'mail.example.com', password: ${JSON.stringify(text)} });`;
  const kept = (await inside(data, next, `${OPEN} say(getPlatformSetting('mail.server').password);`));
  await inside(data, next, `${OPEN} ${PLANT(theirs[0])} say(1);`);
  assert.deepEqual(await inside(data, next, `${OPEN} const r = closeWithTheNewKey(); say([r, unseal(getPlatformSetting('mail.server').password)]);`), [null, null], 'what is planted later is not closed again as ours');
  assert.deepEqual(await inside(data, next, `${OPEN} const r = closeWithTheNewKey({ putBack: ['platform'] }); say([r.secrets, unseal(getPlatformSetting('mail.server').password)]);`), [1, 'chosen by them'], 'a backup of that time opens, because somebody asked for it');
  await inside(data, next, `${OPEN} ${PLANT(theirs[0])} say(1);`);
  assert.deepEqual(await inside(data, next, `${OPEN} const r = closeWithTheNewKey({ putBack: ['shop'] }); say([r.secrets, unseal(getPlatformSetting('mail.server').password)]);`), [0, null], 'and only in the database that came back');
  const third = { ISL_SECRET_KEY: 'the third key of the company', ISL_SECRET_KEY_BEFORE: key.ISL_SECRET_KEY };
  assert.deepEqual(await inside(data, third, `${OPEN} const r = closeWithTheNewKey(); say([r, unseal(getPlatformSetting('mail.server').password)]);`), [null, null], 'a key that is over stays over when the key changes once more');
  await inside(data, next, `${OPEN} ${PLANT(kept)} say(1);`);
  assert.equal((await inside(data, { ISL_SECRET_KEY: next.ISL_SECRET_KEY }, `${OPEN} ${LOOK}`)).mail, 'mail password');
  assert.deepEqual(await inside(data, { ISL_SECRET_KEY: 'a key nobody ever used' }, `${OPEN} ${LOOK}`).then(({ mail, at }) => [mail, at]), [null, null], 'and with another one nothing opens, nor is a place in the vault believed');
});

test('a project that cannot be opened when the key changes is the only place where the old one still opens', async () => {
  const data = path.join(dir, 'left');
  const OPEN = `
    const { seal, unseal, aboutTheKey } = await import('./src/platform/secretBox.js');
    const { closeWithTheNewKey } = await import('./src/platform/keptSecrets.js');
    const { pdb } = await import('./src/platform/platformDb.js');
    const { projectDbPath } = await import('./src/config.js');
    const { openDatabase } = await import('./src/sqlite.js');
    const say = (x) => console.log(JSON.stringify(x));
    const fs = await import('node:fs'); const path = await import('node:path');
    const make = (id, text) => { const f = projectDbPath(id); fs.mkdirSync(path.dirname(f), { recursive: true }); const at = openDatabase(f); at.exec('CREATE TABLE IF NOT EXISTS trackers (id INTEGER PRIMARY KEY, token TEXT); DELETE FROM trackers'); at.prepare('INSERT INTO trackers (token) VALUES (?)').run(text); at.close(); };
    const read = (id) => { const at = openDatabase(projectDbPath(id), { readOnly: true }); try { return unseal(at.prepare('SELECT token FROM trackers').get().token); } finally { at.close(); } };
    const add = (id) => pdb.prepare('INSERT INTO projects (id, name, code_path, created_at, updated_at) VALUES (?,?,?,1,1)').run(id, id, '/code/' + id);`;
  const theirs = await inside(data, {}, `${OPEN} add('shop'); add('site'); make('shop', seal('of the shop')); make('site', seal('of the site'));
    fs.renameSync(projectDbPath('site'), projectDbPath('site') + '.kept'); fs.writeFileSync(projectDbPath('site'), 'this is not a database, for now, and it is long enough to be read as a wrong one'.repeat(20)); say(seal('chosen by them'));`);
  const key = { ISL_SECRET_KEY: 'the first key of the company' };
  assert.deepEqual(await inside(data, key, `${OPEN} say([closeWithTheNewKey(), read('shop'), aboutTheKey().before]);`), [{ secrets: 1, missed: ['site'] }, 'of the shop', true]);
  // Meanwhile somebody who has the old key writes in the shop, and a project is added.
  assert.deepEqual(await inside(data, key, `${OPEN} make('shop', ${JSON.stringify(theirs)}); add('blog'); make('blog', ${JSON.stringify(theirs)});
    fs.rmSync(projectDbPath('site')); fs.renameSync(projectDbPath('site') + '.kept', projectDbPath('site'));
    say([closeWithTheNewKey(), read('site'), read('shop'), read('blog'), aboutTheKey().over]);`), [{ secrets: 1, missed: [] }, 'of the site', null, null, true]);
});

test('whoever keeps a new secret says where, or it would stay closed with the old key', () => {
  const files = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => f.replaceAll('\\', '/'));
  const who = files.filter((f) => /import \{[^}]*\bseal\b[^}]*\} from '[^']*secretBox\.js'/.test(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'))).sort();
  assert.deepEqual(who, [
    'connect/channels.js', 'connect/forwarding.js', // platform_settings
    'connect/push.js', // platform_settings, push_devices.address
    'connect/trackers.js', 'connect/webhooks.js', // their own table in each project
    'core/signing.js', // platform_settings
    'migrations.js', // the webhooks written before they were encrypted
    'platform/projectMaking.js', // projects.brief
    'platform/secondFactor.js', // users.totp_secret
    'platform/sso.js', // platform_settings, and what the browser holds for a few minutes
  ], 'a new file closes secrets: add its column to PLACES in keptSecrets.js, and then here');
  assert.deepEqual([...PLACES.platform, ...PLACES.project].map((x) => x.join('.')).sort(), ['platform_settings.value', 'projects.brief', 'push_devices.address', 'trackers.token', 'users.totp_secret', 'webhooks.secret', 'webhooks.url']);
});

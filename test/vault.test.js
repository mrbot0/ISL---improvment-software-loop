import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './tempDir.js';
import { fakeVault } from './helpers/fakeVault.js';
import { environmentInVault, isReference, openEnvironment, opensIsl, parseReference, readReference, refresh, signAws, troubleOf, valueOf, vaultStatus } from '../src/core/vault.js';
import { projectEnv } from '../src/core/projectEnv.js';

/** The vault of the company, against one that answers here like each of the three. None of the real ones is asked. */
const dir = tempDir('vault');
let v;
const OURS = /^(ISL_VAULT|ISL_FROM_VAULT|VAULT_|AZURE_|AWS_|IDENTITY_)/;
const clear = () => { for (const k of Object.keys(process.env)) if (OURS.test(k)) delete process.env[k]; };
const connect = (env) => { clear(); Object.assign(process.env, env); };
before(async () => { v = await fakeVault(); });
beforeEach(() => { v.holds = {}; v.off = false; v.asked = []; v.versions = 2; clear(); });
after(() => v.close());

test('the name of a secret says where it is, and cannot lead elsewhere', () => {
  assert.deepEqual(parseReference('vault:team/github#token'), { path: 'team/github', field: 'token' });
  assert.deepEqual(parseReference('vault:one'), { path: 'one', field: null });
  for (const no of ['vault:', 'vault:/team', 'vault:team/', 'vault:team//x', 'vault:../sys/seal', 'vault:team/../../sys', 'vault:a?list=true', 'vault:a b', 'vault:a%2e%2e/b', 'vault:v1:abc:team/x', 'vault:a#']) assert.throws(() => parseReference(no), { status: 400 }, no);
  assert.equal(isReference('ghp_abc'), false);
  assert.equal(isReference(null), false);
});

test('HashiCorp Vault: a written token, a field, the only field, and the older kind of store', async () => {
  connect({ ISL_VAULT: 'hashicorp', VAULT_ADDR: v.address, VAULT_TOKEN: 'written-token', VAULT_NAMESPACE: 'dev' });
  v.holds = { 'team/github': { token: 't-1', user: 'ann' }, one: { password: 'p-1' }, usual: { value: 'v-1', note: 'x' } };
  assert.equal(await readReference('vault:team/github#token'), 't-1');
  assert.equal(v.asked[0].headers['x-vault-namespace'], 'dev');
  assert.equal(await readReference('vault:one'), 'p-1');
  assert.equal(await readReference('vault:usual'), 'v-1');
  await assert.rejects(readReference('vault:team/github'), /several values.*token, user/);
  await assert.rejects(readReference('vault:team/github#other'), /no value called other/);
  await assert.rejects(readReference('vault:nothing'), /nothing called nothing/);
  v.versions = 1;
  assert.equal(await readReference('vault:team/github#user'), 'ann');
  assert.deepEqual(vaultStatus().kind, 'HashiCorp Vault');
  assert.equal(vaultStatus().as, 'a token');
});

test('HashiCorp Vault: an application role is let in once, and again when its token ends', async () => {
  connect({ ISL_VAULT: 'hashicorp', ISL_VAULT_ADDRESS: v.address, VAULT_ROLE_ID: 'role', VAULT_SECRET_ID: 'its-secret' });
  v.holds = { a: { x: '1' }, b: { x: '2' } };
  await readReference('vault:a');
  await readReference('vault:b');
  assert.equal(v.asked.filter((r) => r.path.endsWith('/login')).length, 1);
  v.tokens = new Set(); // ended before its time
  assert.equal(await readReference('vault:a'), '1');
  assert.equal(v.asked.filter((r) => r.path.endsWith('/login')).length, 2);
});

test('HashiCorp Vault: the role of a Kubernetes account', async () => {
  const pass = path.join(dir, 'pod');
  fs.writeFileSync(pass, 'pod-pass\n');
  const other = await fakeVault({ a: { x: 'from the pod' } }); // another address: it has let nobody in yet
  connect({ ISL_VAULT: 'hashicorp', VAULT_ADDR: other.address, VAULT_K8S_ROLE: 'isl', VAULT_K8S_TOKEN_FILE: pass });
  assert.equal(await readReference('vault:a'), 'from the pod');
  await other.close();
});

test('Azure Key Vault: an application of the company, and the identity of the machine', async () => {
  connect({ ISL_VAULT: 'azure', ISL_VAULT_ADDRESS: v.address, AZURE_AUTHORITY_HOST: v.address, AZURE_TENANT_ID: 'tenant', AZURE_CLIENT_ID: 'app', AZURE_CLIENT_SECRET: 'app-secret' });
  v.holds = { 'github-token': 't-2', 'mail-server': '{"user":"isl","password":"p-2"}' };
  assert.equal(await readReference('vault:github-token'), 't-2');
  assert.equal(await readReference('vault:mail-server#password'), 'p-2');
  await assert.rejects(readReference('vault:team/github'), /only letters, numbers and dashes/);
  await assert.rejects(readReference('vault:missing'), /nothing called missing/);
  v.tokens = new Set();
  connect({ ISL_VAULT: 'azure', ISL_VAULT_ADDRESS: v.address, IDENTITY_ENDPOINT: `${v.address}/msi/token`, IDENTITY_HEADER: 'machine' });
  assert.equal(await readReference('vault:github-token'), 't-2', 'the old token is refused, so it asks who it is again');
  assert.equal(vaultStatus().as, 'the identity of the machine');
});

test('AWS: the signature is the one of their published example', () => {
  const sent = signAws({
    method: 'GET', url: 'https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
    region: 'us-east-1', service: 'iam', keys: { id: 'AKIDEXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' }, at: new Date('2015-08-30T12:36:00Z'),
  });
  assert.equal(sent.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7');
});

test('AWS Secrets Manager: a key, and the role of a container', async () => {
  v.holds = { 'team/github': '{"token":"t-3"}', plain: 'p-3' };
  connect({ ISL_VAULT: 'aws', ISL_VAULT_ADDRESS: v.address, AWS_REGION: 'eu-south-1', AWS_ACCESS_KEY_ID: 'KEYID', AWS_SECRET_ACCESS_KEY: 'k' });
  assert.equal(await readReference('vault:team/github#token'), 't-3');
  assert.equal(await readReference('vault:plain'), 'p-3');
  await assert.rejects(readReference('vault:none'), /nothing called none/);
  assert.ok(!v.asked.some((r) => JSON.stringify(r).includes('"k"')), 'the key never travels');
  connect({ ISL_VAULT: 'aws', ISL_VAULT_ADDRESS: v.address, AWS_REGION: 'eu-south-1', AWS_CONTAINER_CREDENTIALS_FULL_URI: `${v.address}/role` });
  assert.equal(await readReference('vault:plain'), 'p-3');
  assert.equal(v.asked.at(-1).headers['x-amz-security-token'], 'role-session');
});

test('while the vault is silent what it said before is still good; when it says no, it is not', async () => {
  connect({ ISL_VAULT: 'hashicorp', VAULT_ADDR: v.address, VAULT_TOKEN: 'written-token' });
  v.holds = { a: { x: 'old' }, b: { x: 'b' } };
  await refresh(['vault:a', 'vault:b']);
  v.holds.a.x = 'new';
  await refresh(['vault:a']);
  assert.equal(valueOf('vault:a'), 'new', 'changed there, changed here');
  v.off = true;
  await refresh(['vault:a']);
  assert.equal(valueOf('vault:a'), 'new');
  assert.match(troubleOf('vault:a'), /cannot answer now \(503\)/);
  assert.match(vaultStatus().error, /cannot answer now/);
  v.off = false;
  delete v.holds.a;
  await refresh(['vault:a']);
  assert.equal(valueOf('vault:a'), null, 'taken away there, gone here');
  assert.equal(vaultStatus().error, null, 'the vault itself answers');
});

test('what is not connected well says so', async () => {
  connect({});
  await assert.rejects(readReference('vault:a'), /No vault is connected/);
  assert.equal(vaultStatus(), null);
  connect({ ISL_VAULT: 'bank' });
  await assert.rejects(readReference('vault:a'), /hashicorp, azure, aws/);
  assert.match(vaultStatus().error, /hashicorp, azure, aws/);
  connect({ ISL_VAULT: 'hashicorp', VAULT_ADDR: 'http://vault.example.com', VAULT_TOKEN: 'written-token' });
  await assert.rejects(readReference('vault:a'), /has to start with https/);
  connect({ ISL_VAULT: 'hashicorp', VAULT_ADDR: v.address });
  await assert.rejects(readReference('vault:a'), /Nothing says how ISL gets into the vault/);
  connect({ ISL_VAULT: 'hashicorp', VAULT_ADDR: v.address, VAULT_TOKEN: 'wrong' });
  await assert.rejects(readReference('vault:a'), /does not let ISL read a \(403\)/);
});

test('the environment is opened before anything reads it, and the code under test never sees it', async () => {
  v.holds = { isl: { master: 'a master key of the company', db: 'postgres' } };
  connect({ ISL_VAULT: 'hashicorp', VAULT_ADDR: v.address, VAULT_TOKEN: 'written-token' });
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => OURS.test(k))), PATH: '/bin', ISL_SECRET_KEY: 'vault:isl#master', ISL_DATABASE_KEY: 'the key of the databases', SHOP_NAME: 'vault:isl#db', IDENTITY_HEADER: 'machine' };
  await openEnvironment(env, { waitMs: 50 });
  assert.equal(env.ISL_SECRET_KEY, 'a master key of the company');
  assert.deepEqual(environmentInVault(env), [{ name: 'ISL_SECRET_KEY', reference: 'vault:isl#master' }, { name: 'SHOP_NAME', reference: 'vault:isl#db' }]);
  assert.equal(opensIsl('a master key of the company', null, env), true);
  assert.equal(opensIsl('{"master":"a master key of the company"}', null, env), true, 'nor what holds it');
  assert.equal(opensIsl('something else', null, env), false);
  assert.equal(opensIsl('whatever it is now', 'vault:isl', env), true, 'nor its place, whatever is there now');
  assert.equal(opensIsl('whatever it is now', 'vault:isl#master', env), true);
  assert.equal(opensIsl('another value of the same secret', 'vault:isl#mail', env), false);
  assert.equal(opensIsl('whatever it is now', 'vault:ISL#Master', env), true, 'Azure does not tell capital letters');
  const spaces = { ...env, ISL_SECRET_KEY: `${env.ISL_SECRET_KEY}\n` };
  assert.equal(opensIsl('a master key of the company', null, spaces), true, 'the space around it is not part of the key');
  assert.equal(opensIsl(' a master key of the company ', null, env), true);
  const seen = projectEnv({}, env);
  assert.equal(seen.PATH, '/bin');
  for (const name of ['ISL_SECRET_KEY', 'ISL_DATABASE_KEY', 'SHOP_NAME', 'VAULT_TOKEN', 'VAULT_ADDR', 'ISL_FROM_VAULT', 'IDENTITY_HEADER']) assert.ok(!(name in seen), name);
  assert.equal(projectEnv({}, { ...env, ISL_PROJECT_ENV: 'SHOP_NAME' }).SHOP_NAME, 'postgres', 'unless the operator gives it, by name');

  v.off = true;
  await assert.rejects(openEnvironment({ ...env, ISL_LLM_API_KEY: 'vault:isl#llm' }, { waitMs: 20 }), /ISL_LLM_API_KEY is in the vault, and ISL cannot read it/);
});

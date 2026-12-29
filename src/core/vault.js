import crypto from 'node:crypto';
import fs from 'node:fs';

/**
 * WHERE THE COMPANY KEEPS ITS KEYS.
 *
 * A company has one place for its passwords, that says who may read each and changes them now and then. ISL reads from
 * there: `vault:team/github#token` is the field `token` of the secret `team/github`. It can be written in the environment,
 * and in the forms where a token is asked for. ISL keeps where the secret is, never the secret.
 *
 * ISL never writes there. How it gets in is in the environment too, and where the machine has an identity of its own
 * (Kubernetes, Azure, AWS) there is nothing to write down. This file asks nobody else in ISL for anything: the key that
 * opens the databases can be one of these, so it is read before all the rest.
 */

const bad = (message) => Object.assign(new Error(message), { status: 400 });
/** `later`: it may well answer in a moment, so what was read before is still good. */
const silent = (message) => Object.assign(new Error(message), { status: 503, later: true });
const file = (at) => { try { return fs.readFileSync(at, 'utf8').trim(); } catch (e) { throw bad(`ISL cannot read ${at} (${e.code})`); } };
const TIME_MS = 8000;

/* ------------------------------- the name of a secret ------------------------------- */

export const isReference = (text) => typeof text === 'string' && text.startsWith('vault:');
const SHAPE = /^vault:([A-Za-z0-9](?:[\w./-]{0,198}[A-Za-z0-9])?)(?:#([\w.-]{1,100}))?$/;
export function parseReference(text) {
  const [, path, field = null] = SHAPE.exec(text) ?? [];
  if (!path || path.split('/').some((part) => !part || /^\.+$/.test(part))) throw bad('Write where it is in the vault like vault:team/github#token');
  return { path, field };
}

/** A secret can be one text, or several with a name each. */
function pick(found, field, path) {
  let from = found;
  if (typeof found === 'string') {
    if (!field) return found;
    try { from = JSON.parse(found); } catch { from = null; }
  }
  const names = from && typeof from === 'object' ? Object.keys(from) : [];
  const name = field ?? (names.length === 1 ? names[0] : names.find((n) => n === 'value'));
  if (!name) throw bad(names.length ? `${path} holds several values: write which one after a #. There are ${names.slice(0, 20).join(', ')}.` : `${path} is empty in the vault`);
  if (!names.includes(name) || !['string', 'number'].includes(typeof from[name]) || from[name] === '') throw bad(`${path} has no value called ${name} in the vault`);
  return String(from[name]);
}

/* -------------------------------------- asking -------------------------------------- */

async function ask(url, { method = 'GET', headers = {}, body } = {}) {
  let res;
  let text;
  try {
    // A redirect would take the token along to somebody else.
    res = await fetch(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(TIME_MS) });
    text = await res.text();
  } catch (e) { throw silent(`${new URL(url).host} does not answer (${e.cause?.code || e.cause?.message || e.name})`); }
  let json = null;
  try { json = JSON.parse(text); } catch { /* the status says enough */ }
  if (res.status === 429 || res.status >= 500) throw silent(`${new URL(url).host} cannot answer now (${res.status})`);
  return { status: res.status, ok: res.ok, json, text };
}
const form = (fields) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
const asJson = (body, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const missing = (path) => bad(`There is nothing called ${path} in the vault`);
const closed = (path, status) => bad(`The vault does not let ISL read ${path} (${status})`);

/** What is asked for once and lasts a while: the token of a service, the keys of a machine. */
const lasting = new Map();
async function lastingFor(key, get, again) {
  const have = lasting.get(key);
  if (have && !again && have.until > Date.now()) return have.value;
  const { value, seconds } = await get();
  lasting.set(key, { value, until: Date.now() + Math.max(0, (Number(seconds) || 0) - 60) * 1000 });
  return value;
}

/** An address the company wrote: a key travels on it, so it is encrypted, unless it never leaves this machine. */
function addressIn(text, called) {
  let url;
  try { url = new URL(text); } catch { throw bad(`${called} has to be the address of the vault`); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && /^(localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname))) throw bad(`${called} has to start with https://`);
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

/* ------------------------------- HashiCorp Vault, OpenBao ------------------------------- */

const PASS = '/var/run/secrets/kubernetes.io/serviceaccount/token';
const hashicorp = {
  name: 'HashiCorp Vault',
  at: (env) => addressIn(env.ISL_VAULT_ADDRESS || env.VAULT_ADDR, env.ISL_VAULT_ADDRESS ? 'ISL_VAULT_ADDRESS' : 'VAULT_ADDR'),
  as: (env) => (env.VAULT_TOKEN_FILE ? 'the token in a file' : env.VAULT_TOKEN ? 'a token' : env.VAULT_ROLE_ID ? 'an application role' : env.VAULT_K8S_ROLE ? `the Kubernetes role ${env.VAULT_K8S_ROLE}` : null),
  head: (env) => (env.VAULT_NAMESPACE ? { 'x-vault-namespace': env.VAULT_NAMESPACE } : {}),
  async token(env, again) {
    if (env.VAULT_TOKEN_FILE) return file(env.VAULT_TOKEN_FILE); // an agent next to ISL writes a new one there
    if (env.VAULT_TOKEN) return env.VAULT_TOKEN;
    const [way, body] = env.VAULT_ROLE_ID
      ? ['approle', { role_id: env.VAULT_ROLE_ID, secret_id: env.VAULT_SECRET_ID_FILE ? file(env.VAULT_SECRET_ID_FILE) : env.VAULT_SECRET_ID }]
      : ['kubernetes', { role: env.VAULT_K8S_ROLE, jwt: env.VAULT_K8S_ROLE && file(env.VAULT_K8S_TOKEN_FILE || PASS) }];
    return lastingFor(`hashicorp ${this.at(env)}`, async () => {
      const r = await ask(`${this.at(env)}/v1/auth/${env.ISL_VAULT_LOGIN || way}/login`, asJson(body, this.head(env)));
      if (!r.json?.auth?.client_token) throw bad(`The vault does not let ISL in (${r.status})`);
      return { value: r.json.auth.client_token, seconds: r.json.auth.lease_duration };
    }, again);
  },
  async read(path, env, again = false) {
    const mount = env.ISL_VAULT_MOUNT || 'secret';
    const headers = { ...this.head(env), 'x-vault-token': await this.token(env, again) };
    const get = (between) => ask(`${this.at(env)}/v1/${mount}/${between}${path}`, { headers });
    const r = await get('data/');
    if (r.ok && r.json?.data?.data) return r.json.data.data;
    // The first version of its store has no `data` in between, and keeps no versions.
    const old = await get('');
    if (old.ok && old.json?.data) return old.json.data;
    if (r.status === 403 && !again && !env.VAULT_TOKEN && !env.VAULT_TOKEN_FILE) return this.read(path, env, true); // let in too long ago
    throw r.status === 404 ? missing(path) : closed(path, r.status);
  },
  /** A token that was written down ends, unless it is asked to go on. One that cannot go on says no, and nothing is lost. */
  async keepAlive(env) {
    if (env.VAULT_TOKEN && !env.VAULT_TOKEN_FILE) await ask(`${this.at(env)}/v1/auth/token/renew-self`, asJson({}, { ...this.head(env), 'x-vault-token': env.VAULT_TOKEN }));
  },
};

/* ------------------------------------ Azure Key Vault ------------------------------------ */

const azure = {
  name: 'Azure Key Vault',
  at: (env) => addressIn(env.ISL_VAULT_ADDRESS, 'ISL_VAULT_ADDRESS'),
  as: (env) => (env.AZURE_FEDERATED_TOKEN_FILE ? 'the identity of its Kubernetes account' : env.AZURE_CLIENT_SECRET ? 'an application of the company' : 'the identity of the machine'),
  async token(env, again) {
    const audience = `https://${new URL(this.at(env)).hostname.split('.').slice(1).join('.')}`; // vault.azure.net, or the one of another cloud of theirs
    const who = env.AZURE_CLIENT_ID;
    return lastingFor(`azure ${audience}`, async () => {
      let r;
      if (env.AZURE_FEDERATED_TOKEN_FILE || env.AZURE_CLIENT_SECRET) {
        const login = addressIn(env.AZURE_AUTHORITY_HOST || 'https://login.microsoftonline.com', 'AZURE_AUTHORITY_HOST');
        r = await ask(`${login}/${encodeURIComponent(env.AZURE_TENANT_ID)}/oauth2/v2.0/token`, form({
          grant_type: 'client_credentials', client_id: who, scope: `${audience}/.default`,
          ...(env.AZURE_FEDERATED_TOKEN_FILE ? { client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: file(env.AZURE_FEDERATED_TOKEN_FILE) } : { client_secret: env.AZURE_CLIENT_SECRET }),
        }));
      } else {
        const q = (version) => new URLSearchParams({ 'api-version': version, resource: audience, ...(who ? { client_id: who } : {}) });
        r = env.IDENTITY_ENDPOINT
          ? await ask(`${env.IDENTITY_ENDPOINT}?${q('2019-08-01')}`, { headers: { 'x-identity-header': env.IDENTITY_HEADER ?? '' } })
          : await ask(`http://169.254.169.254/metadata/identity/oauth2/token?${q('2018-02-01')}`, { headers: { metadata: 'true' } });
      }
      if (!r.json?.access_token) throw bad(`Azure does not say who ISL is (${r.status})`);
      return { value: r.json.access_token, seconds: r.json.expires_in ?? Number(r.json.expires_on) - Date.now() / 1000 };
    }, again);
  },
  async read(path, env, again = false) {
    if (!/^[A-Za-z0-9-]+$/.test(path)) throw bad('In Azure Key Vault a name has only letters, numbers and dashes');
    const r = await ask(`${this.at(env)}/secrets/${path}?api-version=7.4`, { headers: { authorization: `Bearer ${await this.token(env, again)}` } });
    if (typeof r.json?.value === 'string') return r.json.value;
    if (r.status === 401 && !again) return this.read(path, env, true);
    throw r.status === 404 ? missing(path) : closed(path, r.status);
  },
};

/* ---------------------------------- AWS Secrets Manager ---------------------------------- */

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const mac = (key, text) => crypto.createHmac('sha256', key).update(text).digest();
/** Signature Version 4: the request is signed, and the key never travels. @returns the headers to send */
export function signAws({ method, url, headers, body = '', region, service, keys, at = new Date() }) {
  const u = new URL(url);
  const now = at.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const all = { ...headers, host: u.host, 'x-amz-date': now, ...(keys.session ? { 'x-amz-security-token': keys.session } : {}) };
  const names = Object.keys(all).map((n) => n.toLowerCase()).sort();
  const value = Object.fromEntries(Object.entries(all).map(([n, v]) => [n.toLowerCase(), String(v).trim().replace(/ +/g, ' ')]));
  const query = [...u.searchParams].map((p) => p.map((x) => encodeURIComponent(x).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('=')).sort().join('&');
  const said = [method, u.pathname, query, ...names.map((n) => `${n}:${value[n]}`), '', names.join(';'), sha(body)].join('\n');
  const scope = `${now.slice(0, 8)}/${region}/${service}/aws4_request`;
  const key = [now.slice(0, 8), region, service, 'aws4_request'].reduce(mac, `AWS4${keys.secret}`);
  const signature = mac(key, ['AWS4-HMAC-SHA256', now, scope, sha(said)].join('\n')).toString('hex');
  const { host: _host, ...sent } = all;
  return { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${keys.id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

const MACHINE = 'http://169.254.169.254/latest';
const aws = {
  name: 'AWS Secrets Manager',
  region: (env) => env.AWS_REGION || env.AWS_DEFAULT_REGION,
  at(env) {
    if (!/^[a-z0-9-]+$/.test(this.region(env) ?? '')) throw bad('AWS_REGION has to say in which region the secrets are');
    return env.ISL_VAULT_ADDRESS ? addressIn(env.ISL_VAULT_ADDRESS, 'ISL_VAULT_ADDRESS') : `https://secretsmanager.${this.region(env)}.amazonaws.com${this.region(env).startsWith('cn-') ? '.cn' : ''}`;
  },
  as: (env) => (env.AWS_ACCESS_KEY_ID ? 'an access key' : env.AWS_WEB_IDENTITY_TOKEN_FILE ? 'the role of its Kubernetes account' : env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI || env.AWS_CONTAINER_CREDENTIALS_FULL_URI ? 'the role of its container' : 'the role of the machine'),
  async keys(env, again) {
    if (env.AWS_ACCESS_KEY_ID) return { id: env.AWS_ACCESS_KEY_ID, secret: env.AWS_SECRET_ACCESS_KEY, session: env.AWS_SESSION_TOKEN };
    return lastingFor('aws', async () => {
      let found;
      if (env.AWS_WEB_IDENTITY_TOKEN_FILE) {
        const sts = env.AWS_ENDPOINT_URL_STS ? addressIn(env.AWS_ENDPOINT_URL_STS, 'AWS_ENDPOINT_URL_STS') : `https://sts.${this.region(env)}.amazonaws.com${this.region(env).startsWith('cn-') ? '.cn' : ''}`;
        const { text } = await ask(`${sts}/`, form({ Action: 'AssumeRoleWithWebIdentity', Version: '2011-06-15', RoleArn: env.AWS_ROLE_ARN, RoleSessionName: 'isl', WebIdentityToken: file(env.AWS_WEB_IDENTITY_TOKEN_FILE) }));
        const tag = (name) => new RegExp(`<${name}>([^<]+)</${name}>`).exec(text)?.[1];
        found = { AccessKeyId: tag('AccessKeyId'), SecretAccessKey: tag('SecretAccessKey'), Token: tag('SessionToken'), Expiration: tag('Expiration') };
      } else if (env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI || env.AWS_CONTAINER_CREDENTIALS_FULL_URI) {
        const pass = env.AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE ? file(env.AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE) : env.AWS_CONTAINER_AUTHORIZATION_TOKEN;
        found = (await ask(env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI ? `http://169.254.170.2${env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI}` : env.AWS_CONTAINER_CREDENTIALS_FULL_URI, { headers: pass ? { authorization: pass } : {} })).json;
      } else {
        const headers = { 'x-aws-ec2-metadata-token': (await ask(`${MACHINE}/api/token`, { method: 'PUT', headers: { 'x-aws-ec2-metadata-token-ttl-seconds': '300' } })).text };
        const role = (await ask(`${MACHINE}/meta-data/iam/security-credentials/`, { headers })).text.split('\n')[0].trim();
        found = (await ask(`${MACHINE}/meta-data/iam/security-credentials/${role}`, { headers })).json;
      }
      if (!found?.AccessKeyId || !found.SecretAccessKey) throw bad('AWS does not say who ISL is');
      return { value: { id: found.AccessKeyId, secret: found.SecretAccessKey, session: found.Token }, seconds: (Date.parse(found.Expiration) - Date.now()) / 1000 };
    }, again);
  },
  async read(path, env, again = false) {
    const url = `${this.at(env)}/`;
    const body = JSON.stringify({ SecretId: path });
    const headers = signAws({ method: 'POST', url, body, region: this.region(env), service: 'secretsmanager', keys: await this.keys(env, again), headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'secretsmanager.GetSecretValue' } });
    const { status, json } = await ask(url, { method: 'POST', headers, body });
    if (typeof json?.SecretString === 'string') return json.SecretString;
    if (typeof json?.SecretBinary === 'string') return Buffer.from(json.SecretBinary, 'base64').toString('utf8');
    const why = String(json?.__type ?? '').split('#').at(-1);
    if (/Expired|InvalidClientToken|UnrecognizedClient/.test(why) && !again && !env.AWS_ACCESS_KEY_ID) return this.read(path, env, true);
    throw why === 'ResourceNotFoundException' ? missing(path) : closed(path, why || status);
  },
};

const KINDS = { hashicorp, azure, aws };

/* ------------------------------------- the one in use ------------------------------------- */

/** The vault this ISL reads from, or null. @throws when what is written about it makes no sense */
function inUse(env = process.env) {
  const kind = String(env.ISL_VAULT ?? '').trim().toLowerCase();
  if (!kind) return null;
  if (!Object.hasOwn(KINDS, kind)) throw bad(`ISL_VAULT is ${Object.keys(KINDS).join(', ')} or empty`);
  return KINDS[kind];
}
export const hasVault = () => !!String(process.env.ISL_VAULT ?? '').trim();

async function fetchNow(reference, env = process.env) {
  const { path, field } = parseReference(reference);
  const vault = inUse(env);
  if (!vault) throw bad('No vault is connected to ISL: write the password itself');
  if (!vault.as(env)) throw bad('Nothing says how ISL gets into the vault: a token, an application role or a Kubernetes role');
  return pick(await vault.read(path, env), field, path);
}

/** reference → { value, at, error }. In memory and nowhere else. */
const known = new Map();
const state = { okAt: null, error: null, errorAt: null, renewedAt: Date.now() };
const answered = (error) => { if (error?.later) { state.error = error.message; state.errorAt = Date.now(); } else { state.okAt = Date.now(); state.error = null; } };

/** Read now, whatever was read before. */
export async function readReference(reference) {
  try {
    const value = await fetchNow(reference);
    answered();
    known.set(reference, { value, at: Date.now(), error: null });
    return value;
  } catch (e) {
    answered(e);
    // While the vault is silent, what it said last is still good. When it says no, it is not.
    known.set(reference, { ...(e.later ? known.get(reference) : null), error: e.message });
    throw e;
  }
}

const reading = new Set();
/** What was read, or null. Nobody waits here: the first time it is asked for, and it is there a moment later. */
export function valueOf(reference) {
  const have = known.get(reference);
  if (!have && !reading.has(reference)) {
    reading.add(reference);
    readReference(reference).catch(() => {}).finally(() => reading.delete(reference));
  }
  return have?.value ?? null;
}
export const troubleOf = (reference) => known.get(reference)?.error ?? null;

/** The ones in use, read again: a password that was changed there is changed here too. The others are forgotten. */
export async function refresh(references) {
  const list = [...new Set(references)];
  for (const r of known.keys()) if (!list.includes(r)) known.delete(r);
  if (!hasVault()) return;
  if (Date.now() - state.renewedAt > 3600_000) { state.renewedAt = Date.now(); await inUse().keepAlive?.(process.env).catch(() => {}); }
  for (let i = 0; i < list.length; i += 5) await Promise.all(list.slice(i, i + 5).map((r) => readReference(r).catch(() => {})));
}

/** For the page: which vault, how ISL gets in and how it goes. No secret is in it. */
export function vaultStatus(env = process.env) {
  try {
    const vault = inUse(env);
    if (!vault) return null;
    return { kind: vault.name, address: vault.at(env), as: vault.as(env), okAt: state.okAt, error: state.error, errorAt: state.errorAt };
  } catch (e) { return { kind: null, address: null, as: null, okAt: null, error: e.message, errorAt: null }; }
}

/* --------------------------------------- at the start --------------------------------------- */

const OPENED = 'ISL_FROM_VAULT';
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/**
 * What the environment says is in the vault is read and put in its place, before anything uses it. A vault that starts
 * together with ISL has half a minute.
 */
export async function openEnvironment(env = process.env, { waitMs = 30_000 } = {}) {
  const wanted = Object.entries(env).filter(([, v]) => isReference(v));
  const until = Date.now() + waitMs;
  const opened = String(env[OPENED] ?? '').split(' ').filter(Boolean);
  for (const [name, reference] of wanted) {
    for (;;) {
      try { env[name] = await fetchNow(reference, env); answered(); break; } catch (e) {
        if (!e.later || Date.now() > until) throw new Error(`${name} is in the vault, and ISL cannot read it: ${e.message}`);
        console.error(`[vault] ${name}: ${e.message}. ISL asks again.`);
        await pause(Math.min(2000, waitMs / 5));
      }
    }
    opened.push(`${name}=${reference}`);
  }
  if (wanted.length) env[OPENED] = opened.join(' '); // the server of a team gets the values, and has to know what they are
}
/** @returns {Array<{name: string, reference: string}>} */
export const environmentInVault = (env = process.env) => String(env[OPENED] ?? '').split(' ').filter(Boolean).map((s) => ({ name: s.slice(0, s.indexOf('=')), reference: s.slice(s.indexOf('=') + 1) }));
/**
 * Whether this opens ISL itself: no form may send it anywhere. By its place, because without a field a secret is all it
 * holds; and by what it is, because the same one can be written in two places, or inside a longer text.
 */
export function opensIsl(value, reference = null, env = process.env) {
  // Azure does not tell `ISL-key` from `isl-key`, and who uses the key does not see the spaces around it.
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const asked = reference && parseReference(reference);
  const text = String(value).trim();
  return environmentInVault(env).some(({ name, reference: theirs }) => {
    const { path, field } = parseReference(theirs);
    if (asked && same(asked.path, path) && (!asked.field || !field || same(asked.field, field))) return true;
    const own = String(env[name] ?? '').trim();
    return !!own && (text === own || (own.length >= 8 && text.includes(own)));
  });
}

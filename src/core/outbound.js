import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { getPlatformSetting, setPlatformSetting } from '../platform/platformDb.js';

/**
 * CALLING AN ADDRESS THAT SOMEBODY TYPED.
 *
 * ISL runs inside a network, often on the machine that holds the most. Whoever may add an address to be called
 * could otherwise make ISL knock at the doors behind the firewall: the router, a database without a password, the
 * service where a cloud keeps the keys of the machine. So a call goes only to public addresses. An administrator can
 * name internal hosts one by one: ISL may send them a notice, and never reads a page from them.
 *
 * The check is on the address the connection is really made to, not on the name: a name can answer something else
 * the second time it is asked. Where a redirect leads is checked in the same way, and a POST does not follow one.
 */

const subnets = (list) => {
  const b = new net.BlockList();
  for (const s of list) { const [at, bits] = s.split('/'); b.addSubnet(at, Number(bits), net.isIPv6(at) ? 'ipv6' : 'ipv4'); }
  return b;
};
/** Not on the public internet: this machine, private networks, addresses kept for documentation and tests. */
const INSIDE = subnets(['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '2001::/23', '2001:db8::/32', '2002::/16']);
const PUBLIC_V6 = subnets(['2000::/3']);
/** Where the clouds answer with the credentials of the machine. No list opens these. */
const NEVER = subnets(['169.254.0.0/16', '100.100.100.200/32', 'fe80::/10', 'fd00:ec2::/32']);

/** An IPv4 address written as IPv6 (`::ffff:10.0.0.1`, NAT64) is judged as the IPv4 it is. */
export function plainAddress(address) {
  const bare = String(address).split('%')[0];
  if (!net.isIPv6(bare)) return bare;
  const { hostname } = new URL(`http://[${bare}]`);
  const m = /^\[(?:::ffff:|64:ff9b::)([\da-f]{1,4}):([\da-f]{1,4})\]$/.exec(hostname);
  if (!m) return bare;
  const [a, b] = [parseInt(m[1], 16), parseInt(m[2], 16)];
  return [a >> 8, a & 255, b >> 8, b & 255].join('.');
}

export function kindOfAddress(address) {
  const ip = plainAddress(address);
  const family = net.isIPv6(ip) ? 'ipv6' : 'ipv4';
  if (NEVER.check(ip, family)) return 'never';
  if (INSIDE.check(ip, family)) return 'inside';
  return family === 'ipv6' && !PUBLIC_V6.check(ip, family) ? 'inside' : 'public';
}

/* ---------------------------- hosts of the network -------------------------- */

const KEY = 'outbound.insideHosts';
export const insideHosts = () => getPlatformSetting(KEY, []) || [];
/** `name` or `name:port`, as in the address that will be called. */
export function setInsideHosts(list) {
  const clean = [...new Set((Array.isArray(list) ? list : []).map((h) => String(h).trim().toLowerCase()).filter(Boolean))].slice(0, 50);
  const bad = clean.find((h) => !/^(?:\[[\da-f:.]+\]|[a-z\d](?:[a-z\d.-]*[a-z\d])?)(?::\d{1,5})?$/.test(h));
  if (bad) throw Object.assign(new Error(`This is not the name of a computer: ${bad}`), { status: 400 });
  return setPlatformSetting(KEY, clean);
}
/** Whether an administrator wrote this address among those of the inside. */
export const isListed = (url) => { const hosts = insideHosts(); return hosts.includes(url.hostname.toLowerCase()) || hosts.includes(`${url.hostname}:${url.port || (url.protocol === 'https:' ? 443 : 80)}`.toLowerCase()); };

const refused = (host) => Object.assign(new Error(`The address leads inside this network (${host}). An administrator can allow it.`), { status: 400, refused: true });

/** `listed`: the hosts an administrator named count. They were named to be told something, not to be read. */
function check(url, addresses, { listed = false } = {}) {
  const kinds = addresses.map(kindOfAddress);
  if (kinds.includes('never') || (kinds.includes('inside') && !(listed && isListed(url)))) throw refused(url.hostname);
}

const literal = (url) => { const h = url.hostname.replace(/^\[|\]$/g, ''); return net.isIP(h) ? h : null; };

export function parseAddress(text) {
  let url;
  try { url = new URL(String(text || '').trim()); } catch { url = null; }
  if (!url || !/^https?:$/.test(url.protocol)) throw Object.assign(new Error('a http(s) URL is required'), { status: 400 });
  return url;
}

/** The address and where it leads now, checked. @returns {{url: URL, found: string[]}} nothing found: the name does not answer */
export async function whereItLeads(text) {
  const url = parseAddress(text);
  const at = literal(url);
  const found = at ? [at] : await dns.promises.lookup(url.hostname, { all: true }).then((l) => l.map((x) => x.address), () => []);
  check(url, found, { listed: true });
  return { url, found };
}
/** Say no while somebody is typing it, when it can already be told. A name that does not answer yet is not a no. */
export const mayCall = async (text) => (await whereItLeads(text)).url;

/** Finds the address of a name and asks about it, in the moment the connection is made. `ask` throws to refuse. */
const lookupThat = (ask) => (host, options, done) => dns.lookup(host, { ...options, all: true }, (err, list) => {
  if (err) return done(err);
  try { ask(list.map((x) => x.address)); } catch (e) { return done(e); }
  return options.all ? done(null, list) : done(null, list[0].address, list[0].family);
});

/**
 * For a server that an administrator set up by name, such as the one for the mail: it may be inside this network, as it
 * usually is. Where the clouds keep the keys of the machine stays closed for it too.
 */
const neverThere = (host, addresses) => { if (addresses.some((a) => kindOfAddress(a) === 'never')) throw refused(host); };
export const lookupOfOurs = (host) => lookupThat((addresses) => neverThere(host, addresses));
export function refuseNever(host) { const at = String(host).replace(/^\[|\]$/g, ''); if (net.isIP(at)) neverThere(host, [at]); }

/**
 * One request, to an address checked when the connection is made. The answer is not read here.
 * @param {{ours?: boolean}} options  `ours`: a service of the company that an administrator set up by name, which may be inside this network
 */
function open(method, url, { headers = {}, body = null, timeoutMs, listed = false, ours = false }) {
  const at = literal(url);
  if (at) { if (ours) refuseNever(at); else check(url, [at], { listed }); }
  const lookup = ours ? lookupOfOurs(url.hostname) : lookupThat((addresses) => check(url, addresses, { listed }));
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method, agent: false, lookup, signal: AbortSignal.timeout(timeoutMs), headers: { ...headers, ...(body === null ? {} : { 'content-length': Buffer.byteLength(body) }) },
    }, resolve);
    req.on('error', (e) => reject(e.name === 'AbortError' || e.name === 'TimeoutError' ? new Error('no answer in time') : e));
    req.end(body ?? undefined);
  });
}

/** POST, and the status of the answer. Nothing of the answer is read. */
export async function post(address, { headers = {}, body = '', timeoutMs = 8000 } = {}) {
  const res = await open('POST', parseAddress(address), { headers, body, timeoutMs, listed: true });
  res.on('error', () => {});
  res.destroy();
  return { status: res.statusCode };
}

/** A request to a service an administrator connected, with its answer. A redirect is not followed: it would take the token elsewhere. */
export async function request(method, address, { headers = {}, body = null, timeoutMs = 15_000, maxBytes = 4_000_000, ours = false } = {}) {
  const res = await open(method, parseAddress(address), { headers: { ...headers, 'accept-encoding': 'identity' }, body, timeoutMs, listed: true, ours });
  const parts = [];
  let size = 0;
  for await (const part of res) { parts.push(part); size += part.length; if (size > maxBytes) { res.destroy(); throw new Error('the answer is too long'); } }
  return { status: res.statusCode, text: Buffer.concat(parts).toString('utf8') };
}

/**
 * A file of a service an administrator connected, as it is. Such a service often keeps it elsewhere and sends whoever asks
 * to an address that lets in by itself: the key stays at home, and that address is checked like any other of the web.
 */
export async function download(address, { headers = {}, timeoutMs = 60_000, maxBytes = 10_000_000 } = {}) {
  const home = parseAddress(address);
  let url = home;
  for (let left = 3; ; left--) {
    const own = url.origin === home.origin;
    if (!own && url.protocol !== 'https:') throw new Error('the file is at an address that is not safe');
    const res = await open('GET', url, { headers: { ...(own ? headers : {}), 'accept-encoding': 'identity' }, timeoutMs, listed: own });
    const next = res.statusCode >= 300 && res.statusCode < 400 && res.headers.location;
    if (next) {
      res.on('error', () => {});
      res.destroy();
      if (!left) throw new Error('too many redirects');
      url = parseAddress(new URL(next, url).href);
      continue;
    }
    const parts = [];
    let size = 0;
    for await (const part of res) { parts.push(part); size += part.length; if (size > maxBytes) { res.destroy(); throw new Error('the answer is too long'); } }
    return { status: res.statusCode, body: Buffer.concat(parts) };
  }
}

/**
 * GET, and the first `maxBytes` of the answer. A redirect is followed a few times, and each address it leads to is
 * checked like the first: a page of the web may send whoever reads it to a service of this network. `listed` is for a
 * caller whose address was typed by an administrator; what an agent or a page of the web gives never passes it.
 * `follow` is asked about every address a redirect leads to, before anything is sent there: it throws to refuse.
 */
export async function get(address, { headers = {}, timeoutMs = 10_000, maxBytes = 2_000_000, redirects = 4, listed = false, follow = null } = {}) {
  let url = parseAddress(address);
  for (let left = redirects; ; left--) {
    const res = await open('GET', url, { headers: { ...headers, 'accept-encoding': 'identity' }, timeoutMs, listed });
    res.on('error', () => {});
    const next = res.statusCode >= 300 && res.statusCode < 400 && res.headers.location;
    if (next) {
      res.destroy();
      if (!left) throw new Error('too many redirects');
      url = parseAddress(new URL(next, url).href);
      follow?.(url);
      continue;
    }
    const parts = [];
    let size = 0;
    for await (const part of res) { parts.push(part); size += part.length; if (size >= maxBytes) break; }
    return { status: res.statusCode, type: res.headers['content-type'] || '', url: url.href, text: Buffer.concat(parts).subarray(0, maxBytes).toString('utf8') };
  }
}

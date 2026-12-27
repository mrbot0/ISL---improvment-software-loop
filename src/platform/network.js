import net from 'node:net';
import { plainAddress } from '../core/outbound.js';
import { audit, getPlatformSetting, setPlatformSetting } from './platformDb.js';

/**
 * WHERE ISL ANSWERS FROM: only the addresses of the company, when an administrator writes them.
 *
 * It is the first thing asked about a request, before who it is: from elsewhere there is not even a page to sign in. The
 * computer ISL runs on is always let in, or a mistake in the list would leave nobody able to put it right.
 */
const KEY = 'security.network';
const fail = (message) => Object.assign(new Error(message), { status: 400 });
const family = (ip) => (net.isIPv6(ip) ? 'ipv6' : 'ipv4');

export const allowedNetworks = () => getPlatformSetting(KEY, []) || [];

function listOf(entries) {
  const list = new net.BlockList();
  for (const entry of entries) {
    const [ip, bits, more] = String(entry).split('/');
    const most = net.isIPv6(ip) ? 128 : 32;
    if (!net.isIP(ip) || more !== undefined || (bits !== undefined && !(/^\d{1,3}$/.test(bits) && Number(bits) <= most))) throw fail(`This is not an address, or a range of addresses: ${String(entry).slice(0, 80)}`);
    list.addSubnet(ip, bits === undefined ? most : Number(bits), family(ip));
  }
  return list;
}

let made = { of: '[]', list: null };
function current() {
  const entries = allowedNetworks();
  const of = JSON.stringify(entries);
  if (of !== made.of) made = { of, list: entries.length ? listOf(entries) : null };
  return made.list;
}

const OWN = listOf(['127.0.0.0/8', '::1']);
const has = (list, ip) => { const at = plainAddress(ip); return !!net.isIP(at) && list.check(at, family(at)); };

/** `through`: it came through a proxy ISL was not told about, so the address is the one of the proxy and says nothing. */
const comesFromHere = (ip, through) => !through && has(OWN, ip);
export function isLetIn(ip, { through = false } = {}) {
  const list = current();
  return !list || comesFromHere(ip, through) || (!through && has(list, ip));
}

/** @param {{actor?: string, from?: string}} by  `from`: the address of whoever is asking, who must not shut themselves out */
export function setAllowedNetworks(entries, { actor = 'system', from = '127.0.0.1' } = {}) {
  const clean = [...new Set((Array.isArray(entries) ? entries : []).map((e) => String(e).trim()).filter(Boolean))].slice(0, 200);
  const list = listOf(clean);
  if (clean.length && !has(OWN, from) && !has(list, from)) throw fail(`Your own address (${plainAddress(from)}) is not in the list: you would be shut out.`);
  setPlatformSetting(KEY, clean);
  audit('security.network', { actor, detail: { from: clean } });
  return clean;
}

/** Whether a proxy says it passed the request on, and ISL was not told to believe it (`ISL_TRUST_PROXY`). */
export const throughAStranger = (req, trusted) => !trusted && ['x-forwarded-for', 'forwarded', 'x-real-ip'].some((h) => req.headers[h] !== undefined);

export function onlyOurNetworks(trusted) {
  return function askWhereFrom(req, res, next) {
    if (isLetIn(req.ip, { through: throughAStranger(req, trusted) })) return next();
    return res.status(403).json({ error: 'ISL does not answer from this network.' });
  };
}

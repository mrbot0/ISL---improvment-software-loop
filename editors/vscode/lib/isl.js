'use strict';

const LOCAL = /^(localhost|127(\.\d+){3}|\[::1\])$/i;

/** What somebody typed, as the address of a server: `isl.example.com` is https, this computer is http. Null when it is not one. */
function addressOf(typed) {
  const text = String(typed ?? '').trim();
  if (!text) return null;
  const host = text.replace(/^https?:\/\//i, '').split(/[/:?#]/)[0];
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `${LOCAL.test(host) ? 'http' : 'https'}://${text}`);
    return /^https?:$/.test(url.protocol) && url.hostname && !url.username ? url.origin : null;
  } catch { return null; }
}
/** Whoever is on the same network could read what goes to it. */
const inTheClear = (address) => { const url = new URL(address); return url.protocol === 'http:' && !LOCAL.test(url.hostname); };

class Refused extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/** The server. Every question about a project says which one: if another was opened there meanwhile, nothing is changed. */
class Isl {
  constructor(address, token = null) { this.address = address; this.token = token; }

  async ask(method, path, { body, project } = {}) {
    let res;
    try {
      res = await fetch(this.address + path, {
        method,
        redirect: 'error', // the token goes to this address and to no other
        signal: AbortSignal.timeout(30_000),
        headers: {
          accept: 'application/json',
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
          ...(project ? { 'x-isl-project': project } : {}),
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (err) {
      throw new Refused(err.name === 'TimeoutError' ? 'timeout' : err.cause?.code || err.message, 0);
    }
    const said = await res.json().catch(() => null);
    if (!res.ok) throw new Refused(said?.error || res.statusText || String(res.status), res.status);
    if (said === null) throw new Refused('not ISL', 0);
    return said;
  }
  get(path, project) { return this.ask('GET', path, { project }); }
  post(path, body = {}, project) { return this.ask('POST', path, { body, project }); }
}

module.exports = { Isl, Refused, addressOf, inTheClear };

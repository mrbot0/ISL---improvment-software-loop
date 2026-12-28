import crypto from 'node:crypto';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { redactText } from '../core/egress.js';
import { request } from '../core/outbound.js';
import { appendEgress } from '../platform/platformDb.js';

/**
 * One request to a service where work is born, and its answer as an object, or an error that says what to correct.
 *
 * What is written there is seen by whoever sees the project, so it goes through the redactor and into the record of
 * what left. Every text ISL writes carries a mark: the token is a person's, so its own words come back signed by them.
 */
export const MARK = '<!-- written by ISL -->';
/** Where a comment of the page would be shown as it is, the mark is a line people can read. */
export const SIGNED = '_Written by ISL_';
export const byIsl = (text) => { const s = String(text || '').trimEnd(); return s.includes(MARK) || s.endsWith(SIGNED); };

export const enc = encodeURIComponent;
export const list = (x) => (Array.isArray(x) ? x : []);
export const clean = (text) => redactText(text).text;
/** A line that starts with a slash is an order: to GitLab, and to the robots of many projects. What an agent wrote gives none. */
const noOrders = (text) => text.replace(/^([ \t]*)\//gm, '$1\\/');
export const said = (text, mark = MARK) => `${noOrders(clean(text))}\n\n${mark}`;
/** Nothing in the name of a place may lead somewhere else. */
export const segments = (s, least, one = /^[\w.-]+$/) => { const parts = s.split('/'); return parts.length >= least && parts.every((p) => one.test(p) && !/^\.+$/.test(p)); };
export const basic = (user, secret) => `Basic ${Buffer.from(`${user}:${secret}`).toString('base64')}`;

/** Why a request was refused, in the words of the service. */
function reason(text) {
  try {
    const a = JSON.parse(text);
    const m = a.message ?? a.errors?.[0]?.message ?? a.error?.message ?? a.error;
    return typeof m === 'string' ? m.replace(/\s+/g, ' ').trim().slice(0, 200) : null;
  } catch { return null; }
}

/**
 * @param {{api:(site:string)=>string, headers:(t:object)=>object}} service
 * @returns a function that speaks to it. `reads`: a question asked with POST, which leaves nothing there
 */
export const speaker = ({ api, headers }) => async function talk(t, method, path, body = null, { type = 'application/json', reads = method === 'GET' } = {}) {
  const text = body && JSON.stringify(body);
  const url = `${api(t.site)}${path}`;
  const record = (err = null) => !reads && appendEgress({
    purpose: 'tracker', provider: t.kind, host: new URL(url).host, destination: 'remote', decision: err?.refused ? 'deny' : 'allow', reason: err ? String(err.message).slice(0, 200) : null,
    bytes: err?.refused || !text ? 0 : Buffer.byteLength(text), parts: 1, projectId: ACTIVE_PROJECT_ID, payloadSha: crypto.createHash('sha256').update(text || '').digest('hex'),
  });
  let res;
  try {
    res = await request(method, url, { headers: { accept: 'application/json', 'user-agent': 'isl', ...headers(t), ...(text ? { 'content-type': type } : {}) }, body: text });
    if (res.status === 401) throw new Error('the token was refused: make a new one');
    if (res.status === 403 || res.status === 429) throw new Error('the token may not do this, or too much was asked in a short time');
    if (res.status === 404) throw new Error('it is not there: check the name, and what the token may see');
    if (res.status >= 300 && res.status < 400) throw new Error('it has moved: write its new address');
    if (res.status >= 400) throw Object.assign(new Error(`HTTP ${res.status}`), { said: reason(res.text) });
  } catch (err) { record(err); throw Object.assign(err, { http: res?.status ?? null }); }
  record();
  if (!res.text) return null;
  try { return JSON.parse(res.text); } catch { throw new Error('the answer is not the one of this kind of tracker: check the address'); }
};

/** One program that looked at a commit: `is` is green, red or running. */
export const check = (name, is, url = null) => ({ name: String(name ?? '').slice(0, 120), is, url: /^https?:/.test(url || '') ? url : null });
export const CHANGES_ASKED = 'a reviewer asked for changes there';
export const BLOCKED = 'something is still missing there: an approval, a check or a discussion to close';

const TO_ISL = /^\s*\/isl\b[\s:,]*/i;
/** What is said to ISL in a discussion, without the word it starts with, or null when it speaks to somebody else. */
export const toIsl = (text) => { const m = TO_ISL.exec(text || ''); return m ? String(text).slice(m[0].length) : null; };

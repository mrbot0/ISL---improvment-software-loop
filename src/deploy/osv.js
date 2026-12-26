import { appendEgress } from '../platform/platformDb.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import crypto from 'node:crypto';

/**
 * KNOWN VULNERABILITIES OF ANY ECOSYSTEM, asked of osv.dev.
 *
 * The names and versions of the packages leave this machine, and nothing else does. It is not code, but a
 * private package has a name too: so nobody asks until a person has said yes (see depScan.js), and every
 * question is in the egress ledger next to the calls to the models.
 */

const HOST = 'api.osv.dev';
const BATCH = 500;
const MAX_DETAILS = 300;
export const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'unrated'];

async function ask(fetchImpl, path, body) {
  const res = await fetchImpl(`https://${HOST}${path}`, {
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`osv.dev answered ${res.status}`);
  return res.json();
}

/** The CVSS 3 base score of a vector, or null. The formula is the one of the specification. */
export function cvss3(vector) {
  const v = Object.fromEntries(String(vector).split('/').map((p) => p.split(':')));
  if (!/^CVSS:3/.test(vector)) return null;
  const changed = v.S === 'C';
  const impact = { H: 0.56, L: 0.22, N: 0 };
  const iss = 1 - (1 - impact[v.C]) * (1 - impact[v.I]) * (1 - impact[v.A]);
  const reach = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[v.AV] * { L: 0.77, H: 0.44 }[v.AC]
    * (changed ? { N: 0.85, L: 0.68, H: 0.5 } : { N: 0.85, L: 0.62, H: 0.27 })[v.PR] * { N: 0.85, R: 0.62 }[v.UI] * 8.22;
  const harm = changed ? 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 : 6.42 * iss;
  if (!Number.isFinite(reach + harm)) return null;
  if (harm <= 0) return 0;
  return Math.ceil(Math.min((changed ? 1.08 : 1) * (harm + reach), 10) * 10 - 1e-6) / 10;
}

function severityOf(vuln) {
  const said = String(vuln.database_specific?.severity || '').toLowerCase().replace('medium', 'moderate');
  if (SEVERITIES.includes(said)) return said;
  const score = Math.max(-1, ...(vuln.severity || []).map((s) => cvss3(s.score) ?? -1));
  if (score < 0) return 'unrated';
  return score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'moderate' : 'low';
}

/** The version that closes it for this package, as the advisory writes it. */
const fixedIn = (vuln, name) => (vuln.affected || []).filter((a) => a.package?.name === name)
  .flatMap((a) => (a.ranges || []).flatMap((r) => (r.events || []).map((e) => e.fixed))).filter((f) => f && !/^[0-9a-f]{40}$/.test(f)).at(-1) || null;

/**
 * @param {Array<{ecosystem:string, packages:Array<{name:string, version:string}>}>} sets  from `readDependencies`
 * @returns {Promise<Array<Array<{name, version, severity, title, url, fixedIn}>>>} for each set, what is known against it
 */
export async function askOsv(sets, { fetchImpl = fetch, record = appendEgress } = {}) {
  const wanted = new Map();
  for (const s of sets) for (const p of s.packages) wanted.set(`${s.ecosystem}\0${p.name}\0${p.version}`, { package: { ecosystem: s.ecosystem, name: p.name }, version: p.version });
  const keys = [...wanted.keys()];
  const known = new Map(); // package → ids of the advisories
  for (let i = 0; i < keys.length; i += BATCH) {
    const part = keys.slice(i, i + BATCH);
    const body = { queries: part.map((k) => wanted.get(k)) };
    const sent = JSON.stringify(body);
    record({
      projectId: ACTIVE_PROJECT_ID, purpose: 'vulnerabilities', provider: 'osv.dev', model: null, host: HOST, destination: 'remote', decision: 'allow',
      reason: null, bytes: Buffer.byteLength(sent), parts: part.length, redactions: 0, tripwires: [],
      payloadSha: crypto.createHash('sha256').update(sent).digest('hex'), payload: null,
    });
    const answer = await ask(fetchImpl, '/v1/querybatch', body);
    if (answer.results?.length !== part.length) throw new Error('osv.dev did not answer about every package');
    answer.results.forEach((r, n) => { if (r?.vulns?.length) known.set(part[n], r.vulns.map((v) => v.id)); });
  }

  const ids = [...new Set([...known.values()].flat())];
  const details = new Map();
  const queue = ids.slice(0, MAX_DETAILS);
  await Promise.all(Array.from({ length: 8 }, async () => {
    // One advisory that cannot be read is still an advisory: it stays in the list, unrated.
    for (let id = queue.shift(); id; id = queue.shift()) details.set(id, await ask(fetchImpl, `/v1/vulns/${encodeURIComponent(id)}`).catch(() => null));
  }));

  return sets.map((s) => s.packages.flatMap((p) => {
    const mine = known.get(`${s.ecosystem}\0${p.name}\0${p.version}`) || [];
    // The same hole is written by several lists, each naming the others: one of them is enough, the one with a severity.
    const seen = new Set();
    return mine.map((id) => ({ id, v: details.get(id) }))
      .filter(({ v }) => !v?.withdrawn)
      .map(({ id, v }) => ({ id, v, severity: v ? severityOf(v) : 'unrated' }))
      .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
      .filter(({ id, v }) => {
        const names = [id, ...(v?.aliases || [])];
        const again = names.some((n) => seen.has(n));
        names.forEach((n) => seen.add(n));
        return !again;
      })
      .map(({ id, v, severity }) => ({ name: p.name, version: p.version, severity, title: v?.summary || id, url: `https://osv.dev/vulnerability/${id}`, fixedIn: v ? fixedIn(v, p.name) : null }));
  }));
}

import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import tls from 'node:tls';
import { VERSION } from '../core/version.js';
import { lookupOfOurs, refuseNever, request } from '../core/outbound.js';

/**
 * HOW THE OTHERS WANT TO BE TOLD.
 *
 *   syslog  a line for each entry (RFC 5424, with CEF inside), on a connection of its own: what every system for security reads
 *   splunk  the HTTP Event Collector
 *   json    a list of entries, to any address
 *   otlp    OpenTelemetry over HTTP, in JSON: entries as logs, and measures and runs too
 *
 * An entry says what happened in the same words everywhere. The code of the project and what was asked of a model are
 * never in it: the ledger keeps the fingerprint of what was sent, and only that goes out.
 */
const TIMEOUT_MS = 10_000;
const HOST = os.hostname().replace(/[^\x21-\x7e]/g, '-').slice(0, 255) || '-';

const answered = (res) => {
  if (res.status >= 200 && res.status < 300) return res;
  throw new Error(res.status === 401 || res.status === 403 ? `it refused the key (${res.status})` : `it answered ${res.status}`);
};
const parsed = (text) => { try { return JSON.parse(text); } catch { return null; } };
/** `Bearer` is put in front for who pasted only the key. */
const keyed = (d) => (d.key ? { [d.header || 'authorization']: !d.header || /^authorization$/i.test(d.header) ? (/\s/.test(d.key) ? d.key : `Bearer ${d.key}`) : d.key } : {});
const send = async (d, url, body, headers = keyed(d)) => answered(await request('POST', url, { body, headers: { 'content-type': 'application/json', ...headers }, timeoutMs: TIMEOUT_MS, maxBytes: 200_000, ours: true }));
const under = (address, path) => { const u = new URL(address); u.pathname = `${u.pathname.replace(/\/$/, '')}${path}`; return u.href; };

/* ----------------------------------- syslog ----------------------------------- */

const inHead = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').replace(/[\\|]/g, '\\$&');
const inField = (v) => String(v ?? '').replace(/[\\=]/g, '\\$&').replace(/\r?\n/g, '\\n');
export function cefLine(e) {
  const fields = { rt: e.ts, externalId: e.id, suser: e.who, act: e.what, cs1Label: 'on', cs1: e.on, cs2Label: 'hash', cs2: e.hash, cs3Label: 'before', cs3: e.before, msg: e.detail == null ? '' : JSON.stringify(e.detail).slice(0, 4000) };
  return `CEF:0|ISL|ISL|${inHead(VERSION)}|${inHead(e.what)}|${inHead(e.title)}|${e.severity}|${Object.entries(fields).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${inField(v)}`).join(' ')}`;
}
const LOG_AUDIT = 13;
/** With its length in front, so a line can hold anything (RFC 6587). */
export function syslogFrame(e) {
  const level = e.severity >= 7 ? 4 : e.severity >= 5 ? 5 : 6; // warning, notice, information
  const line = Buffer.from(`<${LOG_AUDIT * 8 + level}>1 ${new Date(e.ts).toISOString()} ${HOST} isl - ${e.record} - ${cefLine(e)}`);
  return Buffer.concat([Buffer.from(`${line.length} `), line]);
}
/** Syslog never says "received". It is sent when the whole of it was taken and the connection closed without a complaint. */
function overSocket(address, bytes) {
  const url = new URL(address);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const safe = url.protocol === 'syslog+tls:';
  refuseNever(host);
  const to = { host, port: Number(url.port) || (safe ? 6514 : 514), lookup: lookupOfOurs(host) };
  return new Promise((resolve, reject) => {
    const socket = safe ? tls.connect({ ...to, ...(net.isIP(host) ? {} : { servername: host }) }) : net.connect(to);
    const timer = setTimeout(() => socket.destroy(new Error('no answer in time')), TIMEOUT_MS);
    socket.once(safe ? 'secureConnect' : 'connect', () => socket.end(bytes, () => setTimeout(() => socket.destroy(), 1000).unref()));
    socket.on('data', () => {});
    socket.once('error', (e) => { clearTimeout(timer); reject(e); });
    socket.once('close', () => { clearTimeout(timer); resolve(); });
  });
}

/* ------------------------------- OpenTelemetry ------------------------------- */

const value = (v) => (typeof v === 'boolean' ? { boolValue: v } : Number.isInteger(v) ? { intValue: String(v) } : typeof v === 'number' ? { doubleValue: v } : { stringValue: typeof v === 'string' ? v : JSON.stringify(v) });
const attributes = (o) => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([key, v]) => ({ key, value: value(v) }));
const nano = (ms) => `${Math.round(ms)}000000`;
const RESOURCE = { attributes: attributes({ 'service.name': 'isl', 'service.version': VERSION, 'host.name': HOST }) };
const SCOPE = { name: 'isl', version: VERSION };
const idOf = (length, ...what) => crypto.createHash('sha256').update(what.join('|')).digest('hex').slice(0, length);

const logRecord = (e) => ({
  timeUnixNano: nano(e.ts), severityNumber: e.severity >= 7 ? 13 : e.severity >= 5 ? 10 : 9, severityText: e.severity >= 7 ? 'WARN' : 'INFO',
  body: { stringValue: e.title }, attributes: attributes({ 'event.name': e.what, 'isl.record': e.record, 'isl.id': e.id, 'user.name': e.who, 'isl.on': e.on, 'isl.detail': e.detail, 'isl.hash': e.hash, 'isl.hash.before': e.before }),
});
export const otlpLogs = (events) => ({ resourceLogs: [{ resource: RESOURCE, scopeLogs: [{ scope: SCOPE, logRecords: events.map(logRecord) }] }] });

/** A counter only grows: it is sent as a sum, so whoever draws it can make a rate of it. */
export function otlpMetrics(figures, project, now = Date.now()) {
  const metrics = figures.map(({ name, kind, help, points }) => {
    const dataPoints = points.map(([labels, v]) => ({ timeUnixNano: nano(now), asDouble: v, attributes: attributes({ ...(name.startsWith('isl_') ? { project } : {}), ...labels }) }));
    return { name, description: help, ...(kind === 'counter' ? { sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints } } : { gauge: { dataPoints } }) };
  });
  return { resourceMetrics: [{ resource: RESOURCE, scopeMetrics: [{ scope: SCOPE, metrics }] }] };
}

/** One trace for each run, one span for each of its phases. Numbers and states: not a title, which would tell what the project is about. */
export function otlpTraces(runs, project) {
  const spans = runs.flatMap((r) => {
    const traceId = idOf(32, project.id, r.id, r.startedAt);
    const root = idOf(16, 'run', project.id, r.id);
    const span = (spanId, name, from, to, failed, more, parentSpanId) => ({ traceId, spanId, ...(parentSpanId ? { parentSpanId } : {}), name, kind: 1, startTimeUnixNano: nano(from), endTimeUnixNano: nano(Math.max(from, to ?? from)), attributes: attributes(more), status: failed ? { code: 2 } : { code: 1 } });
    return [
      span(root, 'run', r.startedAt, r.finishedAt, r.status === 'error', { 'isl.project': project.name, 'isl.run.id': r.id, 'isl.run.status': r.status, 'isl.run.trigger': r.trigger, 'isl.run.score': r.score, 'isl.run.files': r.files, 'gen_ai.usage.input_tokens': r.tokensIn, 'gen_ai.usage.output_tokens': r.tokensOut, 'isl.commit': r.commitSha }),
      ...r.phases.map((p) => span(idOf(16, 'phase', project.id, p.id), p.phase, p.startedAt, p.finishedAt ?? r.finishedAt, p.status === 'error', { 'isl.phase.status': p.status, 'isl.phase.score': p.score }, root)),
    ];
  });
  return { resourceSpans: [{ resource: RESOURCE, scopeSpans: [{ scope: SCOPE, spans }] }] };
}
/** It can take a part and refuse the rest. Sending the same again would be refused again: it is said, and we go on. */
async function otlp(d, path, body) {
  const partial = parsed((await send(d, under(d.address, path), JSON.stringify(body))).text)?.partialSuccess;
  const refused = Number(partial?.rejectedLogRecords || partial?.rejectedDataPoints || partial?.rejectedSpans || 0);
  return refused ? { refused, why: String(partial.errorMessage || '').slice(0, 200) } : {};
}

/* ------------------------------------- all ------------------------------------- */

export const KINDS = {
  syslog: { schemes: ['syslog:', 'syslog+tls:'], entries: (d, events) => overSocket(d.address, Buffer.concat(events.map(syslogFrame))) },
  splunk: {
    schemes: ['http:', 'https:'],
    entries: async (d, events) => {
      const at = new URL(d.address).pathname === '/' ? under(d.address, '/services/collector/event') : d.address;
      const body = events.map((e) => JSON.stringify({ time: e.ts / 1000, host: HOST, source: 'isl', sourcetype: `isl:${e.record}`, event: e })).join('\n');
      const said = parsed((await send(d, at, body, { authorization: `Splunk ${d.key}` })).text);
      if (said?.code) throw new Error(`it answered: ${String(said.text).slice(0, 200)}`);
    },
  },
  json: { schemes: ['http:', 'https:'], entries: (d, events) => send(d, d.address, JSON.stringify(events)) },
  otlp: {
    schemes: ['http:', 'https:'],
    entries: (d, events) => otlp(d, '/v1/logs', otlpLogs(events)),
    metrics: (d, ...what) => otlp(d, '/v1/metrics', otlpMetrics(...what)),
    runs: (d, ...what) => otlp(d, '/v1/traces', otlpTraces(...what)),
  },
};

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
await import('../src/core/reviewQueue.js');
const { db, openProjectDb, closeProjectDb } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { createProject } = await import('../src/platform/projects.js');
const { appendEgress, audit, getPlatformSetting, listAudit, sealAuditSegment } = await import('../src/platform/platformDb.js');
const { addForwarding, changeForwarding, forward, listForwarding, removeForwarding, tryForwarding } = await import('../src/connect/forwarding.js');
const { pointTo } = await import('../src/platform/secretBox.js');
const { cefLine, syslogFrame, otlpTraces } = await import('../src/connect/forwardFormats.js');

/** The record goes to real servers of this computer, which say yes, say no, or are not there. */
setActiveProjectConfig(resolveProjectConfig(createProject({ name: 'Shop', codePath: tempDir('forward-code') })));
openProjectDb(path.join(tempDir('forward-db'), 'project.db'));

const got = [];
let answer = () => [200, '{}'];
const web = http.createServer((req, res) => {
  const parts = [];
  req.on('data', (c) => parts.push(c)).on('end', () => { const seen = { url: req.url, headers: req.headers, body: Buffer.concat(parts).toString() }; got.push(seen); const [status, text] = answer(seen); res.writeHead(status, { 'content-type': 'application/json' }); res.end(text); });
});
await new Promise((r) => { web.keepAliveTimeout = 0; web.listen(0, '127.0.0.1', r); });
const at = `http://127.0.0.1:${web.address().port}`;
const lines = [];
const wire = net.createServer((s) => { const parts = []; s.on('data', (c) => parts.push(c)).on('end', () => { let rest = Buffer.concat(parts); while (rest.length) { const gap = rest.indexOf(32); const n = Number(rest.subarray(0, gap)); lines.push(rest.subarray(gap + 1, gap + 1 + n).toString()); rest = rest.subarray(gap + 1 + n); } }).on('error', () => {}); });
await new Promise((r) => { wire.keepAliveTimeout = 0; wire.listen(0, '127.0.0.1', r); });
after(() => { web.close(); web.closeAllConnections(); wire.close(); closeProjectDb(); });
beforeEach(() => { for (const d of listForwarding()) removeForwarding(d.id, 'boss'); got.length = 0; lines.length = 0; answer = () => [200, '{}']; });
const bodies = () => got.map((g) => JSON.parse(g.body));
const only = () => listForwarding()[0];
const outside = (over = {}) => appendEgress({ purpose: 'implement', provider: 'openai-compatible', model: 'm', host: 'api.example.com', destination: 'remote', payloadSha: 'abc', payload: 'THE SOURCE CODE', masked: 2, ...over });

test('each entry arrives once, with its hash and the one before, and never the code', async () => {
  addForwarding({ kind: 'json', name: 'SIEM', address: `${at}/in`, key: 'k1', sends: ['audit', 'egress'] }, 'boss');
  audit('user.updated', { actor: 'boss@example.test', target: 'someone', detail: { role: 'viewer' } });
  outside({ decision: 'deny', reason: 'not approved' });
  await forward();
  const [record, ledger] = bodies();
  const mine = record.find((e) => e.what === 'user.updated');
  assert.deepEqual([mine.record, mine.who, mine.on, mine.detail, mine.severity], ['audit', 'boss@example.test', 'someone', { role: 'viewer' }, 5]);
  assert.ok(record.every((e, i) => !i || e.before === record[i - 1].hash), 'the chain can be followed by who receives it');
  assert.deepEqual([ledger[0].what, ledger[0].on, ledger[0].severity, ledger[0].detail.peopleHidden, ledger[0].detail.sha256], ['model_call.deny', 'api.example.com', 7, 2, 'abc']);
  assert.ok(!got.some((g) => g.body.includes('SOURCE CODE')));
  assert.equal(got[0].headers.authorization, 'Bearer k1');
  const n = got.length;
  await forward();
  assert.equal(got.length, n, 'nothing new, nothing sent');
  assert.deepEqual([only().waiting, only().error, only().lost, only().hasKey, 'key' in only()], [0, null, 0, true, false]);
});

test('what a service that was down missed goes when it is back', async () => {
  addForwarding({ kind: 'json', name: 'SIEM', address: at, sends: ['audit'] }, 'boss');
  answer = () => [503, 'busy'];
  audit('one'); audit('two');
  await forward();
  assert.deepEqual([only().error, only().waiting >= 2], ['it answered 503', true]);
  const tries = got.length;
  await forward();
  assert.equal(got.length, tries, 'it is left alone for a while');
  answer = () => [200, ''];
  got.length = 0;
  await forward({ now: true });
  assert.deepEqual(bodies()[0].map((e) => e.what).slice(-2), ['one', 'two']);
  assert.deepEqual([only().error, only().waiting], [null, 0]);
});

test('entries moved to a file before they left are counted, and it is written down', async () => {
  addForwarding({ kind: 'json', name: 'SIEM', address: at, sends: ['audit'] }, 'boss');
  audit('never.sent'); audit('never.sent');
  const upTo = listAudit(1)[0].id;
  sealAuditSegment({ upToId: upTo });
  await forward();
  assert.ok(only().lost >= 2, String(only().lost));
  assert.equal(listAudit(1)[0].action, 'forwarding.gap');
  assert.ok(!got.some((g) => g.body.includes('never.sent')));
});

test('a new destination starts from now, or from what is still here', async () => {
  audit('from.before');
  addForwarding({ kind: 'json', name: 'new', address: `${at}/new`, sends: ['audit'] }, 'boss');
  addForwarding({ kind: 'json', name: 'old', address: `${at}/old`, sends: ['audit'], fromTheStart: true }, 'boss');
  await forward();
  const seen = (url) => got.filter((g) => g.url === url).some((g) => g.body.includes('from.before'));
  assert.deepEqual([seen('/new'), seen('/old')], [false, true]);
  assert.deepEqual(listForwarding().map((d) => d.lost), [0, 0]);
});

test('syslog: each line with its length, the severity and the fields in their place', async () => {
  const d = addForwarding({ kind: 'syslog', name: 'collector', address: `syslog://127.0.0.1:${wire.address().port}`, sends: ['audit', 'egress'] }, 'boss');
  audit('login.failed', { actor: 'a=b|c', target: 'x\ny', detail: { why: 'wrong' } });
  outside();
  await forward();
  assert.equal(listForwarding().find((x) => x.id === d.id).error, null);
  await new Promise((r) => { setTimeout(r, 50); });
  const line = lines.find((l) => l.includes('login.failed'));
  assert.match(line, /^<108>1 \d{4}-\d\d-\d\dT[\d:.]+Z \S+ isl - audit - CEF:0\|ISL\|ISL\|[\d.]+\|login\.failed\|login failed\|7\|rt=\d+ externalId=\d+ suser=a\\=b\|c act=login\.failed cs1Label=on cs1=x\\ny cs2Label=hash cs2=\w{64}/);
  assert.ok(lines.some((l) => l.startsWith('<110>1') && l.includes('cs1=api.example.com')));
  const e = { record: 'audit', id: 1, ts: 0, who: 'è', what: 'a|b\\c', title: 't', severity: 3 };
  assert.match(cefLine(e), /\|a\\\|b\\\\c\|t\|3\|/);
  const frame = syslogFrame(e);
  assert.equal(Number(frame.subarray(0, frame.indexOf(32))), frame.length - frame.indexOf(32) - 1, 'bytes, not letters');
});

test('Splunk: its own address, its own key, and its no inside a yes', async () => {
  assert.throws(() => addForwarding({ kind: 'splunk', name: 's', address: at, sends: ['audit'] }, 'boss'), /wants a key/);
  addForwarding({ kind: 'splunk', name: 's', address: at, key: 'hec', sends: ['audit'] }, 'boss');
  answer = () => [200, '{"text":"Success","code":0}'];
  audit('one');
  await forward();
  assert.deepEqual([got[0].url, got[0].headers.authorization], ['/services/collector/event', 'Splunk hec']);
  const last = JSON.parse(got[0].body.split('\n').at(-1));
  assert.deepEqual([last.sourcetype, last.event.what], ['isl:audit', 'one']);
  answer = () => [200, '{"text":"Incorrect index","code":7}'];
  audit('two');
  await forward();
  assert.match(only().error, /Incorrect index/);
});

test('OpenTelemetry: entries, measures and runs, each at its address', async () => {
  const start = Date.now() - 5000;
  addForwarding({ kind: 'otlp', name: 'collector', address: `${at}/otlp`, header: 'api-key', key: 'k2', sends: ['audit', 'metrics', 'runs'], fromTheStart: true }, 'boss');
  const run = Number(db.prepare("INSERT INTO iterations (status, trigger, plan_title, total_score, tokens_in, started_at, finished_at) VALUES ('committed', 'loop', 'A SECRET PLAN', 88, 1200, ?, ?)").run(start, start + 4000).lastInsertRowid);
  db.prepare("INSERT INTO phases (iteration_id, phase, status, score, started_at, finished_at) VALUES (?, 'review', 'ok', 90, ?, ?)").run(run, start + 1000, start + 2000);
  answer = ({ url }) => [200, url.endsWith('logs') ? '{"partialSuccess":{"rejectedLogRecords":"1","errorMessage":"too old"}}' : '{}'];
  await forward();
  assert.deepEqual(got.map((g) => g.url).sort(), ['/otlp/v1/logs', '/otlp/v1/metrics', '/otlp/v1/traces']);
  assert.ok(got.every((g) => g.headers['api-key'] === 'k2' && !g.headers.authorization && !g.body.includes('SECRET PLAN')));
  const body = (what) => JSON.parse(got.find((g) => g.url.endsWith(what)).body);
  const spans = body('traces').resourceSpans[0].scopeSpans[0].spans;
  assert.deepEqual(spans.map((s) => [s.name, s.parentSpanId ?? null]), [['run', null], ['review', spans[0].spanId]]);
  assert.ok(/^[0-9a-f]{32}$/.test(spans[0].traceId) && /^[0-9a-f]{16}$/.test(spans[0].spanId) && spans[1].traceId === spans[0].traceId);
  assert.equal(spans[0].startTimeUnixNano, `${start}000000`);
  const total = body('metrics').resourceMetrics[0].scopeMetrics[0].metrics.find((m) => m.name === 'isl_iterations_total');
  assert.deepEqual([total.sum.isMonotonic, total.sum.dataPoints[0].asDouble, total.sum.dataPoints[0].attributes[0]], [true, 1, { key: 'project', value: { stringValue: 'Shop' } }]);
  assert.equal(only().error, null, 'what it refused would be refused again');
  got.length = 0;
  await forward();
  assert.deepEqual(got, [], 'the run is sent once, and the measures not twice in a minute');
  assert.equal(otlpTraces([], { id: 'x' }).resourceSpans[0].scopeSpans[0].spans.length, 0);
});

test('the key of one address does not follow to another, and what makes no sense is refused', async () => {
  const d = addForwarding({ kind: 'json', name: 'SIEM', address: at, key: 'the first key', sends: ['audit'] }, 'boss');
  assert.throws(() => changeForwarding(d.id, { address: 'https://elsewhere.example.com' }, 'boss'), /write the key again/);
  assert.equal(changeForwarding(d.id, { name: 'Other', on: false }, 'boss').name, 'Other');
  assert.ok(!JSON.stringify(getPlatformSetting('forwarding')).includes('the first key'));
  const far = addForwarding({ kind: 'json', name: 'Far', address: 'https://siem.example.com:8443/a', key: 'k3', sends: ['audit'], on: false }, 'boss');
  assert.throws(() => changeForwarding(far.id, { address: 'http://siem.example.com:8443/a' }, 'boss'), /without encryption/);
  assert.equal(changeForwarding(far.id, { address: 'http://siem.example.com:8443/a', key: 'k4' }, 'boss').inTheClear, true, 'who writes the key again knows');
  removeForwarding(far.id, 'boss');
  assert.ok(!listAudit(3).some((r) => String(r.detail).includes('the first key')));
  audit('while.off');
  await forward();
  assert.equal(got.length, 0);
  for (const [body, why] of [
    [{ kind: 'ftp' }, /kind must be/], [{ kind: 'constructor', name: 'x' }, /kind must be/], [{ kind: 'json', name: ' ' }, /name/], [{ kind: 'json', name: 'x', address: 'ftp://a' }, /must start with/],
    [{ kind: 'syslog', name: 'x', address: 'https://a' }, /syslog/], [{ kind: 'json', name: 'x', address: 'https://u:p@a.example' }, /in its field/],
    [{ kind: 'json', name: 'x', address: at, sends: ['metrics'] }, /Choose what/], [{ kind: 'json', name: 'x', address: at, sends: ['audit'], header: 'a b' }, /header/],
  ]) assert.throws(() => addForwarding(body, 'boss'), why, JSON.stringify(body));
  for (const id of ['nothing', '__proto__']) { assert.throws(() => changeForwarding(id, {}, 'boss'), /not there/); await assert.rejects(tryForwarding(id), /not there/); }
});

test('a try says what went wrong, and the keys of a cloud machine are out of reach', async () => {
  const d = addForwarding({ kind: 'json', name: 'SIEM', address: at, sends: ['audit'] }, 'boss');
  assert.deepEqual(await tryForwarding(d.id), { ok: true });
  assert.equal(bodies()[0][0].record, 'test');
  answer = () => [401, ''];
  assert.deepEqual(await tryForwarding(d.id), { ok: false, error: 'it refused the key (401)' });
  for (const [kind, address] of [['json', 'http://169.254.169.254/x'], ['syslog', 'syslog://169.254.169.254:80']]) {
    const bad = addForwarding({ kind, name: kind, address, sends: ['audit'] }, 'boss');
    assert.match((await tryForwarding(bad.id)).error, /inside this network/);
  }
});

test('a key that the vault does not give stops its own destination only', async () => {
  addForwarding({ kind: 'json', name: 'Vaulted', address: `${at}/a`, key: pointTo('vault:team/siem#key'), sends: ['audit'] }, 'boss');
  addForwarding({ kind: 'json', name: 'Plain', address: `${at}/b`, key: 'written here', sends: ['audit'] }, 'boss');
  audit('something');
  await forward({ now: true });
  assert.deepEqual(got.map((g) => g.url), ['/b'], 'and nothing leaves without its key');
  const [vaulted, plain] = ['Vaulted', 'Plain'].map((n) => listForwarding().find((d) => d.name === n));
  assert.match(vaulted.error, /vault/i);
  assert.deepEqual([vaulted.keyInVault, vaulted.waiting > 0, plain.error, plain.keyInVault], ['vault:team/siem#key', true, null, null]);
});

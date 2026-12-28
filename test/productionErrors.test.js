import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outside, TOKEN } from './outsideServer.js';
import { db } from '../src/db.js';
import { getFeature, listFeatures } from '../src/db_iteration.js';
import { addTracker, listTrackers, lookAt, outsideItems, takeHeld } from '../src/connect/trackers.js';
import { fileOfProject } from '../src/connect/errorReport.js';
import { listEgress } from '../src/platform/platformDb.js';

/** The errors Sentry and Datadog count, against a server that answers like them. */
const w = outside('production');
const { answers, sent, doneOnBranch, release } = w;
const HOUR = 3_600_000;
const connect = (kind, place, more = {}) => addTracker({ kind, site: `http://${w.host}`, place, token: TOKEN, ...more });
const ISSUES = 'GET /api/0/organizations/acme/issues/';
const EVENTS = 'GET /api/0/organizations/acme/events/';
const issue = (id, count, more = {}) => ({ id: String(id), shortId: `SHOP-${id}`, permalink: `https://sentry.example/${id}`, title: 'TypeError: total is undefined', count: String(count), userCount: 4, firstSeen: '2026-12-01T10:00:00Z', lastSeen: new Date().toISOString(), ...more });
const total = (n) => ({ data: [{ 'count()': n }] });

function sentryThere(issues) {
  w.fresh();
  answers['GET /api/0/projects/acme/shop/'] = { id: '77' };
  answers[ISSUES] = issues;
  answers[EVENTS] = total(300);
}

test('an error becomes work when it happens often enough, with the file it is in and without who it happened to', async () => {
  sentryThere([issue(1, 40), issue(2, 3)]);
  w.commit('b.js', '1;\n');
  answers['GET /api/0/organizations/acme/issues/1/events/latest/'] = {
    release: { version: 'shop@1.4.0' },
    entries: [{ type: 'exception', data: { values: [{ type: 'TypeError', value: 'no cart for ann.smith@shop-mail.it', stacktrace: { frames: [
      { filename: 'node_modules/lib/index.js', lineNo: 9, inApp: false }, { filename: 'webpack:///./b.js', lineNo: 3, function: 'pay', inApp: true }, { filename: '/usr/app/a.js?v=2', lineNo: 7, function: 'sum', inApp: true },
    ] } }] } }],
  };
  const t = await connect('sentry', 'acme/shop', { label: 'live' });
  assert.deepEqual([t.lately, t.ask, t.requests, t.least, t.watch], [300, true, false, 10, true], 'whoever connects it is told what it finds: an environment written wrong finds nothing');
  const [listed] = listTrackers();
  assert.equal(JSON.stringify(listed).includes(TOKEN), false);

  assert.equal((await lookAt(t.id)).taken, 0, 'nobody has read it yet');
  const asked = sent(ISSUES).at(-1).query;
  assert.deepEqual([asked.get('project'), asked.get('environment'), asked.get('sort')], ['77', 'live', 'freq']);
  const [held, ...others] = outsideItems();
  assert.equal(others.length, 0, 'three times in a day is not enough');
  assert.equal(held.state, 'held', 'what an error says can be what a visitor typed');
  assert.equal(held.title, 'Production: TypeError: total is undefined (SHOP-1)');
  assert.match(held.text, /^Target: a\.js\n/, 'the last call that is in this project');
  assert.match(held.text, /Seen 40 times in the last day, by 4 people/);
  assert.match(held.text, /Environment: live\. Version: shop@1\.4\.0\./);
  assert.match(held.text, /a\.js:7 sum\nb\.js:3 pay/, 'the last one first');
  assert.match(held.text, /no cart for MASKED_/, 'who it happened to is not needed to correct it');
  assert.doesNotMatch(held.text, /ann\.smith/);

  takeHeld(held.id);
  const [feature] = listFeatures();
  assert.deepEqual([feature.source, feature.priority], ['error', 80]);
  assert.match(feature.description, /Counted in production/);
  assert.equal((await lookAt(t.id)).taken, 0, 'known already');
});

test('an error is closed when the correction is out, and comes back only if it goes on happening', async () => {
  sentryThere([issue(1, 40)]);
  w.git(['checkout', '-q', 'agents/auto-improve']); w.git(['merge', '-q', '--ff-only', 'main']); w.git(['checkout', '-q', 'main']);
  answers['GET /api/0/organizations/acme/issues/1/events/latest/'] = 500;
  const t = await connect('sentry', 'acme/shop', { ask: false });
  assert.equal((await lookAt(t.id)).taken, 1, 'without the calls it is still worth knowing');
  const [feature] = listFeatures();
  doneOnBranch(feature.id);
  assert.equal((await lookAt(t.id, { onlyAnswer: true })).answered, 0, 'not out yet');
  release();
  answers['PUT /api/0/organizations/acme/issues/1/'] = {};
  answers['POST /api/0/organizations/acme/issues/1/notes/'] = {};
  assert.equal((await lookAt(t.id, { onlyAnswer: true })).answered, 1);
  assert.deepEqual(sent('PUT /api/0/organizations/acme/issues/1/')[0].body, { status: 'resolved' });
  assert.equal(listEgress(5).some((e) => e.purpose === 'tracker' && e.provider === 'sentry'), true);

  assert.equal((await lookAt(t.id)).taken, 0, 'pages that were already open still have the old code');
  db.prepare('UPDATE outside_items SET answered_at = ?').run(Date.now() - 2 * HOUR);
  assert.equal((await lookAt(t.id)).taken, 1);
  assert.equal(getFeature(feature.id).status, 'pending');
});

test('the first look at an old application does not fill the backlog', async () => {
  sentryThere(Array.from({ length: 30 }, (_, i) => issue(i + 1, 900 - i)));
  const t = await connect('sentry', 'acme/shop', { least: 1, ask: false });
  assert.equal((await lookAt(t.id)).taken, 10);
  assert.equal((await lookAt(t.id)).taken, 10, 'the next ones at the next look');
});

test('Datadog: the service, the environment, and both kinds of key', async () => {
  w.fresh();
  const SEARCH = 'POST /api/v2/error-tracking/issues/search';
  const at = Date.now();
  answers[SEARCH] = {
    data: [{ id: 'aaaa1111-x', attributes: { total_count: 50, impacted_users: 2 }, relationships: { issue: { data: { id: 'aaaa1111-x', type: 'issue' } } } }],
    included: [{ id: 'aaaa1111-x', type: 'issue', attributes: { error_type: 'ValueError', error_message: 'bad total', file_path: 'src/gone/a.js', function_name: 'sum', first_seen: at - 9 * HOUR, last_seen: at, last_seen_version: '2.0' } }],
  };
  await assert.rejects(connect('datadog', 'web/shop'), /name of the service/);
  const t = await connect('datadog', 'shop-api', { ask: false });
  assert.equal(t.lately, 50);
  assert.equal(sent(SEARCH)[0].headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(sent(SEARCH)[0].body.data.attributes.query, 'service:shop-api env:production');
  assert.equal(listEgress(50).filter((e) => e.provider === 'datadog').length, 0, 'a question sends nothing of the project');
  assert.equal((await lookAt(t.id)).taken, 1);
  const [feature] = listFeatures();
  assert.equal(feature.title, 'Production: ValueError: bad total (aaaa1111)');
  assert.match(feature.description, /Target: a\.js/);
  doneOnBranch(feature.id); release();
  answers['PUT /api/v2/error-tracking/issues/aaaa1111-x/state'] = {};
  assert.equal((await lookAt(t.id, { onlyAnswer: true })).answered, 1);

  await connect('datadog', 'shop-web', { token: 'not-a-key not-an-app-key' });
  assert.deepEqual([sent(SEARCH).at(-1).headers['dd-api-key'], sent(SEARCH).at(-1).headers['dd-application-key']], ['not-a-key', 'not-an-app-key']);
});

test('the file of a call is found however the service writes it', () => {
  const files = new Set(['src/a.js', 'a.js', 'lib/x/b.py']);
  assert.equal(fileOfProject('webpack:///./src/a.js?1f', files), 'src/a.js', 'the longest match, not the shortest');
  assert.equal(fileOfProject('https://shop.example/src/a.js', files), 'src/a.js');
  assert.equal(fileOfProject('C:\\app\\lib\\x\\b.py', files), 'lib/x/b.py');
  assert.equal(fileOfProject('node_modules/z.js', files), null);
  assert.equal(fileOfProject(null, files), null);
});

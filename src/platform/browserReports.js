import crypto from 'node:crypto';
import { redactText } from '../core/egress.js';
import { VERSION } from '../core/version.js';
import { audit, getPlatformSetting, pdb, setPlatformSetting } from './platformDb.js';

/**
 * WHAT GOES WRONG IN THE BROWSERS OF WHO USES ISL.
 *
 * The log of the server knows nothing of a page that broke, or that took ten seconds to open on the network of one office: it
 * is known only by who was there, and they rarely write. Here the pages say it themselves. What happened, on which page and
 * how many times: what was written on it is left out, and so is who was looking. How many people it happened to is counted with
 * marks made with a key of this ISL, and not with their names.
 */
pdb.exec(`
CREATE TABLE IF NOT EXISTS browser_reports (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  page       TEXT NOT NULL,
  what       TEXT NOT NULL,
  detail     TEXT NOT NULL,
  version    TEXT NOT NULL,
  browsers   TEXT NOT NULL,
  people     TEXT NOT NULL,
  times      INTEGER NOT NULL,
  slowest_ms INTEGER NOT NULL,
  first_at   INTEGER NOT NULL,
  last_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_browser_reports_last ON browser_reports(last_at);
`);

const KEY = 'browser.reports';
const DAY = 86_400_000;
const KEPT = 30 * DAY;
const MOST = 300; // different things: the same one again is counted, not kept twice
const AT_ONCE = 20;
const A_MINUTE = 60; // from one person: a page that breaks at every redraw does not fill the table
const PEOPLE = 200;
const KINDS = ['error', 'opening', 'answer', 'freeze'];

export const reportsWanted = () => getPlatformSetting(KEY, {})?.on !== false;

/** Without what may be somebody's: addresses of email, what was asked in an address, and whatever looks like a key. */
const clean = (text, most) => redactText(text
  .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '…@…')
  .replace(/([a-z]+:\/\/[^\s?#)'"]*)[?#][^\s)'"]*/gi, '$1')).text.replace(/[^\P{C}\n]/gu, ' ').trim().slice(0, most);

/**
 * The words of an error, without what they are about: an error quotes a piece of what it was reading, whatever it was. From the first
 * quote on nothing is kept, because where a quote ends cannot be known: there may be others inside, and long ones are cut. The names of the
 * code stay, where the browser puts them, and an apostrophe is not a quote. A few sentences say the value without any quote.
 */
const NAME = /\b(reading|setting|property|access|execute|construct|on|of) '([\w$]{1,40})'/g;
const BARE = [
  [/\bJSON\b/, 'What arrived was not the JSON that was expected'], [/invalid regular expression/i, 'Invalid regular expression'],
  [/cannot convert\b/i, 'Cannot convert a value'], [/failed to parse url/i, 'Not an address'],
];
const said = (text) => {
  const words = String(text ?? '').slice(0, 2000);
  return BARE.find(([sign]) => sign.test(words))?.[1]
    ?? clean(words.replace(/[‹›]/g, ' ').replace(NAME, '$1 ‹$2›').replace(/(["`“„«]|(?<!\w)['‘])[^]*$/, '…').replace(/[‹›]/g, "'"), 300);
};

/** Of where it happened only the steps, each with its file: the first lines are the words of the error again. */
const STEP = /^\s*(?:at (?:[\w$.<>[\] ]{1,120} \(\S{1,300}:\d+:\d+\)|\S{1,300}:\d+:\d+|[\w$.]{1,80})|[\w$./<>*]{0,120}@\S{1,300}:\d+:\d+|https?:\/\/\S{1,300}:\d+)\s*$/;
const steps = (text) => clean(String(text ?? '').slice(0, 8000).split('\n').filter((line) => STEP.test(line)).join('\n'), 2000);

/** `/api/iterations/42/diff` and `/api/iterations/43/diff` are the same request. */
const shapeOf = (address) => {
  const [where] = String(address ?? '').slice(0, 400).split(/[?#]/);
  return where.startsWith('/api/') ? where.split('/').slice(0, 7).map((part) => (/^[a-z][a-z-]{0,39}$/.test(part) || !part ? part : ':id')).join('/') : '';
};

const BROWSERS = [['Edge', /\bEdg\//], ['Opera', /\bOPR\//], ['Firefox', /\bFirefox\//], ['Chrome', /\bChrome\//], ['Safari', /\bSafari\//]];
const browserOf = (agent) => BROWSERS.find(([, sign]) => sign.test(agent ?? ''))?.[0] ?? 'another';

let salt = null; // of this computer, and it never leaves it
const markOf = (person) => {
  if (!salt) { salt = getPlatformSetting(`${KEY}.salt`, null); if (!salt) setPlatformSetting(`${KEY}.salt`, salt = crypto.randomBytes(16).toString('hex')); }
  return crypto.createHmac('sha256', salt).update(String(person)).digest('hex').slice(0, 10);
};

const minutes = new Map(); // person → { from, times }
function roomFor(person, now) {
  if (minutes.size > 1000) minutes.clear();
  let m = minutes.get(person);
  if (!m || now - m.from > 60_000) minutes.set(person, m = { from: now, times: 0 });
  return ++m.times <= A_MINUTE;
}

const first = (list, one, most) => (list.includes(one) || list.length >= most ? list : [...list, one]);

/** What a page has seen go wrong. @returns {{on: boolean}} whether to go on telling */
export function takeReports(list, { person, agent }) {
  if (!reportsWanted()) return { on: false };
  const now = Date.now();
  for (const r of (Array.isArray(list) ? list : []).slice(0, AT_ONCE)) {
    if (!r || !KINDS.includes(r.kind) || !/^[a-z][a-z-]{0,39}$/.test(String(r.page))) continue;
    const what = r.kind === 'error' ? said(r.what) : r.kind === 'answer' ? shapeOf(r.what) : '';
    if (!what && (r.kind === 'error' || r.kind === 'answer')) continue;
    if (!roomFor(person, now)) break;
    const detail = r.kind === 'error' ? steps(r.detail) : '';
    const ms = Math.min(Math.max(Math.round(Number(r.ms)) || 0, 0), 600_000);
    const id = crypto.createHash('sha256').update([r.kind, r.page, what].join('\n')).digest('hex').slice(0, 16);
    const was = pdb.prepare('SELECT * FROM browser_reports WHERE id = ?').get(id);
    const browsers = JSON.stringify(first(JSON.parse(was?.browsers ?? '[]'), browserOf(agent), BROWSERS.length + 1));
    const people = JSON.stringify(first(JSON.parse(was?.people ?? '[]'), markOf(person), PEOPLE));
    if (was) pdb.prepare('UPDATE browser_reports SET times = times + 1, detail = ?, version = ?, browsers = ?, people = ?, slowest_ms = ?, last_at = ? WHERE id = ?').run(detail || was.detail, VERSION, browsers, people, Math.max(was.slowest_ms, ms), now, id);
    else pdb.prepare('INSERT INTO browser_reports (id, kind, page, what, detail, version, browsers, people, times, slowest_ms, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)').run(id, r.kind, r.page, what, detail, VERSION, browsers, people, ms, now, now);
  }
  pdb.prepare('DELETE FROM browser_reports WHERE last_at < ? OR id NOT IN (SELECT id FROM browser_reports ORDER BY last_at DESC LIMIT ?)').run(now - KEPT, MOST);
  return { on: true };
}

/** For who looks after ISL, the latest first. */
export function browserReports() {
  const rows = pdb.prepare('SELECT * FROM browser_reports WHERE last_at >= ? ORDER BY last_at DESC').all(Date.now() - KEPT);
  return {
    on: reportsWanted(), days: KEPT / DAY,
    list: rows.map((r) => ({
      id: r.id, kind: r.kind, page: r.page, what: r.what, detail: r.detail, version: r.version, browsers: JSON.parse(r.browsers),
      people: JSON.parse(r.people).length, times: r.times, slowestMs: r.slowest_ms, firstAt: r.first_at, lastAt: r.last_at,
    })),
  };
}

/** Put away, because they were looked at: the one that happens again comes back. */
export function forgetReports(ids, { by }) {
  const gone = pdb.prepare('DELETE FROM browser_reports WHERE id = ?');
  const reports = (Array.isArray(ids) ? ids : []).slice(0, MOST).reduce((n, id) => n + gone.run(String(id)).changes, 0);
  if (reports) audit('browser-reports.cleared', { actor: by, detail: { reports } });
  return browserReports();
}

export function chooseReports(on, { by }) {
  setPlatformSetting(KEY, { on: !!on });
  audit('browser-reports.setting', { actor: by, detail: { on: !!on } });
  return browserReports();
}

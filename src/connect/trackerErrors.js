import { clean, enc, list, segments, speaker } from './trackerTalk.js';

/**
 * What goes wrong in the running application, as Sentry and Datadog count it. Each kind of error is one entry: how often
 * it happened, where in the code, and whether nobody had ever seen it before.
 *
 * Here the label of the connection is the environment (production): one that was written wrong would find nothing, and
 * nothing looks like good news. So whoever connects is told how many errors the last two weeks had.
 */
const DAY = 86_400_000;
const time = (x) => { const n = typeof x === 'number' ? x : Date.parse(x); return Number.isFinite(n) ? n : null; };

/* ----------------------------------- Sentry ---------------------------------- */

const sentryTalk = speaker({ api: (site) => `${site}/api/0`, headers: (t) => ({ authorization: `Bearer ${t.token}` }) });
const org = (t) => `/organizations/${enc(t.place.split('/')[0])}`;
const where = async (t) => `project=${enc((await sentryTalk(t, 'GET', `/projects/${t.place.split('/').map(enc).join('/')}/`)).id)}${t.label ? `&environment=${enc(t.label)}` : ''}`;
const between = (from, to) => `start=${enc(new Date(from).toISOString())}&end=${enc(new Date(to).toISOString())}`;
const fromSentry = (i) => ({ key: String(i.id), ref: i.shortId || `#${i.id}`, url: i.permalink, title: i.title, place: i.culprit, times: Number(i.count) || 0, people: Number(i.userCount) || 0, firstSeen: time(i.firstSeen), lastSeen: time(i.lastSeen) });
const sentryIssues = async (t, query, period) => list(await sentryTalk(t, 'GET', `${org(t)}/issues/?${await where(t)}&query=${enc(query)}&${period}&sort=freq&limit=50`)).map(fromSentry);

export const sentry = {
  name: 'Sentry',
  site: 'https://sentry.io',
  errors: true,
  waits: true, // the text of an error can be what a visitor typed
  place: (s) => segments(s, 2) && s.split('/').length === 2,
  wrongPlace: 'Write the project as organisation/project.',
  open: (t) => sentryIssues(t, 'is:unresolved level:[error,fatal]', 'statsPeriod=24h'),
  /** Where in the code: the calls that led to it, the last one first. */
  detail: async (t, key) => {
    const e = await sentryTalk(t, 'GET', `${org(t)}/issues/${enc(key)}/events/latest/`);
    const thrown = list(e?.entries).filter((x) => x.type === 'exception').flatMap((x) => list(x.data?.values)).at(-1);
    const all = list(thrown?.stacktrace?.frames).filter((f) => f.filename || f.absPath);
    const ours = all.filter((f) => f.inApp);
    return {
      message: thrown ? [thrown.type, thrown.value].filter(Boolean).join(': ') : e?.title, version: e?.release?.shortVersion ?? e?.release?.version ?? null,
      calls: (ours.length ? ours : all).slice(-12).reverse().map((f) => ({ file: f.filename || f.absPath, line: f.lineNo ?? null, name: f.function ?? null })),
    };
  },
  finish: async (t, key, text) => {
    await sentryTalk(t, 'PUT', `${org(t)}/issues/${enc(key)}/`, { status: 'resolved' });
    await sentryTalk(t, 'POST', `${org(t)}/issues/${enc(key)}/notes/`, { text: clean(text) });
  },
  count: async (t, from, to) => Number(list((await sentryTalk(t, 'GET', `${org(t)}/events/?field=${enc('count()')}&dataset=errors&${await where(t)}&${between(from, to)}`))?.data)[0]?.['count()']) || 0,
  fresh: async (t, from) => (await sentryIssues(t, `is:unresolved firstSeen:>=${new Date(from).toISOString().slice(0, 19)}`, between(from, Date.now()))).filter((i) => i.firstSeen >= from),
};

/* ---------------------------------- Datadog ---------------------------------- */

const THEIRS = /(^|\.)(datadoghq\.(?:com|eu)|ddog-gov\.com)$/;
/** People know the address of the page; the programs ask at another one (`app.datadoghq.eu` → `api.datadoghq.eu`). */
const datadogApi = (site) => { const u = new URL(site); return THEIRS.test(u.hostname) ? `https://api.${u.hostname.replace(/^(?:app|api)\./, '')}` : site; };
/** One token of a service account, or the two keys Datadog had before them. */
const datadogKeys = (t) => { const [key, app] = t.token.split(/\s+/); return app ? { 'dd-api-key': key, 'dd-application-key': app } : { authorization: `Bearer ${key}` }; };
const datadogTalk = speaker({ api: datadogApi, headers: datadogKeys });

async function datadogErrors(t, from, to, states = null) {
  const query = [`service:${t.place}`, t.label && `env:${t.label}`].filter(Boolean).join(' ');
  const got = await datadogTalk(t, 'POST', '/api/v2/error-tracking/issues/search?include=issue', { data: { type: 'search_request', attributes: { query, from, to, persona: 'ALL', order_by: 'TOTAL_COUNT', ...(states ? { states } : {}) } } }, { reads: true });
  const about = new Map(list(got?.included).filter((x) => x.type === 'issue').map((x) => [x.id, x.attributes ?? {}]));
  return list(got?.data).map((d) => {
    const id = String(d.relationships?.issue?.data?.id ?? d.id);
    const a = about.get(id) ?? {};
    const title = [a.error_type, a.error_message].filter(Boolean).join(': ') || 'Untitled';
    return {
      key: id, ref: id.slice(0, 8), url: `${t.site}/error-tracking/issue/${enc(id)}`, title, place: a.function_name, times: Number(d.attributes?.total_count) || 0, people: Number(d.attributes?.impacted_users) || 0,
      firstSeen: time(a.first_seen), lastSeen: time(a.last_seen), known: { message: title, version: a.last_seen_version ?? null, calls: a.file_path ? [{ file: a.file_path, line: null, name: a.function_name ?? null }] : [] },
    };
  });
}

export const datadog = {
  name: 'Datadog',
  site: 'https://app.datadoghq.com',
  errors: true,
  waits: true,
  place: (s) => segments(s, 1, /^[\w.:-]{1,200}$/) && !s.includes('/'),
  wrongPlace: 'Write the name of the service, as Datadog knows it.',
  open: (t) => datadogErrors(t, Date.now() - DAY, Date.now(), ['OPEN', 'ACKNOWLEDGED']),
  finish: (t, key) => datadogTalk(t, 'PUT', `/api/v2/error-tracking/issues/${enc(key)}/state`, { data: { id: key, type: 'error_tracking_issue', attributes: { state: 'RESOLVED' } } }),
  count: async (t, from, to) => (await datadogErrors(t, from, to)).reduce((n, e) => n + e.times, 0),
  fresh: async (t, from) => (await datadogErrors(t, from, Date.now())).filter((e) => e.firstSeen >= from),
};

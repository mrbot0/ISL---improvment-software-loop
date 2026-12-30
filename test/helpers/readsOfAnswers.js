/**
 * Runs in the page, before it: writes down every field a page reads in an answer and does not find there.
 *
 * The server and the pages are two programs, and nothing told anybody that a field had changed its name: the page read
 * `undefined` and showed a dash. Here the answers are the real ones and so are the pages. `window.__unsent` holds
 * `GET /api/x .field.list[].name` for each such reading.
 */
export function watchAnswers() {
  const unsent = new Set();
  window.__unsent = () => [...unsent];
  const seen = new WeakMap();
  const watched = (value, at) => {
    if (!value || typeof value !== 'object') return value;
    if (!seen.has(value)) {
      seen.set(value, new Proxy(value, {
        get(o, key) {
          const list = Array.isArray(o);
          if (typeof key === 'string' && key !== 'then' && !list && !(key in o)) unsent.add(`${at}.${key}`); // `then`: what `await` asks of everything
          return watched(Reflect.get(o, key), list ? (/^\d+$/.test(String(key)) ? `${at}[]` : at) : `${at}.${String(key)}`);
        },
      }));
    }
    return seen.get(value);
  };
  const json = Response.prototype.json;
  Response.prototype.json = async function read() {
    const body = await json.call(this);
    return this.ok ? watched(body, new URL(this.url).pathname.replace(/\/\d+(?=\/|$)/g, '/:id')) : body;
  };
}

/** Read and rightly not there: lists by name, where what is missing is zero, and what is sent only when there is something to say. */
const MAY_BE_MISSING = [
  /^\/api\/dashboard-config\.labels\./, /^\/api\/preferences\.prefs\./, /^\/api\/schedule\.lastRuns\./, /^\/api\/scope\.scope\.caps\./, /\.conflictingCommits\.[0-9a-f]+$/,
  /^\/api\/backlog\.\w+\.counts\./, /\.proposalsByStatus\./, /^\/api\/comments\/counts\.counts\.\d+$/, /^\/api\/health\.ollama\./, /\.payload\.\w+$/,
  /^\/api\/inbox\.items\[\]\.(key|vars)$/, /^\/api\/managers\/today\.stuck\.advice\[\]\.what$/, /^\/api\/state\.managers\.record$/, /^\/api\/iterations\/:id\.plan\./,
  /^\/api\/(state\.)?events\[\]\.\w+$/, // each kind of event has its own fields
];
export const notSent = (fields) => [...fields].filter((f) => !MAY_BE_MISSING.some((re) => re.test(f))).sort();

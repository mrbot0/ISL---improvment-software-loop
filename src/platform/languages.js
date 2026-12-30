import fs from 'node:fs';
import path from 'node:path';
import { emit } from '../bus.js';
import { DATA_DIR } from '../config.js';
import { log } from '../logger.js';
import { extractJson } from '../iteration/llm.js';
import { chat } from '../ollama.js';
import { ofField } from '../core/ofField.js';

/**
 * LANGUAGES OF THE DASHBOARD beyond the two it comes with.
 *
 * A language is a list: the English sentence, and how it is said. Whoever administers ISL can load one written by a
 * person, or have the model write it a few sentences at a time. What is missing is shown in English, so a list can be
 * used while it is being written. Each language is one file next to the data, and is not part of any project.
 */
const DIR = path.join(DATA_DIR, 'languages');
const BUILT_IN = new Set(['en', 'it']);
const PARTS = ['pages', 'server'];
const MOST = 8000; //    sentences in a part
const LONGEST = 2000; // characters of one
const BATCH = 25;

const no = (message, status = 400) => Object.assign(new Error(message), { status });
const fileOf = (code) => {
  if (!/^[a-z]{2}$/.test(code)) throw ofField('code', no('A language is written with its two letters, for example es'));
  if (BUILT_IN.has(code)) throw ofField('code', no('This language comes with ISL and is not changed here'));
  return path.join(DIR, `${code}.json`);
};

const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
/** A sentence that lost the place of a name or a number would say something false. */
export const fits = (english, said) => typeof said === 'string' && !!said.trim() && said.length <= LONGEST && holes(english) === holes(said);

function read(code) {
  try { return JSON.parse(fs.readFileSync(fileOf(code), 'utf8')); } catch (e) { if (e.status) throw e; return null; }
}
function write(code, pack) {
  fs.mkdirSync(DIR, { recursive: true });
  const to = fileOf(code);
  fs.writeFileSync(`${to}.part`, JSON.stringify(pack));
  fs.renameSync(`${to}.part`, to);
  emit('languages.changed', { code });
}

const working = new Map(); // code → { total, left, stop }
const sizeOf = (pack) => PARTS.reduce((n, p) => n + Object.keys(pack[p] || {}).length, 0);

/** How far each one is, and what went wrong, is for whoever administers: the page to sign in only needs the names. */
export function listLanguages({ detailed = true } = {}) {
  let files = [];
  try { files = fs.readdirSync(DIR).filter((f) => /^[a-z]{2}\.json$/.test(f)); } catch { /* none yet */ }
  return files.map((f) => {
    const code = f.slice(0, 2);
    const pack = read(code);
    if (pack && !detailed) return { code, name: pack.name };
    const job = working.get(code);
    return pack && { code, name: pack.name, sentences: sizeOf(pack), updatedAt: pack.updatedAt, working: job ? { total: job.total, left: job.left } : null, problem: pack.problem || null };
  }).filter(Boolean);
}

export function languageWords(code) {
  const pack = read(code);
  if (!pack) throw no('There is no such language here', 404);
  return { pages: pack.pages || {}, server: pack.server || {} };
}

const nameFrom = (name) => { const n = String(name || '').trim().slice(0, 40); if (!n) throw ofField('name', no('Write the name of the language')); return n; };

/** A list written by a person. Sentences that do not fit are left out and counted, not a reason to refuse the rest. */
export function saveLanguage(code, { name, pages = {}, server = {} } = {}) {
  const given = { pages, server };
  const pack = { name: nameFrom(name), pages: {}, server: {}, updatedAt: Date.now() };
  let left = 0;
  for (const part of PARTS) {
    if (!given[part] || typeof given[part] !== 'object') throw no('This file is not a list of sentences');
    const all = Object.entries(given[part]);
    if (all.length > MOST) throw no('This list has too many sentences');
    pack[part] = Object.fromEntries(all.filter(([k, v]) => fits(k, v)));
    left += all.length - Object.keys(pack[part]).length;
  }
  if (!sizeOf(pack)) throw no('This file is not a list of sentences');
  write(code, pack);
  return { language: listLanguages().find((l) => l.code === code), leftOut: left };
}

export function removeLanguage(code) {
  const pack = read(code);
  if (!pack) return { deleted: 0, putBack: () => {} };
  stopTranslating(code);
  fs.unlinkSync(fileOf(code));
  emit('languages.changed', { code });
  return { deleted: 1, putBack: () => write(code, pack) };
}

export function stopTranslating(code) { const job = working.get(code); if (job) job.stop.abort(); return { stopped: !!job }; }

async function sayAll(name, sentences, signal) {
  const asked = Object.fromEntries(sentences.map((s, i) => [String(i + 1), s]));
  const { content } = await chat({
    purpose: 'translate',
    temperature: 0.1,
    signal,
    schema: { type: 'object', properties: Object.fromEntries(Object.keys(asked).map((k) => [k, { type: 'string' }])), required: Object.keys(asked) },
    messages: [
      { role: 'system', content: `You translate the texts of a web dashboard for software teams from English to ${name}. Use the plain words a person would say; keep it as short as the original. `
        + 'Leave exactly as they are: everything in braces like {n} or {0}, names of products, code, commands, paths. Answer with a JSON object with the same keys and the translated texts as values.' },
      { role: 'user', content: JSON.stringify(asked) },
    ],
  });
  const said = extractJson(content) || {};
  return sentences.map((s, i) => [s, said[String(i + 1)]]).filter(([s, v]) => fits(s, v));
}

/** Writes what is missing of a language with the model, and keeps every batch as soon as it is done. */
export function translateLanguage(code, { name, pages = [], server = [] } = {}) {
  fileOf(code);
  if (working.has(code)) return { busy: true };
  if (working.size) throw no('Another language is being written: wait for it to end', 409);
  const asked = { pages, server };
  for (const p of PARTS) {
    if (!Array.isArray(asked[p]) || asked[p].length > MOST || asked[p].some((s) => typeof s !== 'string' || s.length > LONGEST)) throw no('This is not a list of sentences');
  }
  const pack = { pages: {}, server: {}, ...read(code), name: nameFrom(name), updatedAt: Date.now(), problem: null };
  const todo = PARTS.flatMap((p) => asked[p].filter((s) => s && !Object.hasOwn(pack[p], s)).map((s) => [p, s]));
  if (!todo.length) { write(code, pack); return { busy: false, total: 0 }; }
  const job = { total: todo.length, left: todo.length, stop: new AbortController() };
  working.set(code, job);
  write(code, pack);
  job.over = (async () => {
    let empty = 0;
    try {
      for (let i = 0; i < todo.length && !job.stop.signal.aborted; i += BATCH) {
        const batch = todo.slice(i, i + BATCH);
        const said = new Map(await sayAll(pack.name, [...new Set(batch.map(([, s]) => s))], job.stop.signal));
        for (const [p, s] of batch) if (said.has(s)) pack[p][s] = said.get(s);
        empty = said.size ? 0 : empty + 1;
        if (empty === 3) throw new Error('the model does not answer with a translation: choose another one');
        job.left = todo.length - Math.min(todo.length, i + BATCH);
        if (!job.stop.signal.aborted) write(code, { ...pack, updatedAt: Date.now() });
      }
    } catch (e) {
      if (!job.stop.signal.aborted) {
        log.warn('languages', `${pack.name}: ${e.message}`);
        write(code, { ...pack, problem: e.message, updatedAt: Date.now() });
      }
    } finally {
      working.delete(code);
      emit('languages.changed', { code });
    }
  })();
  return { busy: false, total: job.total };
}

/** For the tests, and for whoever has to wait for the end. */
export const translationOver = (code) => working.get(code)?.over ?? Promise.resolve();

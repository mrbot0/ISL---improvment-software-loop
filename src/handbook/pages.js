import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, isCodeLanguage, languageName } from '../languages.js';

/**
 * THE HANDBOOK: WHAT ISL KNOWS ABOUT LANGUAGES, FRAMEWORKS, SECURITY AND THE TRADES OF ITS AGENTS.
 *
 * A model knows these things already, more or less, and on average: it writes what was usual in the code it was
 * trained on, old habits included. The handbook says what is right today, where people go wrong, and how to tell.
 *
 * A page is a file; what is found and read is a section of it. No page is ever given whole to who did not ask for it:
 * a model on this computer reads a few pages of text at once, and most of that room belongs to the code.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));

export const SHELVES = Object.freeze({
  languages: 'Programming languages',
  frameworks: 'Frameworks, databases and platforms',
  security: 'Security',
  craft: 'The trades',
});

/** What a section is about. An agent gets the ones of its trade first. */
export const KINDS = Object.freeze({
  idiom: 'how it is written today', types: 'types and data shapes', errors: 'errors', concurrency: 'things at the same time',
  performance: 'speed and memory', resources: 'files, connections and memory that have to be given back', testing: 'tests', security: 'security',
  data: 'databases, text, dates, numbers', web: 'pages, requests and services', tooling: 'build, packages and checks', pitfalls: 'where people go wrong', versions: 'old and new versions',
  // on the security shelf
  danger: 'what goes wrong, and for whom', signs: 'how to recognise it in the code', safe: 'how it is done safely', check: 'how to prove it', not: 'what looks like it and is not',
});
const OF_SECURITY = new Set(['danger', 'signs', 'safe', 'check', 'not']);

/** The groups the security shelf is divided in, in the order they are shown. */
export const SECURITY_GROUPS = Object.freeze({
  injection: 'What comes in and is taken for an order', access: 'Who may do what', identity: 'Who somebody is', crypto: 'Secrets and cryptography',
  browser: 'In the browser', files: 'Files, addresses and formats', logic: 'Rules, races and limits', platform: 'Servers, clouds and pipelines',
  supply: 'What comes from others', memory: 'Memory', data: 'Personal data and traces', ai: 'Programs with a model inside', method: 'How to look',
});

const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const words = (s) => String(s ?? '').split(',').map((w) => w.trim()).filter(Boolean);
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A word of a `when:` line stands by itself: `exec(` is not found in `regexec(`, `get` is not found in `budget`. */
const asPattern = (w) => `${/^\w/.test(w) ? '(?<!\\w)' : ''}${escaped(w)}${/\w$/.test(w) ? '(?!\\w)' : ''}`;

function head(lines) {
  const out = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^([a-z]+):\s*(.*)$/.exec(lines[i]);
    if (!m) break;
    out[m[1]] = m[2].trim();
  }
  return { fields: out, rest: lines.slice(i) };
}

/**
 * @returns {{id, shelf, title, about, group, languages: string[], versions, checked, cwe: string[], owasp: string[],
 *   intro: string, sections: {id, title, kind, when: string[], text: string, parts: {languages: string[], text: string}[]}[]}}
 */
export function parsePage(source, { shelf, id }) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const end = lines[0] === '---' ? lines.indexOf('---', 1) : -1;
  const { fields } = head(lines.slice(1, Math.max(1, end)));
  const body = lines.slice(end + 1).join('\n');
  // A line that starts with ## inside an example is a comment of the example.
  const blocks = [];
  let fence = false;
  let now = { title: null, lines: [] };
  for (const l of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (!fence && /^## /.test(l)) { blocks.push(now); now = { title: l.slice(3).trim(), lines: [] }; } else now.lines.push(l);
  }
  blocks.push(now);
  const sections = blocks.slice(1).map(({ title, lines: of }) => {
    const { fields: f, rest } = head(of);
    const parts = [];
    let part = { languages: [], lines: [] };
    let inside = false;
    for (const l of rest) {
      if (/^\s*(```|~~~)/.test(l)) inside = !inside;
      const m = !inside && /^### for:\s*(.+)$/.exec(l);
      if (m) { parts.push(part); part = { languages: words(m[1]), lines: [] }; } else part.lines.push(l);
    }
    parts.push(part);
    const [first, ...others] = parts.map((p) => ({ languages: p.languages, text: p.lines.join('\n').trim() }));
    return { id: slug(title), title, kind: f.kind ?? '', when: words(f.when), text: first.text, parts: others };
  });
  return {
    id, shelf, title: fields.title ?? '', about: fields.about ?? '', group: fields.group ?? null, languages: words(fields.language), uses: words(fields.uses),
    versions: fields.versions ?? '', checked: fields.checked ?? '', cwe: words(fields.cwe), owasp: words(fields.owasp),
    intro: blocks[0].lines.join('\n').trim(), sections,
  };
}

/** A section as it is read. With `languages`, the examples for the others are left out. */
export function textOf(section, languages = null) {
  const parts = section.parts.filter((p) => !languages || p.languages.some((l) => languages.includes(l)));
  return [section.text, ...parts.map((p) => `### ${p.languages.map(languageName).join(', ')}\n${p.text}`)].filter(Boolean).join('\n\n');
}

let shelves = null;
/** All the pages, read once: they come with ISL and do not change while it runs. */
export function allPages() {
  shelves ??= Object.keys(SHELVES).flatMap((shelf) => {
    const dir = path.join(HERE, shelf);
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()
      .map((f) => parsePage(fs.readFileSync(path.join(dir, f), 'utf8'), { shelf, id: f.slice(0, -3) })) : [];
  });
  return shelves;
}
export const pageOf = (id) => allPages().find((p) => p.id === String(id ?? '').trim().toLowerCase()) ?? null;
export const pagesForLanguage = (key) => allPages().filter((p) => p.shelf === 'languages' && p.languages.includes(key));

/* ------------------------------------ what a text is about ------------------------------------ */

const patterns = new WeakMap();
function patternOf(of) {
  if (!patterns.has(of)) patterns.set(of, of.length ? new RegExp(of.map((w) => asPattern(w.toLowerCase())).join('|'), 'g') : null);
  return patterns.get(of);
}
/** How many different words of a `when:` line are in a text that is already in small letters. */
export function hits(when, text) {
  const p = patternOf(when);
  return p ? new Set(text.match(p) ?? []).size : 0;
}

/* ------------------------------------ is it a good page ------------------------------------ */

const LIMITS = {
  languages: { page: [3000, 24_000], sections: [4, 16] },
  frameworks: { page: [3000, 18_000], sections: [4, 12] },
  security: { page: [2500, 18_000], sections: [4, 10] },
  craft: { page: [3000, 18_000], sections: [4, 14] },
};
const SECTION = [250, 3200]; // what is given in one piece: longer, and a small model gets nothing of it

/** What is wrong with a page: an empty list when nothing is. */
export function problemsOf(source, { shelf, id }) {
  const out = [];
  const p = parsePage(source, { shelf, id });
  const say = (m) => out.push(m);
  const between = (n, [least, most], what) => { if (n < least || n > most) say(`${what} is ${n}, and should be from ${least} to ${most}`); };
  if (!String(source).startsWith('---')) say('it does not start with the lines between ---');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) say('the name of the file has to be small letters, numbers and dashes');
  for (const f of ['title', 'about', 'checked']) if (!p[f]) say(`the line “${f}:” is missing`);
  if (p.about.length > 170) say(`“about:” has ${p.about.length} characters, at most 170`);
  if (p.checked && !/^20\d\d-\d\d$/.test(p.checked)) say('“checked:” is a year and a month, like 2026-12');
  for (const l of p.languages) if (!LANGUAGES[l]) say(`“${l}” is not a key of src/languages.js`);
  if (shelf === 'languages' && !p.languages.length) say('the line “language:” is missing');
  if (shelf === 'languages' && !p.versions) say('the line “versions:” is missing');
  if (shelf === 'frameworks' && !p.uses.length) say('the line “uses:” is missing: the words that show, in a file or in a list of libraries, that it is in use');
  if (shelf === 'security' && !SECURITY_GROUPS[p.group]) say(`“group:” is one of ${Object.keys(SECURITY_GROUPS).join(', ')}`);
  for (const c of p.cwe) if (!/^\d+$/.test(c)) say(`“cwe:” has only numbers: ${c}`);
  between(String(source).length, LIMITS[shelf].page, 'the length of the page');
  between(p.sections.length, LIMITS[shelf].sections, 'the number of sections');
  const seen = new Set();
  for (const s of p.sections) {
    const at = `“${s.title}”`;
    if (seen.has(s.id)) say(`${at} is there twice`);
    seen.add(s.id);
    if (!KINDS[s.kind]) say(`${at}: “kind:” is one of ${Object.keys(KINDS).join(', ')}`);
    else if (shelf !== 'security' && OF_SECURITY.has(s.kind)) say(`${at}: “${s.kind}” is only for the security shelf`);
    if (!s.when.length && !['idiom', 'pitfalls', 'versions', 'danger', 'not', 'check'].includes(s.kind)) say(`${at}: the line “when:” is missing`);
    if (shelf === 'security' && s.kind === 'signs' && s.when.length < 4) say(`${at}: “when:” needs the names of the functions and words that show it in the code`);
    for (const part of s.parts) for (const l of part.languages) if (!LANGUAGES[l]) say(`${at}: “### for: ${l}” is not a key of src/languages.js`);
    // What one reader gets of it: the common part, and the examples in one language.
    const longest = s.text.length + Math.max(0, ...s.parts.map((x) => x.text.length));
    between(longest, SECTION, `${at}: its length for who works in one language`);
    if ((`${s.text}\n${s.parts.map((x) => x.text).join('\n')}`.match(/^\s*(```|~~~)/gm) ?? []).length % 2) say(`${at}: an example is not closed`);
  }
  if (shelf === 'languages' && p.languages.some(isCodeLanguage)) for (const k of ['idiom', 'errors', 'security', 'pitfalls']) if (!p.sections.some((s) => s.kind === k)) say(`there is no section of kind “${k}”`);
  if (shelf === 'security' && p.group !== 'method') for (const k of ['danger', 'signs', 'safe', 'check']) if (!p.sections.some((s) => s.kind === k)) say(`there is no section of kind “${k}”`);
  if (/\b(TODO|TBD|lorem ipsum)\b/.test(source)) say('something was left to be written');
  return out;
}

import path from 'node:path';
import { REPO_ROOT } from '../config.js';
import { readsRemotely, usualContext } from '../core/modelContext.js';
import { placeOf } from '../core/modelPlace.js';
import { directDependencies } from '../core/dependencyManifests.js';
import { projectCache } from '../core/projectCache.js';
import { repoShape } from '../core/projectRoots.js';
import { LANGUAGES, languageName, languageOf } from '../languages.js';
import { SECURITY_GROUPS, allPages, hits, pageOf, textOf } from './pages.js';
import { tradeOf } from './trades.js';
import { AMOUNTS, inFront, noteUse } from './use.js';
import { declaredVersions } from './versions.js';

/**
 * THE HANDBOOK, IN FRONT OF WHO WORKS.
 *
 * Nobody reads a hundred pages before a change of ten lines, and a model on this computer could not. So a few sections
 * are chosen: the language of the files, the trade of the agent, and the words that are really in the code. The rest is
 * one question away, with `open_handbook`.
 */
const CHARS = 3.2; // per token: the same low measure as in `modelContext.js`
const MOST = 14_000;
const LEAST = 1200;  // less than this holds no section: better nothing than half a rule
const LONGEST = 9000; // of an answer of the tool
const TO_LOOK_IN = 80_000; // characters of code the words are looked for in

/** How many characters of the handbook go in front of this model, as the person who looks after the project chose. */
export function roomFor(model) {
  const share = AMOUNTS[inFront()];
  const { remote, name } = placeOf(model);
  const reads = (remote ? readsRemotely(name) : usualContext(name)) ?? 32_768;
  const room = Math.min(MOST, Math.floor(reads * CHARS * share));
  return room < LEAST ? 0 : room;
}

/* ------------------------------------ what the project is ------------------------------------ */

const slow = projectCache('handbook-project', { ttlMs: 10 * 60_000 });
/** Its languages, the most used first, its libraries, and the versions it declares. */
function theProject() {
  return slow.get(() => {
    const safe = (fn, or) => { try { return fn(); } catch { return or; } };
    const shape = safe(() => repoShape(REPO_ROOT), { files: [], languages: [] });
    return {
      languages: shape.languages.map((l) => l.key),
      libraries: safe(() => directDependencies(REPO_ROOT, { files: shape.files }), []).map((d) => d.name.toLowerCase()),
      versions: safe(() => declaredVersions(REPO_ROOT, shape.files), []),
    };
  });
}

const SCRIPTS = ['javascript', 'typescript'];
/** The languages of these files; of the project, when there is no file yet. */
function languagesOf(files) {
  const count = new Map();
  for (const f of files) { const l = languageOf(path.posix.basename(String(f).replace(/\\/g, '/'))); if (l) count.set(l, (count.get(l) ?? 0) + 1); }
  const found = [...count].sort((a, b) => b[1] - a[1]).map(([l]) => l);
  return found.length ? found : theProject().languages.slice(0, 2);
}
/** The examples somebody can use: who writes TypeScript reads the ones of JavaScript as well, and the other way round. */
const near = (languages) => (languages.some((l) => SCRIPTS.includes(l)) ? [...new Set([...languages, ...SCRIPTS])] : languages);

/** Names of packages that are also common words or functions: `next()` in a server is not Next.js. They count only among the libraries. */
const ALSO_WORDS = new Set(['next', 'motor', 'bull', 'fred', 'faust', 'beanie', 'lettuce', 'postgres']);
const inCode = new WeakMap(); // page → the names that can be looked for in a text; the same list each time, because `hits` remembers it

function isUsed(page, languages, libraries, text) {
  if (page.languages.length && !page.languages.some((l) => languages.includes(l))) return false;
  const names = page.uses.map((u) => u.toLowerCase());
  if (libraries.some((l) => names.includes(l))) return true;
  if (!inCode.has(page)) inCode.set(page, names.filter((n) => !ALSO_WORDS.has(n)));
  return hits(inCode.get(page), text) > 0;
}

/** The pages about what this project is written with. */
export function pagesOfProject() {
  const { languages, libraries } = theProject();
  return new Set(allPages().filter((p) => (p.shelf === 'languages' && p.languages.some((l) => languages.includes(l))) || (p.shelf === 'frameworks' && isUsed(p, languages, libraries, ''))).map((p) => p.id));
}

/* ------------------------------------ the choice ------------------------------------ */

const BY_PLACE = [5, 4, 3.5];
const GOOD_FOR_ALL = { pitfalls: 2.5, idiom: 2.5, versions: 0 };
const ENOUGH = 2.4;
const AFTER = new Set(['danger', 'check', 'not']);
const ROOM_FOR_THE_MAP = 3000; // with less than this there is room for a few rules and not for a list of pages

/**
 * The sections worth the room there is, the best first.
 * @param {string} o.text  the code and the words of the task, in small letters
 * @param {boolean} o.seen whether there is code in it: then a section whose words are not there is probably not about this
 */
export function choose({ trade, languages, libraries = [], text = '', seen = false, room }) {
  const all = [];
  const add = (page, section, score) => { if (score >= ENOUGH) all.push({ page, section, score, name: `${page.id}/${section.id}` }); };
  const examples = near(languages);
  for (const page of allPages()) {
    if (page.shelf === 'languages' || page.shelf === 'frameworks') {
      const second = page.shelf === 'languages' ? page.languages.some((l) => languages.includes(l)) && !page.languages.includes(languages[0]) : !page.languages.length;
      if (page.shelf === 'languages' ? !page.languages.some((l) => languages.includes(l)) : !isUsed(page, languages, libraries, text)) continue;
      for (const s of page.sections) {
        const place = trade.kinds.indexOf(s.kind);
        const found = Math.min(3, hits(s.when, text));
        const missing = seen && s.when.length && !found && place !== 0 ? 2 : 0;
        add(page, s, (place < 0 ? GOOD_FOR_ALL[s.kind] ?? 1 : BY_PLACE[place] ?? 3) + found * 1.5 - missing - (second ? 1.2 : 0));
      }
    } else if (trade.pages.includes(page.id)) {
      const place = trade.pages.indexOf(page.id);
      page.sections.forEach((s, i) => add(page, s, 3 - Math.min(place, 2) * 0.5 - i * 0.1 + Math.min(3, hits(s.when, text)) * 1.5));
    } else if (page.shelf === 'security' && text) {
      const signs = page.sections.filter((s) => s.kind === 'signs').reduce((n, s) => Math.max(n, hits(s.when, text)), 0);
      if (signs < (trade.security ? 1 : 2)) continue;
      const strong = Math.min(4, signs);
      for (const s of page.sections) {
        const worth = trade.security ? { safe: 3, signs: 2.6, check: 1.4, not: 1.2, danger: 0.6 }[s.kind] : { safe: 0.6 }[s.kind];
        if (worth != null) add(page, s, worth + strong);
      }
    }
  }
  // The second section of the same page is worth a little less: three pages say more than one.
  const taken = [];
  const from = new Map();
  let left = room;
  while (all.length) {
    // How to prove a weakness, or what only looks like one, is of use to who has read how to see it or how to repair it.
    const worth = (c) => (AFTER.has(c.section.kind) && !from.has(c.page.id) ? 0 : c.score - (from.get(c.page.id) ?? 0) * 0.8);
    const at = all.reduce((best, c, i) => (worth(c) > worth(all[best]) ? i : best), 0);
    const [c] = all.splice(at, 1);
    if (worth(c) < ENOUGH) break;
    const written = `## ${c.section.title}\n${textOf(c.section, examples)}`;
    if (written.length + 60 > left) continue;
    left -= written.length + 60;
    from.set(c.page.id, (from.get(c.page.id) ?? 0) + 1);
    taken.push({ ...c, written });
  }
  return taken;
}

const versionsIn = (languages) => {
  const said = new Map();
  for (const v of theProject().versions) if (languages.includes(v.language)) said.set(`${v.what} ${v.version}`, v);
  return [...said.values()].slice(0, 5).map((v) => `${v.what} ${v.version} (${v.file})`);
};

/** The pages of the security shelf by group: a map for who has to look for weaknesses, not only to repair one. */
const map = () => Object.entries(SECURITY_GROUPS).map(([g, title]) => {
  const pages = allPages().filter((p) => p.shelf === 'security' && p.group === g).map((p) => p.id);
  return pages.length ? `- ${title}: ${pages.join(', ')}` : '';
}).filter(Boolean).join('\n');

/**
 * What the handbook says about a piece of work.
 * @param {object} o
 * @param {string} o.agent   who works, or `reviewer`
 * @param {string[]} [o.files]
 * @param {string} [o.about] the task, in words
 * @param {string} [o.code]  what is in the files, or the lines of a change
 * @param {number} [o.room]  characters
 * @param {boolean} [o.opens] whether it has the tool to read more
 * @returns {{text: string, sections: string[]}}
 */
export function handbookFor({ agent, files = [], about = '', code = '', model = null, room = roomFor(model), opens = true }) {
  const nothing = { text: '', sections: [] };
  if (room < LEAST || inFront() === 'none') return nothing;
  const trade = tradeOf(agent);
  const languages = languagesOf(files);
  const text = `${about}\n${files.join(' ')}\n${String(code).slice(0, TO_LOOK_IN)}`.toLowerCase();
  const looks = opens && room >= ROOM_FOR_THE_MAP && trade.pages.includes('reviewing-for-security') ? `Weaknesses the handbook has a page for. Go through them with the code in front of you, and open the ones that can be here:\n${map()}` : '';
  const taken = choose({ trade, languages, libraries: theProject().libraries, text, seen: !!code, room: room - 500 }); // the list of the weaknesses comes on top
  if (!taken.length && !looks) return nothing;
  const versions = versionsIn(languages);
  const byPage = Map.groupBy(taken, (t) => t.page);
  return {
    sections: taken.map((t) => t.name),
    text: [
      'WHAT THE HANDBOOK SAYS ABOUT THIS WORK. It is general knowledge: the way this project does things comes first. Use what fits here, and do not change code the task is not about because of it.',
      versions.length ? `This project declares: ${versions.join('; ')}. What is marked with a later version is not there.` : '',
      ...[...byPage].map(([page, of]) => `# ${page.title}\n\n${of.sort((a, b) => page.sections.indexOf(a.section) - page.sections.indexOf(b.section)).map((t) => t.written).join('\n\n')}`),
      looks,
      opens ? `There is more: open_handbook with the name of a page${taken.length ? ` (${[...byPage.keys()].map((p) => p.id).join(', ')} …)` : ''} or a few words.` : '',
    ].filter(Boolean).join('\n\n'),
  };
}
/** The same, written down as read by this agent. */
export function giveHandbook(o) {
  const found = handbookFor(o);
  try { noteUse(o.agent, found.sections, 'given'); } catch { /* counting is not worth a run */ }
  return found.text;
}

/* ------------------------------------ to look something up ------------------------------------ */

export const HANDBOOK_TOOL = Object.freeze({
  type: 'function',
  function: {
    name: 'open_handbook',
    description: 'What ISL knows about programming languages, frameworks, databases, security weaknesses and good practice: what is right today, where people go wrong, safe examples. '
      + 'Say the name of a page ("python", "react", "sql-injection"), one of its sections ("python/asyncio"), or a few words ("jwt signature", "go close response body").',
    parameters: { type: 'object', properties: { about: { type: 'string', description: 'A page, a page/section, or a few words in English' } }, required: ['about'] },
  },
});

const STOP = new Set('a an and are as at be by can do does for from how i in is it my of on or should that the this to use what when where which with you your'.split(' '));
const stem = (w) => (w.length > 4 ? w.replace(/(ies)$/, 'y').replace(/(es|s|ing|ed)$/, '') : w);
const tokens = (s) => String(s).toLowerCase().split(/[^a-z0-9#+]+/).filter((w) => w && !STOP.has(w)).map(stem);

let index = null;
function theIndex() {
  if (index) return index;
  const entries = allPages().flatMap((page) => page.sections.map((section) => {
    const weight = new Map();
    const put = (s, w) => { for (const t of new Set(tokens(s))) weight.set(t, Math.max(weight.get(t) ?? 0, w)); };
    put(textOf(section), 1);
    put(`${page.about} ${page.cwe.join(' ')} ${page.owasp.join(' ')}`, 1.5);
    put(`cwe ${page.cwe[0] ?? ''}`, page.cwe.length ? 4 : 0); // the first is the one the page is about
    put(section.when.join(' '), 2.5);
    put(`${page.languages.map((l) => `${l} ${languageName(l)}`).join(' ')} ${page.uses.join(' ')}`, 2.5);
    put(section.title, 4);
    put(`${page.id} ${page.title}`, 4);
    return { page, section, weight };
  }));
  const seen = new Map();
  for (const e of entries) for (const t of e.weight.keys()) seen.set(t, (seen.get(t) ?? 0) + 1);
  index = { entries, rare: (t) => Math.log(1 + entries.length / (1 + (seen.get(t) ?? 0))) };
  return index;
}

/** The sections closest to a few words, the best first. */
export function searchHandbook(words, { most = 12 } = {}) {
  const asked = [...new Set(tokens(words))];
  if (!asked.length) return [];
  const { entries, rare } = theIndex();
  return entries.map((e) => {
    const found = asked.filter((t) => e.weight.has(t));
    return { page: e.page, section: e.section, score: found.reduce((n, t) => n + e.weight.get(t) * rare(t), 0) * (found.length / asked.length) };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, most);
}

const written = (page, section, languages) => `# ${page.title}: ${section.title}\n${textOf(section, languages)}`;
/** The examples for the languages of the project, when the section has them; all of them when it does not. */
const examplesFor = (section) => { const mine = near(theProject().languages); return section.parts.some((p) => p.languages.some((l) => mine.includes(l))) ? mine : null; };

/** @returns {{text: string, sections: string[]}} what the tool answers */
export function lookUp(about) {
  const said = String(about ?? '').trim().toLowerCase().replace(/\.md$/, '');
  // A number says exactly one thing. The nearest page is not an answer: a model would explain that number with the words of another.
  const number = /^cwe[\s:_-]*(\d{1,5})$/.exec(said)?.[1];
  const named = number && allPages().filter((p) => p.cwe.includes(number)).sort((a, b) => a.cwe.indexOf(number) - b.cwe.indexOf(number));
  if (number && !named.length) return { text: `The handbook has no page about CWE-${number}. Say so: do not guess what the number means.`, sections: [] };
  const [name, part] = number ? [named[0].id] : said.split('/').map((s) => s.trim());
  const languageKey = Object.keys(LANGUAGES).find((k) => k === name || languageName(k).toLowerCase() === name);
  const page = pageOf(name.replace(/\s+/g, '-')) ?? (languageKey && allPages().find((p) => p.shelf === 'languages' && p.languages.includes(languageKey)));
  if (page && part) {
    const s = page.sections.find((x) => x.id === part.replace(/\s+/g, '-')) ?? page.sections.find((x) => x.id.includes(part.replace(/\s+/g, '-')));
    if (s) return { text: written(page, s, examplesFor(s)), sections: [`${page.id}/${s.id}`] };
    return { text: `The page “${page.id}” has no section “${part}”. It has: ${page.sections.map((x) => `${page.id}/${x.id}`).join(', ')}.`, sections: [] };
  }
  if (page) {
    const covers = [page.cwe.length && `CWE ${page.cwe.join(', ')}`, page.owasp.length && `OWASP ${page.owasp.join(', ')}`].filter(Boolean).join('; ');
    const given = [];
    const rest = [];
    let left = LONGEST;
    for (const s of page.sections) {
      const text = `## ${s.title}\n${textOf(s, examplesFor(s))}`;
      if (!rest.length && text.length <= left) { given.push([s, text]); left -= text.length; } else rest.push(s);
    }
    return {
      sections: given.map(([s]) => `${page.id}/${s.id}`),
      text: [`# ${page.title}\n${page.about}${page.versions ? `\nVersions: ${page.versions}` : ''}${covers ? `\nIt is about: ${covers}` : ''}`, page.intro, ...given.map(([, t]) => t),
        rest.length ? `The page goes on. Open the one you need: ${rest.map((s) => `${page.id}/${s.id}`).join(', ')}.` : ''].filter(Boolean).join('\n\n'),
    };
  }
  const found = searchHandbook(said);
  if (!found.length) return { text: `The handbook says nothing about “${String(about ?? '').slice(0, 80)}”. Its pages: ${allPages().map((p) => p.id).join(', ')}.`, sections: [] };
  const given = [];
  let left = LONGEST;
  for (const f of found.slice(0, 3)) {
    const text = written(f.page, f.section, examplesFor(f.section));
    if (given.length && (text.length > left || f.score < found[0].score * 0.45)) continue;
    given.push([f, text]);
    left -= text.length;
  }
  const others = found.filter((f) => !given.some(([g]) => g === f)).map((f) => `${f.page.id}/${f.section.id}`);
  return {
    sections: given.map(([f]) => `${f.page.id}/${f.section.id}`),
    text: [...given.map(([, t]) => t), others.length ? `Also close to it: ${others.join(', ')}.` : ''].filter(Boolean).join('\n\n'),
  };
}

export const handbookHandlers = (agent) => ({
  open_handbook: ({ about } = {}) => {
    const { text, sections } = lookUp(about);
    try { noteUse(agent, sections, 'opened'); } catch { /* counting is not worth an answer */ }
    return text;
  },
});

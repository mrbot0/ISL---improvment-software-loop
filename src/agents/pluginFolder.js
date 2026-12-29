import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DONE_BY, PLACES, TAKEN_OVER, TEAM_NAME, THEIR_WAY, alsoCalled, placeInTeam } from './teamWork.js';

/**
 * A FOLDER OF AGENTS WRITTEN FOR CLAUDE CODE, READ AS ISL NEEDS THEM.
 *
 * A plugin keeps an agent in `agents/<name>.md` and the long part of what it knows in `skills/<name>/SKILL.md`. Its
 * words are worth having; the way it works is not ISL's: there it has a shell, writes its own files, answers to a
 * manager of the plugin with a status in JSON. So what is read here is divided in two: what the agent knows, which is
 * kept as it was written, and how that team works together, which is left behind because here ISL does that.
 *
 * Nothing in the folder is run, and nothing is written in it.
 */
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

/** The longest instructions of an agent: about a sixth of what a local model reads at once. */
export const LONGEST = 20_000;
/** How many guides an agent can open, beside what it always has in front of it. */
export const MOST_GUIDES = 16;
const LARGEST_FILE = 400_000;
const PLAIN = /^\w[\w.-]*$/;
/** The name of a guide or of its page, and nothing that could be read as a sentence. */
export const plainGuide = (name) => String(name).split('/').every((n) => PLAIN.test(n) && n.length <= 64);
const MOST_AGENTS = 300;

/**
 * THE TEAM THAT COMES WITH ISL: the files of a plugin, all in one (`team.json`, which `tools/team.mjs` writes). It has a
 * name where a plugin has a folder, and from here on nobody can tell the difference.
 */
export const TEAM = 'isl:team';
const TEAM_FILE = new URL('./team.json', import.meta.url);
/** Written for ISL, one file each, for work nobody else does: they join the ones of the plugin. */
const OURS = new URL('./ours/', import.meta.url);
let team = null;
const teamFiles = () => (team ??= JSON.parse(fs.readFileSync(TEAM_FILE, 'utf8')).files);
const ourFiles = () => fs.readdirSync(OURS).filter((f) => f.endsWith('.md')).sort().map((f) => [f, fs.readFileSync(new URL(f, OURS), 'utf8').replace(/\r\n?/g, '\n')]);
/** Different when the team is: a project that has this one has nothing to bring in. */
export const teamMark = () => createHash('sha256').update(fs.readFileSync(TEAM_FILE)).update(JSON.stringify([PLACES, ourFiles()])).digest('hex').slice(0, 16);

/**
 * A file of the plugin, or null. A plugin may come from anybody, and what is read here ends in front of a model: a link
 * in it, or a name with `..`, must not bring in a file from anywhere else on this computer.
 */
const readText = (root, ...at) => {
  if (root === TEAM) return Object.hasOwn(teamFiles(), at.join('/')) ? teamFiles()[at.join('/')] : null;
  try {
    const file = fs.realpathSync(path.join(root, ...at));
    const from = path.relative(fs.realpathSync(root), file);
    if (!from || from.split(path.sep)[0] === '..' || path.isAbsolute(from)) return null;
    const s = fs.statSync(file);
    return s.isFile() && s.size <= LARGEST_FILE ? fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') : null;
  } catch { return null; }
};
const list = (root, ...at) => {
  if (root === TEAM) {
    const inside = Object.keys(teamFiles()).map((f) => f.split('/')).filter((f) => f.length > at.length && at.every((name, i) => f[i] === name));
    const folders = new Map(inside.map((f) => [f[at.length], f.length > at.length + 1]));
    return [...folders].map(([name, folder]) => ({ name, isFile: () => !folder, isDirectory: () => folder }));
  }
  try { return fs.readdirSync(path.join(root, ...at), { withFileTypes: true }); } catch { return []; }
};
const agentFiles = (root) => list(root, 'agents').filter((e) => e.isFile() && e.name.endsWith('.md') && !/^readme\.md$/i.test(e.name)).map((e) => e.name).sort();

/* ------------------------------------ where the plugins are ------------------------------------ */

const DEEP = 5, MOST_FOLDERS = 3000;
const NOT_THERE = /^(\.git|node_modules|\.venv|venv|dist|build|__pycache__)$/;

const said = (folder) => String(folder ?? '').trim().replace(/^"(.*)"$/, '$1');
/** The folders `is` recognises in the one a person named: that one, or some below it. */
function foldersIn(folder, is, whole) {
  const start = said(folder);
  if (!start || !path.isAbsolute(start)) throw bad(whole);
  if (!fs.statSync(start, { throwIfNoEntry: false })?.isDirectory()) throw bad('This folder is not there.');
  const found = [];
  let level = [path.resolve(start)], seen = 0;
  for (let depth = 0; depth <= DEEP && level.length; depth++) {
    const below = [];
    for (const dir of level) {
      if (++seen > MOST_FOLDERS) break;
      if (is(dir, depth)) { found.push(dir); continue; }
      for (const e of list(dir)) if (e.isDirectory() && !NOT_THERE.test(e.name)) below.push(path.join(dir, e.name));
    }
    level = below;
  }
  return found;
}

/** The folders with agents in the one a person named: the plugin itself, or anything that contains it. */
export function findPlugins(folder) {
  if (said(folder) === TEAM) return [{ root: TEAM, ...aboutPlugin(TEAM) }];
  const found = foldersIn(folder, (dir, depth) => agentFiles(dir).length && (depth === 0 || fs.existsSync(path.join(dir, '.claude-plugin', 'plugin.json'))), 'Write the whole path of the folder of the plugin.');
  if (!found.length) throw bad('There are no agents in this folder: a plugin keeps them in “agents”, one file each.');
  return found.map((root) => ({ root, ...aboutPlugin(root) }));
}

function aboutPlugin(root) {
  let said = {};
  try { said = JSON.parse(readText(root, '.claude-plugin', 'plugin.json') || '{}'); } catch { /* the name of the folder does */ }
  const name = String(said.name || path.basename(root)).slice(0, 80);
  return { name, title: String(said.displayName || name).slice(0, 80), version: said.version ? String(said.version).slice(0, 40) : null, agents: agentFiles(root).length };
}

/* ------------------------------------ one file ------------------------------------ */

const bare = (v) => String(v).trim().replace(/^(["'])(.*)\1$/, '$2');
const words = (v) => (Array.isArray(v) ? v : String(v ?? '').replace(/^\[|\]$/g, '').split(',')).map(bare).filter(Boolean);

/** The head of a file (`key: value`, lists, text on more lines) and what comes after it. */
export function readHead(text) {
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text ?? '');
  if (!m) return { head: {}, body: String(text ?? '').trim() };
  const head = {};
  let key = null;
  for (const line of m[1].split('\n')) {
    const at = /^([\w-]+):[ \t]*(.*)$/.exec(line);
    if (at) { key = at[1]; head[key] = /^[|>][+-]?$/.test(at[2]) ? '' : bare(at[2]); continue; }
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (!key || !line.trim()) continue;
    if (item && (head[key] === '' || Array.isArray(head[key]))) head[key] = [...(head[key] || []), bare(item[1])];
    else if (!Array.isArray(head[key])) head[key] = `${head[key]} ${line.trim()}`.trim();
  }
  return { head, body: text.slice(m[0].length).trim() };
}

/** What an agent does with a change: it writes it, it judges the one of another, it says what it thinks when asked, it looks online for who has a doubt, or it joins it to the ones of others. */
export const ROLES = Object.freeze(['writes', 'reviews', 'advises', 'researches', 'merges']);
function roleOf({ name, description, tools, skills }) {
  if (!tools.length || tools.some((t) => /^(Edit|MultiEdit|\*)$/.test(t))) return 'writes'; // no list means every tool
  const judges = /review/i.test(name) || /\breviewer\b|^reviews?\b/i.test(description.slice(0, 80)) || skills.some((s) => /^review-(?!protocol)/.test(s));
  return judges && !tools.some((t) => /^(Write|Agent|Task)\b/.test(t)) ? 'reviews' : 'advises';
}

/* The kind of work, from the words it uses about itself. Its name counts more than its description. */
const ABOUT = [
  ['ux', /\bux\b|wireframe|user flow|accessib|prototyp/gi],
  ['frontend', /front-?end|browser|\bmobile\b|\bcss\b|\bjsx\b|locali[sz]|\breact\b|\bvue\b/gi],
  ['security', /secur|vulnerab|threat|complian|supply.chain|privacy|penetration|\bpii\b/gi],
  ['performance', /performance|profil|latenc|concurren|\bcosts?\b|budget/gi],
  ['tests', /\btests?\b|\btesting\b|qualit|coverage|acceptance|\be2e\b|playwright/gi],
  ['docs', /document|\bdocs?\b|writer|\breporter\b|knowledge|lesson|\bmail\b|\bemail\b|\bscribe\b|synthesis/gi],
  ['infra', /ci\W?cd|pipeline|container|kubernetes|\bcloud\b|infrastruct|\biac\b|deploy|release|delivery|environment|observab|\bsre\b|incident|terraform|devops/gi],
  ['architecture', /architect|domain|refactor|pattern|planner|moderni[sz]|requirement|\bproduct\b|\blead\b|\bengineering\b|algorithm|best.practice|idiom|\brisks?\b|technolog|advocate/gi],
  ['backend', /back-?end|\bapi\b|\bdata\b|integration|database|encoding|debug|dependenc|lockfile/gi],
];
function themeOf(name, description) {
  const count = (s, re) => (s.match(re) || []).length;
  const plain = name.replace(/-/g, ' ');
  const [best] = ABOUT.map(([theme, re], i) => ({ theme, i, n: 4 * count(plain, re) + Math.min(3, count(description, re)) })).sort((a, b) => b.n - a.n || a.i - b.i);
  return best.n ? best.theme : 'backend';
}

/* ------------------------------------ what is kept of a text ------------------------------------ */

const OF_CLAUDE_CODE = /CLAUDE_PLUGIN_ROOT|CLAUDE_PROJECT_DIR/;
const A_SCRIPT = /^\|\s*`[^`|]*\.(?:py|sh|ps1|mjs|js|ts)\b/;
const heading = (line) => /^(#{1,6})\s+\S/.exec(line)?.[1].length ?? 0;

/**
 * The text without what only works there: the commands that start a script of the plugin, the tables of its scripts,
 * and every point that sends to a text about how that team works together. A title with nothing left under it goes too.
 */
export function withoutTheirTools(text, protocol = []) {
  const aboutTheTeam = protocol.length ? new RegExp(`(?:^|[^\\w-])(?:${protocol.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`) : null;
  const units = [];
  let fence = null;
  for (const line of text.split('\n')) {
    const last = units.at(-1);
    if (fence) { last.push(line); if (line.trim().startsWith(fence)) fence = null; continue; }
    const opens = /^\s*(```+|~~~+)/.exec(line);
    if (opens) { fence = opens[1]; units.push([line]); continue; }
    if (!line.trim() || heading(line)) { units.push([line]); continue; }
    const goesOn = last && last[0].trim() && !heading(last[0]) && !/^\s*(```|~~~)/.test(last[0])
      && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) && line.startsWith('|') === last[0].startsWith('|') && !line.startsWith('|');
    if (goesOn) last.push(line); else units.push([line]);
  }
  const kept = units.filter((u) => {
    const all = u.join('\n');
    if (/^\s*(```|~~~)/.test(u[0])) return !OF_CLAUDE_CODE.test(all) && !/^\s*(?:python3?|bash|sh)\s+\S+\.(?:py|sh)\b/m.test(all);
    if (A_SCRIPT.test(u[0])) return false;
    return !OF_CLAUDE_CODE.test(all) && !(aboutTheTeam && !heading(u[0]) && aboutTheTeam.test(all));
  }).map((u) => u.join('\n'));

  // A table with only its head, and titles over nothing.
  let lines = kept.join('\n').split('\n').filter((l, i, all) => !(l.startsWith('|') && ((/^\|[\s:|-]+$/.test(l) && !all[i + 1]?.startsWith('|')) || (/^\|[\s:|-]+$/.test(all[i + 1] ?? '') && !all[i + 2]?.startsWith('|')))));
  for (let i = lines.length - 1; i >= 0; i--) {
    const level = heading(lines[i]);
    if (!level) continue;
    const next = lines.slice(i + 1).find((l) => l.trim());
    if (next === undefined || (heading(next) && heading(next) <= level)) lines = [...lines.slice(0, i), ...lines.slice(i + 1)];
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ------------------------------------ when a reviewer is called ------------------------------------ */

const quoted = (s) => [...s.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|([^\s,[\]"']+)/g)].map((m) => (m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] ?? m[3])).filter(Boolean);
const inLine = (block, key) => quoted(new RegExp(`\\b${key}:\\s*\\[((?:"(?:[^"\\\\]|\\\\.)*"|'[^']*'|[^\\]"'])*)\\]`).exec(block)?.[1] ?? '');
const FACTS = ['any_code', 'new_modules', 'public_api_changed', 'deprecated_apis', 'algorithmic_change'];

/** `routing.yaml`, where a plugin has it: for each reviewer, the files, the words and the facts it is called for. */
function readRouting(root) {
  const places = [['routing.yaml'], ['config', 'routing.yaml'], ...list(root, 'skills').filter((e) => e.isDirectory()).map((e) => ['skills', e.name, 'templates', 'routing.yaml'])];
  const text = places.map((at) => readText(root, ...at)).find(Boolean);
  const calls = new Map();
  for (const rule of (text ?? '').split(/^\s*-\s+match:/m).slice(1)) {
    const facts = FACTS.filter((f) => new RegExp(`\\b${f}:\\s*true`).test(rule));
    for (const who of inLine(rule, 'reviewers')) {
      const c = calls.get(who) ?? { globs: [], words: [], facts: [], tags: [] };
      c.globs.push(...inLine(rule, 'globs'));
      c.words.push(...inLine(rule, 'content_patterns'));
      c.facts.push(...facts);
      c.tags.push(...inLine(rule, 'tags'));
      calls.set(who, c);
    }
  }
  const once = (l, most) => [...new Set(l)].slice(0, most);
  return new Map([...calls].map(([who, c]) => [who, { globs: once(c.globs, 40), words: once(c.words, 60), facts: once(c.facts, 5), tags: once(c.tags, 20) }]));
}

/* ------------------------------------ the whole plugin ------------------------------------ */

/* Without a table, what a reviewer is called for is read from its name: a language, or the kind of its work. */
const CODE_OF = {
  python: ['**/*.py'], django: ['**/*.py'], fastapi: ['**/*.py'], typescript: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'], javascript: ['**/*.{js,jsx,mjs,cjs}'], react: ['**/*.{jsx,tsx}'],
  vue: ['**/*.vue'], svelte: ['**/*.svelte'], go: ['**/*.go'], golang: ['**/*.go'], rust: ['**/*.rs'], java: ['**/*.java'], kotlin: ['**/*.{kt,kts}'], swift: ['**/*.swift'],
  ruby: ['**/*.rb'], php: ['**/*.php'], csharp: ['**/*.cs'], fsharp: ['**/*.fs'], cpp: ['**/*.{c,cc,cpp,cxx,h,hpp}'], dart: ['**/*.dart'], flutter: ['**/*.dart'], sql: ['**/*.sql'],
  database: ['**/*.sql', '**/migrations/**', '**/*.prisma'],
};
const WORK_OF = {
  ux: ['**/*.{html,jsx,tsx,vue,svelte,css,scss}'], frontend: ['**/*.{html,jsx,tsx,vue,svelte,css,scss}'], docs: ['**/*.md'],
  infra: ['**/Dockerfile*', '**/*.tf', '.github/workflows/**', '**/*.{yml,yaml}'], tests: ['**/*{test,spec}*', '**/{test,tests,__tests__}/**'],
};
const guessCalls = ({ name, theme }) => {
  const globs = name.toLowerCase().split(/[^a-z0-9]+/).flatMap((w) => (Object.hasOwn(CODE_OF, w) ? CODE_OF[w] : []));
  return { globs: globs.length ? globs : WORK_OF[theme] ?? [], words: [], facts: globs.length || WORK_OF[theme] ? [] : ['any_code'], tags: [] };
};

const plainName = (s) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();
const LETTERS = { cicd: 'CI/CD', iac: 'IaC', finops: 'FinOps', graphql: 'GraphQL', ...Object.fromEntries(['api', 'ci', 'cd', 'ux', 'ui', 'sql', 'sast', 'dast', 'pr', 'sre', 'e2e', 'rca', 'qa', 'seo', 'aws', 'gcp', 'ai', 'llm', 'db', 'pdf', 'php'].map((w) => [w, w.toUpperCase()])) };
/** What a person writes, as a name nobody else has to spell. */
export const idOf = (name) => String(name ?? '').trim().slice(0, 120).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
/** `ci-pipeline-engineer` as a person writes it. */
export const nice = (id) => { const s = id.split(/[-_\s]+/).filter(Boolean).map((w) => (Object.hasOwn(LETTERS, w.toLowerCase()) ? LETTERS[w.toLowerCase()] : w)).join(' '); return s.charAt(0).toUpperCase() + s.slice(1); };
/** One line, without the name of the plugin: here everybody knows where it comes from, and the plan reads this line. */
const oneLine = (description, title) => {
  const t = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const s = description
    .replace(new RegExp(`\\s+(?:of|for|in|to|against) the ${t}(?:'s)?(?: (?:review pool|core))?(?=\\s*(?:[-,.;:(]|$)|\\s+(?:to|from|on|so|before|after|as|or|and|with|against|when)\\b)`, 'gi'), '')
    .replace(new RegExp(`\\bthe ${t}(?:'s)?\\b`, 'gi'), 'the')
    .replace(new RegExp(`${t}(?:'s)?\\s?`, 'gi'), '')
    .replace(/\s+/g, ' ').replace(/\bthe(?=[.,;]|$)/g, 'the team').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const cut = (s, most) => (s.length <= most ? s : `${s.slice(0, most - 1).replace(/\s+\S*$/, '')}…`);

const foreword = (title) => `These instructions were written for “${title}”, a team that works inside Claude Code. What they know holds here as it is written. How they work does not:
- You have only the tools you were given. There is no shell: a script or a command named below is not yours to run. Check the same thing by reading the code, and say in finish() what no tool has checked.
- Commits, reserved files, boards, waves, journals, approvals and status codes (DONE, BLOCKED, NEEDS_CONTEXT…) are ISL's or do not exist here. Do not write them and do not wait for them: when you would answer with one, say it in plain words in finish().
- Where they name another agent, use ask_colleague or hand_over if you have them and it is in their list. If not, say it in finish().`;

/** One of ISL's own: its head says everything the other files leave to be guessed. */
function readOurs([file, text]) {
  const { head, body } = readHead(text);
  const all = (v) => (Array.isArray(v) ? v : []);
  return {
    ours: true, file: `ours/${file}`, name: head.name, called: head.called, description: head.description, role: head.role, theme: head.theme, owner: head.manager,
    instructions: body, leftOut: [], guides: [], calledFor: { globs: all(head.files), words: all(head.code), facts: [], tags: all(head.words) },
  };
}

/** @returns {{root, name, title, version, agents: object[]}} each agent ready to be added, with what was left out of it */
export function readPlugin(root) {
  const about = aboutPlugin(root);
  const files = agentFiles(root).slice(0, MOST_AGENTS).map((file) => {
    const { head, body } = readHead(readText(root, 'agents', file));
    const name = bare(head.name || file.replace(/\.md$/, ''));
    return { file, name, body, description: String(head.description ?? '').replace(/\s+/g, ' ').trim(), tools: words(head.tools).map((t) => t.replace(/\(.*$/, '')), skills: words(head.skills).map((s) => s.split(':').at(-1)), called: /^#\s+(\S+)\s*$/m.exec(body)?.[1] ?? name };
  }).filter((a) => a.body);
  const skillNames = new Set(list(root, 'skills').filter((e) => e.isDirectory()).map((e) => e.name));

  // What many of them load, and sends to the programs of the plugin, is not what one of them knows: it is how that team
  // works together. A text many load without that is a rule of the trade, and stays.
  const loadedBy = new Map();
  for (const a of files) for (const s of a.skills) loadedBy.set(s, (loadedBy.get(s) || 0) + 1);
  const ofIsl = about.name === TEAM_NAME;
  const protocol = ofIsl ? THEIR_WAY.filter((s) => loadedBy.has(s)) : [...loadedBy].filter(([s, n]) => n >= 3 && n / files.length > 0.15 && OF_CLAUDE_CODE.test(readText(root, 'skills', s, 'SKILL.md') ?? '')).map(([s]) => s);
  const skill = new Map();
  const skillText = (s) => { if (!skill.has(s)) skill.set(s, withoutTheirTools(readHead(readText(root, 'skills', s, 'SKILL.md')).body, protocol)); return skill.get(s); };

  const routing = readRouting(root);
  const calls = new Map([...routing].map(([who, c]) => [plainName(who), c]));

  const doneHere = ofIsl ? files.filter((a) => Object.hasOwn(DONE_BY, a.name)).map((a) => ({ name: nice(a.name), by: DONE_BY[a.name] })) : [];
  const agents = files.filter((a) => !ofIsl || !Object.hasOwn(DONE_BY, a.name)).map((a) => {
    const own = a.skills.filter((s) => !protocol.includes(s) && skillNames.has(s));
    const parts = [foreword(about.title), withoutTheirTools(a.body, protocol)];
    let size = parts.join('\n\n').length;
    const leftOut = [];
    for (const s of own) {
      const text = skillText(s).replace(/^# .*\n+/, '');
      const pieces = text.split(/\n(?=## )/).filter((p) => p.trim());
      const fits = [];
      for (const p of pieces) {
        if (size + p.length + 60 <= LONGEST) { fits.push(p); size += p.length + 2; } else leftOut.push({ guide: s, part: /^## (.+)/.exec(p)?.[1].slice(0, 120) ?? s });
      }
      if (fits.length) { parts.push(`# What you know: ${s}\n\n${fits.join('\n\n')}`); size += s.length + 20; }
    }
    // What did not fit, the pages of a skill about one tool or language, and what it sends to by name: it can still open
    // them while it works.
    const pages = own.flatMap((s) => list(root, 'skills', s, 'references').filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => `${s}/${e.name.slice(0, -3)}`).sort());
    const everything = [a.body, ...own.map((s) => skillText(s))].join('\n');
    const named = [...skillNames].filter((s) => s.includes('-') && !own.includes(s) && !protocol.includes(s) && everything.includes(`\`${s}\``));
    const description = oneLine(a.description, about.title) || nice(a.name);
    const role = roleOf(a), theme = themeOf(a.name, description);
    const place = ofIsl ? placeInTeam(a.name) : null;
    const calledFor = calls.get(plainName(a.called)) ?? calls.get(plainName(a.name)) ?? (role === 'reviews' ? guessCalls({ name: a.name, theme }) : place?.calledFor ?? null);
    return {
      file: a.file, name: a.name, called: nice(a.name), description: place?.description ?? cut(description, 200), role, theme,
      instructions: parts.join('\n\n').slice(0, LONGEST).trim(), leftOut, guides: [...new Set([...leftOut.map((l) => l.guide), ...(ofIsl ? TAKEN_OVER[a.name] ?? [] : []), ...pages, ...named])].slice(0, MOST_GUIDES),
      calledFor: ofIsl ? alsoCalled(a.name, calledFor) : calledFor,
      ...(place?.owner ? { owner: place.owner } : {}),
    };
  });
  if (root === TEAM) agents.push(...ourFiles().map(readOurs));
  return { root, ...about, agents: agents.sort((x, y) => x.name.localeCompare(y.name)), protocol, doneHere };
}

/* ------------------------------------ the skills ------------------------------------ */

const pagesIn = (root, ...at) => list(root, ...at, 'references').filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => e.name.slice(0, -3)).filter((n) => PLAIN.test(n)).sort();
/** The pages of a skill about one tool or language. */
export const pagesOf = (root, skill) => pagesIn(root, 'skills', skill);
/** What a skill of a plugin says of itself, in one line. */
export const aboutSkill = (root, skill) => cut(String(readHead(readText(root, 'skills', skill, 'SKILL.md')).head.description ?? '').replace(/\s+/g, ' ').trim(), 200);

/** The skills in a folder of this machine, wherever they are in it: each is a folder with a `SKILL.md`. Its programs are left there. */
export function findSkills(folder) {
  const found = foldersIn(folder, (dir) => list(dir).some((e) => e.isFile() && e.name === 'SKILL.md'), 'Write the whole path of the folder of the skills.');
  if (!found.length) throw bad('There are no skills in this folder: each one is a folder with a file “SKILL.md”.');
  return found.slice(0, MOST_AGENTS).map((root) => {
    const { head, body } = readHead(readText(root, 'SKILL.md'));
    return {
      root, name: String(head.name || path.basename(root)), about: cut(String(head.description ?? '').replace(/\s+/g, ' ').trim(), 200), text: withoutTheirTools(body),
      pages: Object.fromEntries(pagesIn(root).slice(0, MOST_GUIDES).map((p) => [p, withoutTheirTools(readHead(readText(root, 'references', `${p}.md`)).body)]).filter(([, t]) => t)),
      programs: list(root, 'scripts').filter((e) => e.isFile()).length,
    };
  }).filter((s) => s.text);
}

/** One guide of the plugin (`skill`, or `skill/page`), as an agent reads it while it works. Null when it is not there any more. */
export function readGuide(root, name) {
  const [skill, page, ...more] = String(name).split('/');
  if (more.length || ![skill, page ?? skill].every((n) => PLAIN.test(n))) return null;
  const text = page === undefined ? readText(root, 'skills', skill, 'SKILL.md') : readText(root, 'skills', skill, 'references', `${page}.md`);
  return text === null ? null : withoutTheirTools(readHead(text).body);
}

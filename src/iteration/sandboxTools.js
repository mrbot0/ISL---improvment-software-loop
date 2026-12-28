import fs from 'node:fs';
import path from 'node:path';
import { notForThisAgent } from '../agents/specialists.js';
import { PRODUCT_DIRS, PRODUCT_WRITE_GLOBS, MAX_READ_BYTES } from '../config.js';
import { isSecret, offLimits } from '../core/offLimits.js';
import { matchesAny } from '../glob.js';
import { forbiddenPaths } from '../core/governance.js';
import { changedFiles, git, gitAsync } from '../sandbox/worktree.js';
import { runSuite } from '../sandbox/runSuite.js';
import { isTestPath, projectRoots, projectsTouched } from '../core/projectRoots.js';
import { mayMoveTest } from './testMoves.js';
import { asData } from '../core/untrusted.js';
import { parseCheckAll, testCommandFor, testFileCommand, toolMissing, whyNotRun } from './langRunners.js';
import { nearFailure, noteFullRun } from './nearTests.js';
import { readPage } from '../connect/outsidePages.js';
import { queryIndex } from '../context/knowledgeIndex.js';
import { newDuplicateMembers } from './staticAnalysis.js';
import { lineHistory, listFiles, outlineOf, referencesTo, replaceTexts, visibleFiles, withEndingsOf } from '../tools/codeTools.js';
import { provesRepair } from './proof.js';
import { readDocs } from '../tools/libraryDocs.js';
import { notesFor } from './libraryNews.js';
import { measure } from '../tools/measure.js';


/**
 * File tools for the implementer. Unlike the proposal agents (which only *draft*
 * changes), the implementer writes directly — but always into a throwaway sandbox
 * worktree, never the real repo, so "direct write" is still safe. Every path is
 * still validated against the write scope, the global denylist and secrets.
 */

// The implementer may only touch product source + docs — in the layout the ACTIVE
// project actually has. PRODUCT_WRITE_GLOBS is a live binding (empty until a project
// is activated), so it MUST be read at call time; capturing it here once at import
// silently forbids every real edit — the implementer then "produces no edits".
export const implementerWriteGlobs = () => PRODUCT_WRITE_GLOBS;

class ToolError extends Error {}

/** A file as the commit this sandbox was cut from has it. Null when it is not there. */
export function fileAtBase(root, rel) {
  try {
    return git(['show', `HEAD:${rel}`], root);
  } catch {
    return null;
  }
}

/** Run the tests of the project and take back every file they wrote: it is nobody's change, and it would land as one. */
async function leavingNothing(root, runTests) {
  let before = null;
  try { before = new Set(await changedFiles(root)); } catch { /* git cannot say, so nothing is taken back */ }
  try {
    return await runTests();
  } finally {
    let now = [];
    try { now = before ? await changedFiles(root) : []; } catch { /* the same */ }
    for (const f of now) {
      if (before.has(f)) continue;
      try {
        if (fileAtBase(root, f) == null) fs.rmSync(path.join(root, f), { force: true });
        else git(['checkout', '-q', 'HEAD', '--', f], root);
      } catch { /* still held by a program the tests started */ }
    }
  }
}

function resolve(sandboxRoot, p, { write = false } = {}) {
  if (typeof p !== 'string' || !p.trim()) throw new ToolError('path is required');
  const rel = p.replace(/\\/g, '/').replace(/^\.?\//, '');
  const abs = path.resolve(sandboxRoot, rel);
  const norm = path.relative(sandboxRoot, abs).split(path.sep).join('/');
  if (norm.startsWith('..') || path.isAbsolute(norm)) throw new ToolError(`path escapes the sandbox: ${p}`);
  if (offLimits(sandboxRoot, norm)) throw new ToolError(`path is not allowed: ${norm}`);
  if (write && !matchesAny(norm, implementerWriteGlobs())) {
    throw new ToolError(`writes are restricted to ${PRODUCT_DIRS.join(', ')} — not ${norm}`);
  }
  const [closed] = write ? forbiddenPaths([norm]) : [];
  if (closed) {
    throw new ToolError(
      `${norm} is protected by the operator (rule ${closed.rule}): no agent may change it, and a change that does is refused as a whole. `
        + 'Do your task without this file. If that is not possible, say in finish() what a person has to change there.',
    );
  }
  return { abs, rel: norm };
}

const text = (description) => ({ type: 'string', ...(description ? { description } : {}) });
const tool = (name, description, properties, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, ...(required.length ? { required } : {}) } } });

export const IMPLEMENTER_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Read a file (1-indexed line numbers). Always read before editing. For a LARGE file, jump to the ' +
        'code you need instead of reading blindly: pass {find:"<symbol or text>"} to center on the first ' +
        'match, or {offset:<line>, limit:<lines>} to read a specific range.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          find: { type: 'string', description: 'Show a window around the first line containing this text.' },
          offset: { type: 'number', description: '1-indexed line to start from.' },
          limit: { type: 'number', description: 'How many lines to return (default 200).' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or completely overwrite a file with new content. Supply the ENTIRE file. Use for new files or full rewrites.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
    },
  },
  tool('edit_file',
    'Replace an exact piece of text in a file with another. old_string must appear exactly once. Prefer this for surgical edits. '
      + 'To make several replacements that only make sense together, pass "edits" instead: they are applied in order, all of them or none.',
    {
      path: text(),
      old_string: text(),
      new_string: text(),
      edits: {
        type: 'array',
        description: 'Several replacements at once. "path" is needed only where the file is not the one above.',
        items: { type: 'object', properties: { path: text(), old_string: text(), new_string: text() }, required: ['old_string', 'new_string'] },
      },
    }, ['path']),
  tool('delete_file', 'Delete a file that nothing needs any more: the old copy after its code moved, a helper you replaced. Never a test. You are told who still names it.', { path: text() }, ['path']),
  tool('move_file', 'Move or rename a file. Whoever imports it from the old place has to be changed too: you are told who names it.', { from: text(), to: text() }, ['from', 'to']),
  tool('list_files', 'List the files of the project, optionally only those matching a glob such as "src/**/*.js".', { glob: text('Optional filter.') }),
  tool('outline', 'The functions, classes and routes a file declares, with their lines: a map of a file without reading all of it.', { path: text() }, ['path']),
  tool('find_references', 'Every place that uses a name (a function, a class, the path of a route). Ask before you change anything others may call.', { symbol: text('The name, e.g. "parseDate" or "/auth/login".') }, ['symbol']),
  tool('line_history', 'Which change wrote a line, when, and what it said about itself. Ask before removing something that looks odd: it may be there on purpose.',
    { path: text(), line: { type: 'number' }, end_line: { type: 'number' } }, ['path', 'line']),
  tool('read_docs', 'Read the documentation of a library, one page at a time: the copy installed with the project ("package"), or an official page of the web when the operator allows it ("url").',
    { package: text('Name of the library as the project declares it.'), url: text('https address of an official documentation page.'), find: text('Show the part that speaks of this.') }),
  {
    type: 'function',
    function: {
      name: 'search_code',
      description:
        'Search the codebase for a string or symbol (like grep). Use it to FIND an existing helper to ' +
        'reuse instead of writing a new one, to find WHERE to wire a new function in, and to confirm a ' +
        'symbol exists before you call it. Returns matching file:line results.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Text or symbol to search for, exactly as it is written in the code.' },
          regex: { type: 'boolean', description: 'True to read the query as a regular expression (POSIX extended). Default: the text itself.' },
          path: { type: 'string', description: 'Optional directory to limit the search to.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_knowledge',
      description:
        'Semantic search over the WHOLE codebase and the fleet\'s learned lessons — use it to ground ' +
        'your change: describe what you need in plain words (e.g. "where overlapping dates are refused", ' +
        '"how a failed request is retried") and get the most relevant files (with their key symbols) AND ' +
        'any past lesson/pitfall about that area, ranked. Better than search_code when you don\'t know ' +
        'the exact symbol. Prefer this to orient before editing an unfamiliar area.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'A natural-language description of what you are looking for.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_tests',
      description:
        'Run the project test suite (and a parse check) against your current changes in the sandbox. ' +
        'Returns pass/fail with output. Use it after editing to prove your change works before you finish — ' +
        'if it fails, fix the code and run again.',
      parameters: {
        type: 'object',
        properties: {
          project: { type: 'string', description: 'Folder of the project to test, e.g. "packages/core". Defaults to the projects of the files you changed.' },
          file: { type: 'string', description: 'Path of one test file, to run only that one while you work on it. Run everything once before finish().' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish',
      /*
       * `alreadySatisfied` exists because "I made no change" and "there was nothing to change"
       * were indistinguishable, and the difference is the whole outcome of the task.
       *
       * Measured over 120 runs: of 20 tasks that ended without an edit, **11 said some variant of
       * "X already exists with 28 tests / 656 lines of coverage"** — the agent had looked, found the
       * work done, and correctly declined. Every one was recorded as a failure, so the target stayed
       * in the queue and was proposed again, and again. Inferring this from the prose would mean
       * pattern-matching English; asking for it directly does not.
       */
      description:
        'Signal this task is complete. Call once the change is made and (ideally) verified, or if you decide no safe change is possible. '
        + 'If you made NO change because the work already exists in the codebase — the test file is already there, the guard is already in place — '
        + 'set alreadySatisfied:true and name the file you found in the summary. That is a correct outcome, not a failure, and it stops the task being reissued.',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          alreadySatisfied: {
            type: 'boolean',
            description: 'True when no edit was needed because the codebase already does what the task asked for.',
          },
        },
        required: ['summary'],
      },
    },
  },
];

/** Counting a gain needs something to count it with, and only who is asked for a gain needs it. */
export const MEASURE_TOOL = tool('measure',
  'Measure your change: the same small program runs on the code as it was and as it is now, several times each, and you get both times and what it printed. '
    + 'Print the number that matters when it is not a time (queries made, rows read). Say in finish() what you measured.',
  {
    script: text('A small program that uses the code you changed, with imports relative to the folder of the project. It must run on the old code too.'),
    language: { type: 'string', enum: ['js', 'py'] },
    test: text('Instead of a script: the path of a test file to time.'),
    project: text('Folder of the project the script belongs to. Default: the root.'),
  });

/** Only where a company has connected its pages. */
export const PAGE_TOOL = tool('read_company_page', 'Read a page the company wrote about its software: a decision, a rule, how something has to work. Its number is in the answer of search_knowledge.', {
  page: { type: 'integer', description: 'The number of the page.' },
  from: { type: 'integer', description: 'Where to go on, when the page was longer than one answer.' },
}, ['page']);

export const NEWS_TOOL = tool('release_notes', 'Which version of a library is the last, and what its newer versions say they changed. Only for a library this project declares.',
  { package: { type: 'string', description: 'Name of the library as the project declares it.' } }, ['package']);

const OF_THE_JOB = { performance: [MEASURE_TOOL], dependencies: [NEWS_TOOL], upgrade: [NEWS_TOOL] };

/** The tools of one task: those of every implementer, and those of the job it has. */
export const toolsFor = (agent, extra = []) => [...IMPLEMENTER_TOOLS.slice(0, -1), ...(OF_THE_JOB[agent] || []), ...extra, IMPLEMENTER_TOOLS.at(-1)];

/**
 * Search the text of a checkout. The query is text, not a pattern, unless `regex` is asked for: read as a
 * pattern, `list[0]` looks for "list0" and finds nothing, and the agent concludes the code is not there.
 * @returns {Promise<{lines:string[], error?:string}>}  `error` when git could not search, which is not "no matches"
 */
export async function grepCode(root, query, dirs = [], { regex = false, word = false } = {}) {
  try {
    const out = await gitAsync(['grep', '-nI', '--untracked', regex ? '-E' : '-F', ...(word ? ['-w'] : []), '-e', query, '--', ...dirs], root);
    return { lines: out.split('\n').filter((l) => l && !isSecret(l.slice(0, l.indexOf(':')))) };
  } catch (err) {
    if (err.status === 1) return { lines: [] }; // git grep says "nothing found" this way
    // More text than a child process may hand back: the first part of it is an answer all the same.
    if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return { lines: String(err.stdout || '').split('\n').slice(0, -1).filter((l) => !isSecret(l.slice(0, l.indexOf(':')))) };
    return { lines: [], error: String(err.stderr || err.message).trim().split('\n').pop().slice(0, 200) };
  }
}

/**
 * Build the implementer tool handlers bound to one sandbox. Tracks which files
 * were touched so the engine can report and diff them.
 *
 * `held` maps a file to who is changing it at this moment, in another sandbox. Two versions of one file
 * cannot both land, so the edit is refused here, where the agent can still choose another way. `more` holds the
 * handlers that need who else is at work (a question to a colleague, a problem left to another agent).
 * @returns {{ handlers, touched: () => string[], created: () => string[], duplicates: () => string[] }}
 */
export function makeImplementerTools(sandboxRoot, { held = new Map(), more = {}, agent = null } = {}) {
  const touched = new Set();
  const created = new Set(); // files this task created from scratch (dead-code risk)
  const original = new Map(); // each touched file as this task found it
  const movedTests = new Set(); // where a test that was there before is now: it is still not this task's to delete

  const target = (p) => {
    const at = resolve(sandboxRoot, p, { write: true });
    if (held.has(at.rel)) {
      throw new ToolError(
        `${at.rel} is being changed right now by ${held.get(at.rel)}, and only one version can land. Leave it alone: `
          + 'make your change in the files of your task, and say in finish() what is still needed there.',
      );
    }
    const refused = agent && notForThisAgent(agent, at.rel, { isNew: original.has(at.rel) ? original.get(at.rel) === null : !fs.existsSync(at.abs) });
    if (refused) throw new ToolError(`${at.rel}: ${refused}.`);
    if (!original.has(at.rel)) original.set(at.rel, fs.existsSync(at.abs) ? fs.readFileSync(at.abs, 'utf8') : null);
    return at;
  };

  const duplicates = () => [...touched].flatMap((rel) => {
    let now;
    try { now = fs.readFileSync(path.join(sandboxRoot, rel), 'utf8'); } catch { return []; }
    return newDuplicateMembers(rel, original.get(rel), now).map((d) =>
      `DUPLICATE MEMBER in ${rel}: class ${d.cls} now defines ${d.name} twice ("${d.first}" and "${d.second}"). `
        + 'The later one silently replaces the earlier one, and no test has to notice. Keep one, or rename yours.');
  });

  /** Who still names a file that is not there any more, so the agent does not have to go and look. */
  const stillNaming = async (rel) => {
    const stem = path.posix.basename(rel).replace(/\.[^.]+$/, '');
    const name = /^(index|mod|__init__|main)$/.test(stem) ? path.posix.basename(path.posix.dirname(rel)) : stem;
    if (name.length < 3) return '';
    const { lines } = await grepCode(sandboxRoot, name, PRODUCT_DIRS, { word: true });
    const others = lines.filter((l) => !l.startsWith(`${rel}:`)).slice(0, 10).map((l) => l.slice(0, 200));
    return others.length ? `\nLines that still say "${name}" — change those that mean the old file:\n${asData(others.join('\n'), `who names ${rel}`)}` : '';
  };
  const forget = (rel) => {
    created.delete(rel);
    if (original.get(rel) === null) touched.delete(rel); // it was not there before this task: nothing is left to report
    else touched.add(rel);
  };

  const handlers = {
    list_files: ({ glob } = {}) => listFiles(visibleFiles(sandboxRoot), glob),

    outline({ path: p }) {
      const { abs, rel } = resolve(sandboxRoot, p);
      return fs.existsSync(abs) ? outlineOf(rel, fs.readFileSync(abs, 'utf8')) : `File does not exist: ${rel}`;
    },

    find_references: ({ symbol }) => referencesTo(sandboxRoot, visibleFiles(sandboxRoot), symbol),

    line_history: ({ path: p, line, end_line }) => lineHistory(sandboxRoot, resolve(sandboxRoot, p).rel, line, end_line ?? line),

    read_docs: (args) => readDocs(sandboxRoot, args),

    read_company_page: readPage,
    release_notes: ({ package: name }) => notesFor(name, { root: sandboxRoot }),

    measure: (args) => leavingNothing(sandboxRoot, () => measure(sandboxRoot, new Map([...original].filter(([rel]) => touched.has(rel))), args)),

    async delete_file({ path: p }) {
      const { abs, rel } = target(p);
      if (!fs.existsSync(abs)) return `File does not exist: ${rel}`;
      if (!fs.statSync(abs).isFile()) return `${rel} is a folder. Delete its files, one at a time.`;
      if (movedTests.has(rel) || (original.get(rel) !== null && isTestPath(rel))) return `${rel} is a test, and a test is never deleted. If what it checks has changed on purpose, change the test.`;
      fs.rmSync(abs);
      forget(rel);
      return `Deleted ${rel}. If other code used something public in it, the change is refused unless your task says that removing it is the point.${await stillNaming(rel)}`;
    },

    async move_file({ from, to }) {
      const a = target(from);
      const b = target(to);
      if (!fs.existsSync(a.abs) || !fs.statSync(a.abs).isFile()) return `File does not exist: ${a.rel}`;
      if (fs.existsSync(b.abs)) return `There is already something at ${b.rel}. Choose another name, or delete it first.`;
      const isNew = created.has(a.rel);
      if (movedTests.has(a.rel) || (original.get(a.rel) !== null && isTestPath(a.rel))) {
        if (!mayMoveTest(sandboxRoot, a.rel, b.rel)) {
          return `${a.rel} is a test, and ${b.rel} is not a place where tests are looked for. Keep the kind of name it has, and its folder or one that already has tests like it.`;
        }
        movedTests.delete(a.rel);
        movedTests.add(b.rel);
      }
      fs.mkdirSync(path.dirname(b.abs), { recursive: true });
      fs.renameSync(a.abs, b.abs);
      forget(a.rel);
      touched.add(b.rel);
      if (isNew) created.add(b.rel);
      return `Moved ${a.rel} to ${b.rel}. The paths it imports are as they were: check them.${await stillNaming(a.rel)}`;
    },

    async search_code({ query, path: scope, regex }) {
      if (typeof query !== 'string' || !query.trim()) return 'query is required';
      const dirs = scope ? [scope.replace(/\\/g, '/').replace(/^\.?\//, '')] : PRODUCT_DIRS;
      const found = await grepCode(sandboxRoot, query, dirs, { regex: regex === true });
      if (found.error) return `The search could not be done: ${found.error}. This is not "no matches": change the query and try again.`;
      if (!found.lines.length) return `No matches for "${query}".`;
      const shown = found.lines.slice(0, 40).join('\n');
      return `${found.lines.length} match(es) for "${query}"${found.lines.length > 40 ? ' (showing 40)' : ''}:\n${shown}`;
    },

    async search_knowledge({ query }) {
      if (typeof query !== 'string' || !query.trim()) return 'query is required';
      try {
        const { results, mode } = await queryIndex(query, { k: 8 });
        if (!results?.length) return `No knowledge matches for "${query}".`;
        const lines = results.map((r) => {
          if (r.kind === 'page') return `- [company page ${r.page}] ${r.title}: ${r.snippet.replace(/\s+/g, ' ')}`;
          if (r.kind === 'research') return `- [found online] ${r.title}: ${r.snippet.replace(/\s+/g, ' ')}`;
          const tag = r.kind === 'memory' ? 'lesson' : r.kind === 'change' ? 'past change' : 'code';
          const extra = r.kind === 'memory'
            ? ` — ${r.snippet}`
            : r.kind === 'change'
              ? ` (${r.sha}, score ${r.changeScore ?? '—'})`
              : r.symbol ? ` ${r.symbol}, lines ${r.line}-${r.endLine}` : (r.symbols?.length ? ` {${r.symbols.slice(0, 6).join(', ')}}` : '');
          return `- [${tag}] ${r.title}${extra}`;
        });
        return `Top matches for "${query}" (${mode}):\n${lines.join('\n')}\n` +
          'Read the most relevant one with read_file (offset: its first line) before editing.' +
          (results.some((r) => r.kind === 'page') ? ' A company page is read with read_company_page: it says what was decided, and the code may not do it yet.' : '');
      } catch (e) {
        return `Knowledge search unavailable (${e.message}). Fall back to search_code.`;
      }
    },

    read_file({ path: p, find = null, offset = null, limit = null }) {
      const { abs, rel } = resolve(sandboxRoot, p);
      if (!fs.existsSync(abs)) return `File does not exist: ${rel}`;
      const raw = fs.readFileSync(abs, 'utf8');
      const lines = raw.split('\n');
      const number = (arr, from) => arr.map((l, i) => `${String(from + i + 1).padStart(4)}  ${l}`).join('\n');

      // {find}: jump to the first match — the way to locate code in a 200KB file.
      if (find && String(find).trim()) {
        const needle = String(find);
        const idx = lines.findIndex((l) => l.includes(needle));
        if (idx < 0) return `"${needle}" not found in ${rel} (${lines.length} lines). Try a different symbol.`;
        const from = Math.max(0, idx - 12);
        const to = Math.min(lines.length, idx + 120);
        return `=== ${rel} (lines ${from + 1}-${to}, around "${needle}") ===\n` + number(lines.slice(from, to), from);
      }

      // {offset,limit}: read a specific range without pulling the whole file.
      if (offset != null || limit != null) {
        const from = Math.max(0, (Number(offset) || 1) - 1);
        const to = Math.min(lines.length, from + (Number(limit) || 200));
        return `=== ${rel} (lines ${from + 1}-${to} of ${lines.length}) ===\n` + number(lines.slice(from, to), from);
      }

      // Whole file, but capped — and now we say so explicitly and tell the model how to see the rest.
      if (raw.length > MAX_READ_BYTES) {
        const shown = raw.slice(0, MAX_READ_BYTES).split('\n');
        return (
          `=== ${rel} (first ${shown.length} lines of ${lines.length} — file is ${Math.round(raw.length / 1000)}KB. ` +
          `Use read_file {find:"<symbol>"} or {offset,limit} to see the rest) ===\n` +
          number(shown, 0)
        );
      }
      return `=== ${rel} ===\n` + number(lines, 0);
    },

    write_file({ path: p, content }) {
      if (typeof content !== 'string') return 'content must be a string';
      const { abs, rel } = target(p);
      const existed = fs.existsSync(abs);
      // The same CRLF trap as `edit_file`, in the other direction: a model emits `\n`, and rewriting
      // a CRLF file with it changes EVERY line. The diff then claims the whole file was rewritten —
      // which trips the change-size budget, drowns the real edit in review, and makes an honest
      // three-line change indistinguishable from a rewrite.
      let out;
      if (existed) {
        const old = fs.readFileSync(abs, 'utf8');
        if (old.length > 200 && content.length < old.length * 0.4)
          return `Rejected: new content for ${rel} is <40% of the original — you are likely truncating it. Read it and supply the complete file.`;
        out = withEndingsOf(old, content);
      } else {
        // A NEW file follows the repository's prevailing convention rather than the model's, so it
        // does not stand out as the one file with different endings.
        out = repoUsesCrlf(sandboxRoot) ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n/g, '\n');
      }
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, out, 'utf8');
      touched.add(rel);
      if (!existed) created.add(rel);
      return `${existed ? 'Overwrote' : 'Created'} ${rel} (${content.split('\n').length} lines).`;
    },

    edit_file({ path: p, old_string, new_string, edits }) {
      const list = Array.isArray(edits) && edits.length ? edits : [{ old_string, new_string }];
      const perFile = new Map();
      for (const [i, e] of list.entries()) {
        const { abs, rel } = target(e?.path || p);
        if (!fs.existsSync(abs)) return `File does not exist: ${rel}`;
        if (!perFile.has(rel)) perFile.set(rel, { abs, list: [], at: [] });
        perFile.get(rel).list.push(e);
        perFile.get(rel).at.push(i);
      }
      const ready = [];
      for (const [rel, f] of perFile) {
        const got = replaceTexts(fs.readFileSync(f.abs, 'utf8'), f.list);
        if (got.text === undefined) {
          const which = list.length > 1 ? `Edit ${f.at[got.at] + 1} of ${list.length} did not work, so NONE was made. ` : '';
          return which + sayMissed(rel, got);
        }
        ready.push([rel, f.abs, got.text]);
      }
      for (const [rel, abs, now] of ready) { fs.writeFileSync(abs, now, 'utf8'); touched.add(rel); }
      return `Edited ${ready.map(([rel]) => rel).join(', ')}${list.length > 1 ? ` (${list.length} replacements)` : ''}.`;
    },

    async run_tests({ project, file } = {}) {
      // Parse-check the touched files first: fast, and it says which line is wrong.
      const { issues } = await parseCheckAll(sandboxRoot, [...touched]);
      if (issues.length) return `✕ PARSE ERROR:\n${issues.slice(0, 4).join('\n')}\nFix it before running tests.`;
      const twice = duplicates();
      if (twice.length) return `✕ ${twice.slice(0, 4).join('\n')}\nFix it before running tests.`;

      if (file) {
        const { rel } = resolve(sandboxRoot, file);
        if (!fs.existsSync(path.join(sandboxRoot, rel))) return `File does not exist: ${rel}`;
        const one = testFileCommand(sandboxRoot, rel);
        if (!one) return `The tests of this project cannot be run one file at a time. Call run_tests without "file".`;
        const res = await leavingNothing(sandboxRoot, () => runSuite(sandboxRoot, one));
        if (toolMissing(res)) return `The test did not run: ${whyNotRun(res, one.id)}.`;
        return res.exitCode === 0
          ? `✓ ${rel} passes (${one.id}, ${res.ms}ms). The other tests have not run: call run_tests without "file" once before finish().`
          : `✕ ${rel} FAILS (${one.id}, exit ${res.exitCode}).\n\n--- output (tail) ---\n${(res.output || '').slice(-2500)}`;
      }

      let dirs = projectsTouched(sandboxRoot, [...touched]);
      if (project) {
        const asked = String(project).replace(/\\/g, '/').replace(/\/+$/, '') || '.';
        const known = projectRoots(sandboxRoot);
        if (asked !== '.' && !known.includes(asked)) return `There is no project in "${asked}". Projects: ${known.join(', ') || '(none)'}.`;
        dirs = [asked];
      }
      const ran = [];
      const notRun = [];
      const seen = new Set();
      for (const dir of dirs) {
        const suite = testCommandFor(sandboxRoot, dir);
        if (!suite || seen.has(suite.cwd)) continue;
        seen.add(suite.cwd);
        const near = await leavingNothing(sandboxRoot, () => nearFailure(sandboxRoot, { dir, suite, changed: [...touched] }));
        if (near) {
          return `✕ ${near.file} FAILS (${suite.id}, exit ${near.exitCode}). It speaks of what you changed, so it ran first and the other tests have not run yet. `
            + `Fix the code and run_tests again.\n\n--- output (tail) ---\n${(near.output || '').slice(-2500)}`;
        }
        const res = await leavingNothing(sandboxRoot, () => runSuite(sandboxRoot, suite));
        if (toolMissing(res)) { notRun.push(whyNotRun(res, suite.id)); continue; }
        if (res.exitCode !== 0) {
          return `✕ tests FAIL in ${dir} (${suite.id}, exit ${res.exitCode}). Fix the code and run_tests again.\n\n--- output (tail) ---\n${(res.output || '').slice(-2500)}`;
        }
        noteFullRun(dir, suite, res.ms);
        ran.push(`${dir} (${suite.id}, ${res.ms}ms)`);
      }
      if (!ran.length) return `The files parse, but ${notRun[0] || 'no runnable test suite covers them'}.`;
      return `✓ tests PASS: ${ran.join(', ')}. Your change is verified — call finish().`;
    },

    finish({ summary, alreadySatisfied }) {
      // The marker carries the flag so the caller can tell "nothing needed doing" from "I could not
      // do it" — two outcomes that look identical in a diff and mean opposite things for the queue.
      return `__FINISH__${alreadySatisfied ? '__SATISFIED__' : ''}${summary || 'done'}`;
    },
  };

  /** Does a test of this task fail on the code as it was, and pass on it as it is? */
  async function prove() {
    const changed = new Map([...original].filter(([rel]) => touched.has(rel)));
    const tests = [...changed.keys()].filter((rel) => isTestPath(rel) && fs.existsSync(path.join(sandboxRoot, rel)));
    if (!projectsTouched(sandboxRoot, [...changed.keys()]).some((dir) => testCommandFor(sandboxRoot, dir))) return { status: 'not_run', why: 'this project has no tests that can be run here' };
    if (!tests.length) return { status: 'no_test', why: 'no test was written' };
    const code = new Map([...changed].filter(([rel]) => !tests.includes(rel)));
    let last;
    for (const test of tests.slice(0, 3)) {
      last = { test, ...(await leavingNothing(sandboxRoot, () => provesRepair(sandboxRoot, code, test))) };
      if (last.status === 'proved') break;
    }
    return last;
  }

  return { handlers: { ...handlers, ...more }, touched: () => [...touched], created: () => [...created], duplicates, prove };
}

/** Why a replacement was not made, with what the file has instead: an agent told only "not found" spends its steps reading again. */
export function sayMissed(rel, { why, times, near }) {
  if (why === 'empty') return 'old_string is required';
  if (why === 'many') return `old_string appears ${times} times in ${rel} — make it unique with more surrounding context.`;
  if (!near) return `old_string not found in ${rel}, and nothing there looks like it. Read the file and copy the exact text.`;
  return `old_string not found in ${rel}. The closest text is at line${near.to > near.from ? `s ${near.from}-${near.to}` : ` ${near.from}`}${near.onlySpaces ? ', and only the spaces differ' : ''}. `
    + `This is exactly what is there; copy it from here:\n${asData(near.text, rel)}`;
}

/**
 * Does this checkout use CRLF? Sampled from `.gitattributes` and a handful of real source files
 * rather than assumed from `process.platform`: a Windows machine can hold an LF repository and a
 * Linux CI can check out CRLF, so the platform is the wrong thing to ask.
 *
 * Cached per sandbox — a worktree's convention does not change while an iteration runs, and this
 * would otherwise read files on every `write_file` call.
 */
const _eolCache = new Map();
function repoUsesCrlf(root) {
  if (_eolCache.has(root)) return _eolCache.get(root);
  let crlf = false;
  try {
    const attrs = path.join(root, '.gitattributes');
    if (fs.existsSync(attrs) && /eol\s*=\s*crlf/i.test(fs.readFileSync(attrs, 'utf8'))) {
      crlf = true;
    } else {
      // Sample real files: whichever ending dominates the code is the one a new file should use.
      let seenCrlf = 0;
      let seenLf = 0;
      for (const dir of PRODUCT_DIRS.length ? PRODUCT_DIRS : ['.']) {
        const base = path.join(root, dir);
        if (!fs.existsSync(base)) continue;
        for (const f of sampleSourceFiles(base, 5)) {
          const s = fs.readFileSync(f, 'utf8');
          seenCrlf += (s.match(/\r\n/g) || []).length;
          seenLf += (s.match(/(?<!\r)\n/g) || []).length;
        }
      }
      crlf = seenCrlf > seenLf;
    }
  } catch {
    crlf = false; // unreadable — LF is the safer default; it is what git stores.
  }
  _eolCache.set(root, crlf);
  return crlf;
}

/** A few source files from a directory tree, for sniffing conventions. Bounded, never recursive-deep. */
function sampleSourceFiles(dir, want, depth = 0, out = []) {
  if (out.length >= want || depth > 3) return out;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (out.length >= want) break;
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) sampleSourceFiles(full, want, depth + 1, out);
    else if (/\.(js|jsx|ts|tsx|py|go|rb|java|php|cs)$/.test(e.name)) out.push(full);
  }
  return out;
}

export { ToolError };

import { REPO_ROOT } from '../config.js';
import { directDependencies } from '../core/dependencyManifests.js';
import { redactText } from '../core/egress.js';
import { repoFiles } from '../core/projectRoots.js';
import { addFeature, listFeatures, splitFeature } from '../db_iteration.js';
import { offLimits } from '../core/offLimits.js';
import { grepCode } from '../iteration/sandboxTools.js';
import { ofField } from '../core/ofField.js';

/**
 * WORK THAT STARTS FROM SOMETHING A PERSON HAS IN HAND: an error, or a version to move to.
 *
 * Both could be written as an ordinary entry of the backlog. What is lost that way is what makes them easy: the error
 * names the files, and a move to a new version has a shape that is always the same.
 */
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const LONGEST = 12_000;

/* Where a trace names a file, in the ways the languages write it: `at f (src/a.js:12:5)`, `File "a.py", line 12`, `a.go:12`, `A.java:12`. */
const ENDS = /\.[A-Za-z]\w{0,5}(?="?,? line \d|:\d|\(\d)/g;
const NUMBER = /^(?:"?,? line |:|\()(\d{1,6})/;
const IN_A_PATH = /[\w@.()[\]\\/ +~-]/;
/* What was pasted may be anything: each line is looked at up to here, and a path is read backwards from where it ends. */
const LONGEST_LINE = 2000, LONGEST_PATH = 300;
function* namedPlaces(text) {
  for (const whole of String(text).split('\n')) {
    const line = whole.slice(0, LONGEST_LINE);
    for (const m of line.matchAll(ENDS)) {
      const end = m.index + m[0].length;
      let start = m.index;
      while (start > 0 && m.index - start < LONGEST_PATH && IN_A_PATH.test(line[start - 1])) start--;
      if (start < m.index) yield [line.slice(start, end), NUMBER.exec(line.slice(end, end + 20))?.[1]];
    }
  }
}

/** What a person pastes or writes, without the secrets in it. They are looked for before it is cut, or half of one would stay. */
const said = (text, longest) => redactText(String(text || '').trim().slice(0, 4 * longest)).text.slice(0, longest);
const NOTE = 1000;

/**
 * The files of this project that a trace goes through, the nearest to the failure first. A trace is written where the
 * program ran, so its paths begin with folders that are not here: what counts is how they end.
 */
export function placesIn(text, files = repoFiles(REPO_ROOT)) {
  const byName = new Map();
  for (const f of files) { const name = f.split('/').pop().toLowerCase(); byName.set(name, [...(byName.get(name) || []), f]); }
  const out = [];
  for (const [raw, line] of namedPlaces(text)) {
    const parts = raw.trim().replace(/\\/g, '/').split(/[/ (]/).filter(Boolean);
    if (/node_modules|site-packages|\/vendor\/|\/usr\/lib/.test(raw.replace(/\\/g, '/'))) continue;
    let found = null;
    for (let n = parts.length; n > 0 && !found; n--) {
      const tail = parts.slice(-n).join('/').toLowerCase();
      const same = (byName.get(parts.at(-1).toLowerCase()) || []).filter((f) => f.toLowerCase() === tail || f.toLowerCase().endsWith(`/${tail}`));
      if (same.length === 1) [found] = same;
      else if (same.length > 1) break; // two files end this way: the trace does not say which
    }
    if (found && !out.some((p) => p.file === found && p.line === Number(line))) out.push({ file: found, line: Number(line) });
  }
  return out.slice(0, 8);
}

/** The line that says what went wrong, among the ones that say where. */
export function whatWentWrong(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const says = lines.filter((l) => /(error|exception|panic|fatal|failed|failure|cannot|undefined|traceback)\b/i.test(l) && !/^(at |File "|Traceback )/.test(l));
  // In Python the reason is at the end, elsewhere it is at the beginning.
  return (/^Traceback /m.test(text) ? says.at(-1) : says[0]) ?? lines[0] ?? '';
}

export function repairFromError({ error, note = '' } = {}) {
  const text = said(error, LONGEST);
  const words = said(note, NOTE);
  if (text.length < 15) throw ofField('error', bad('Paste the whole error, with the lines that say where it happened.'));
  const places = placesIn(text).filter((p) => !offLimits(REPO_ROOT, p.file));
  const title = `Repair: ${whatWentWrong(text).slice(0, 150)}`;
  const open = listFeatures({ limit: 400 }).find((f) => f.title === title && ['pending', 'in_progress', 'split'].includes(f.status));
  if (open) return { id: open.id, title, places, known: true };
  const id = addFeature({
    title: listFeatures({ limit: 400 }).some((f) => f.title === title) ? `${title} (${new Date().toISOString().slice(0, 16).replace('T', ' ')})` : title,
    description: [
      words && `What the person who reports it says: ${words}`,
      places.length ? `Files of this project in it: ${places.map((p) => `${p.file}:${p.line}`).join(', ')}` : 'It names no file of this project.',
      `The error:\n${text}`,
    ].filter(Boolean).join('\n\n'),
    source: 'operator', priority: 95, agent: 'debugger',
  });
  return { id, title, places, known: false };
}

/** The libraries whose version could be moved: the ones the project declares itself. */
export const movable = (root = REPO_ROOT) => {
  const seen = new Map();
  for (const d of directDependencies(root)) if (!seen.has(d.name)) seen.set(d.name, { name: d.name, version: d.version ?? null, ecosystem: d.ecosystem });
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
};

/**
 * A move to a new major version, in three stages that each leave the program working. The order is always the same, so
 * it is not left to a model: first what works with both versions, then the version, then what is left behind.
 */
export async function planUpgrade({ library, to = '', note = '' } = {}) {
  const dep = movable().find((d) => d.name === String(library || '').trim());
  if (!dep) throw ofField('library', bad('This project does not declare a library with that name.'));
  const target = String(to).trim().replace(/^v/i, '').slice(0, 40);
  if (target && !/^[\w.+-]+$/.test(target)) throw ofField('to', bad('Write the version as a number, for example 5 or 5.2.0.'));
  const where = target ? `${dep.name} ${target}` : `the last version of ${dep.name}`;
  const { lines } = await grepCode(REPO_ROOT, dep.name, [], { word: true });
  const files = [...new Set(lines.map((l) => l.slice(0, l.indexOf(':'))))].filter((f) => !/\.(md|lock|txt)$|lock\.json$/i.test(f));
  const uses = files.length ? `Files that name it today (${files.length}): ${files.slice(0, 25).join(', ')}${files.length > 25 ? ', …' : ''}` : 'No file of the code names it.';
  const words = said(note, NOTE);
  const about = [`This project uses ${dep.name} ${dep.version || '(the version is not written)'}.`, uses, words && `What the person who asks says: ${words}`].filter(Boolean).join('\n');
  const title = `Move to ${where}`;
  if (listFeatures({ limit: 400 }).some((f) => f.title === title && ['pending', 'in_progress', 'split'].includes(f.status))) throw bad('This move is already in the backlog.');
  const id = addFeature({ title, description: about, source: 'operator', priority: 80, agent: 'upgrade' });
  const stages = splitFeature(id, [
    { title: `Prepare the code for ${where}`, description: `${about}\n\nThis stage: find with release_notes what ${where} removes, renames or does differently, and replace those uses with what works on BOTH versions. The version stays the one it is.` },
    { title: `Change the version: ${where}`, description: `${about}\n\nThis stage: change the version in the file that declares it, and the few places that cannot work on both versions. Say in finish() which command installs it, because the lock file is made again by whoever installs.` },
    { title: `Tidy up after the move to ${where}`, description: `${about}\n\nThis stage: remove what was there only for the old version, use the new way where the old one still works but is on its way out, and correct the documents that name the old version.` },
  ]);
  return { id, title, stages, files: files.length };
}

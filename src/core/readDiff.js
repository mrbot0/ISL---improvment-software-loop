/**
 * WHAT A CHANGE SAYS, READ ONCE FOR ALL.
 *
 * Every check used to read the text of a change by itself, and all of them made the same mistake: a line that starts
 * with `+++` or `---` was taken for the name of a file. It is one only outside a block. Inside, it is a line of code
 * that starts with `++` or `--`: a new `++calls; eval(input)` was seen by none of them. So the lines each block
 * announces (`@@ -4,3 +10,5 @@`) are counted, and until they are over whatever comes is code.
 *
 * A name with an accent or a quote may come written by git as "b/caff\303\250.js": it is turned back into the name.
 */
const HUNK = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const ESCAPES = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };

/** The path on a `---` or `+++` line, or null for /dev/null. */
function pathOn(line) {
  let p = line.slice(4);
  const quoted = /^"((?:[^"\\]|\\.)*)"/.exec(p);
  if (quoted) {
    const bytes = [];
    for (const m of quoted[1].matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/gs)) {
      if (m[1]) bytes.push(parseInt(m[1], 8)); else if (m[2]) bytes.push(ESCAPES[m[2]] ?? m[2].charCodeAt(0)); else bytes.push(...Buffer.from(m[3]));
    }
    p = Buffer.from(bytes).toString('utf8');
  } else p = p.replace(/\t.*$/, '').trim();
  return p === '/dev/null' || !p ? null : p.replace(/^[ab]\//, '');
}

/**
 * @param {string} diff
 * @returns {{path:string|null, isNew:boolean, isGone:boolean, added:{line:number|null, text:string}[], removed:{text:string}[], body:string[]}[]}
 *   `path` is the name the file has after the change, or had when it was taken away; null for a piece of a change with no name on it.
 *   `line` is where the new line is in the new file, when the change says it.
 */
export function readDiff(diff) {
  const files = [];
  let file = null;
  let from; //         the path on the last `---`, waiting for its `+++`
  let old = 0; //      lines this block still has to show, of the file as it was
  let fresh = 0; //    and as it becomes
  let line = null;
  const start = (f) => { file = { path: null, isNew: false, isGone: false, added: [], removed: [], body: [], ...f }; files.push(file); old = fresh = 0; line = null; };
  const lines = String(diff ?? '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (old <= 0 && fresh <= 0) {
      if (raw.startsWith('diff --git ')) { file = null; from = undefined; continue; }
      if (raw.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) { from = pathOn(raw); continue; }
      if (raw.startsWith('+++ ')) { const to = pathOn(raw); start({ path: to ?? from ?? null, isNew: from === null && to !== null, isGone: to === null }); from = undefined; continue; }
    }
    const hunk = HUNK.exec(raw);
    if (hunk) {
      if (!file) start({});
      file.body.push(raw);
      old = Number(hunk[1] ?? 1);
      fresh = Number(hunk[3] ?? 1);
      line = fresh ? Number(hunk[2]) : null; // a block that only takes away has no line in the new file
      continue;
    }
    const sign = raw[0];
    if (sign === '+' || sign === '-') {
      if (!file) start({});
      file.body.push(raw);
      if (sign === '+') { file.added.push({ line, text: raw.slice(1) }); if (line !== null) line++; fresh--; } else { file.removed.push({ text: raw.slice(1) }); old--; }
    } else if (sign === ' ' || raw === '') {
      file?.body.push(raw);
      if (line !== null) line++;
      old--; fresh--;
    } else if (sign === '\\') file?.body.push(raw); // "\ No newline at end of file"
    else { // the block is over before it said
      old = fresh = 0;
      line = null;
      if (raw.startsWith('diff --git ')) { file = null; from = undefined; }
    }
  }
  return files;
}

/** The files git shows no line of, the ones taken away too: it holds them for pictures and the like, or was told to by a `.gitattributes`. */
export const unshown = (diff) => [...String(diff ?? '').matchAll(/^Binary files (?:.+ and "?b\/(.+?)"?|"?a\/(.+?)"? and \/dev\/null) differ\r?$/gm)].map((m) => m[1] ?? m[2]);

/** How many lines came in and went out. */
export function countLines(diff) {
  const files = readDiff(diff);
  return { additions: files.reduce((n, f) => n + f.added.length, 0), deletions: files.reduce((n, f) => n + f.removed.length, 0) };
}

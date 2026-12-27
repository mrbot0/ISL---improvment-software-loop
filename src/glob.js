/**
 * Minimal glob matcher. Supports `**`, `*`, `?` and `{a,b}`.
 * Deliberately dependency-free: it only has to be correct for the patterns
 * we let agents configure as scopes, and being able to audit it matters more
 * than covering every edge of the POSIX spec.
 *
 * A pattern may come from somebody else (the rules of a plugin). As a regular expression one with many wildcards tries
 * every way of sharing the path out among them, and a dozen of asterisks stop ISL for half a minute: those are read one
 * piece at a time instead, with the same answer.
 */
const cache = new Map();
const MOST_CHOICES = 3; // wildcards and groups a regular expression is trusted with: `src/**/*.{js,ts}`

/** The pieces of a pattern: a letter, or `?`, `*`, `**`, `**` with its slash and a group of alternatives. */
function pieces(glob) {
  const out = [];
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      // `**/` may match zero directories, so make the slash optional.
      if (glob[i + 2] === '/') { out.push({ is: 'folders' }); i += 2; } else { out.push({ is: 'all' }); i += 1; }
    } else if (c === '*') out.push({ is: 'name' });
    else if (c === '?') out.push({ is: 'one' });
    else if (c === '{' && glob.indexOf('}', i) !== -1) {
      const end = glob.indexOf('}', i);
      out.push({ is: 'group', of: glob.slice(i + 1, end).split(',').map(pieces) });
      i = end;
    } else out.push({ is: 'letter', c });
  }
  return out;
}

const choices = (list) => list.reduce((n, p) => n + (p.is === 'group' ? 1 + p.of.reduce((m, a) => m + choices(a), 0) : p.is === 'letter' || p.is === 'one' ? 0 : 1), 0);

const AS_TEXT = { folders: '(?:.*\\/)?', all: '.*', name: '[^/]*', one: '[^/]' };
const source = (list) => list.map((p) => (p.is === 'letter' ? p.c.replace(/[.+^$()|[\]\\{}]/, '\\$&') : p.is === 'group' ? `(?:${p.of.map(source).join('|')})` : AS_TEXT[p.is])).join('');

const ends = (c) => c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029'; // what `.` does not match
/** From the places of `path` reached so far to the ones reached after these pieces: a path once for each piece, never more. */
function walk(path, list, from) {
  let at = from;
  for (const p of list) {
    const next = new Uint8Array(path.length + 1);
    if (p.is === 'group') for (const a of p.of) walk(path, a, at).forEach((yes, i) => { if (yes) next[i] = 1; });
    else {
      let open = false; // somewhere before, on the same line, a `**/` began
      for (let i = 0; i <= path.length; i++) {
        const before = path[i - 1];
        if (p.is === 'letter') next[i] = i && at[i - 1] && before === p.c ? 1 : 0;
        else if (p.is === 'one') next[i] = i && at[i - 1] && before !== '/' ? 1 : 0;
        else if (p.is === 'name') next[i] = at[i] || (i && next[i - 1] && before !== '/') ? 1 : 0;
        else if (p.is === 'all') next[i] = at[i] || (i && next[i - 1] && !ends(before)) ? 1 : 0;
        else {
          if (i && ends(before)) open = false;
          next[i] = at[i] || (open && before === '/') ? 1 : 0;
          if (at[i]) open = true;
        }
      }
    }
    at = next;
  }
  return at;
}

function compile(glob) {
  const list = pieces(glob);
  if (choices(list) <= MOST_CHOICES) { const re = new RegExp(`^${source(list)}$`); return (p) => re.test(p); }
  return (p) => { const start = new Uint8Array(p.length + 1); start[0] = 1; return walk(p, list, start)[p.length] === 1; };
}

/** @param {string} p POSIX-style, repo-relative path (no leading `./`). */
export function matches(p, glob) {
  let same = cache.get(glob);
  if (!same) cache.set(glob, (same = compile(glob)));
  return same(p);
}

export const matchesAny = (p, globs = []) => globs.some((g) => matches(p, g));

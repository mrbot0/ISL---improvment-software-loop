/**
 * TOML, as much of it as package managers write. What it does not understand is an error and never a guess:
 * the callers decide whether a list of dependencies can be trusted, and half a list looks like a whole one.
 */

const SPACE = /[ \t]*/y;
const BLANK = /(?:[ \t\r\n]|#[^\n]*)*/y; // inside brackets a line may end anywhere
const LINE_END = /[ \t]*(?:#[^\n]*)?(?:\r?\n|$)/y;
const BARE = /[A-Za-z0-9_-]+/y;
const SCALAR = /[^\s,\]}#=]+(?: \d\d:[^\s,\]}#]+)?/y; // a date may have a space before the time
const STRINGS = [/"""\r?\n?((?:\\[\s\S]|[^\\])*?"{0,2})"""/y, /'''\r?\n?([\s\S]*?'{0,2})'''/y, /"((?:\\.|[^"\\\n])*)"/y, /'([^'\n]*)'/y];
const ESCAPES = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };
const unescape = (s) => s.replace(/\\(?:u([\da-fA-F]{4})|U([\da-fA-F]{8})|[ \t]*\r?\n\s*|([\s\S]))/g, (whole, u4, u8, one) => (
  u4 || u8 ? String.fromCodePoint(parseInt(u4 || u8, 16)) : one === undefined ? '' : ESCAPES[one] ?? whole));

const isTable = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const newTable = () => Object.create(null);

export function parseToml(src) {
  let at = 0;
  const fail = (what) => { throw new Error(`line ${src.slice(0, at).split('\n').length}: ${what}`); };
  const take = (re) => { re.lastIndex = at; const m = re.exec(src); if (m) at = re.lastIndex; return m; };
  const is = (text) => src.startsWith(text, at) && ((at += text.length), true);

  const string = () => {
    for (const [i, re] of STRINGS.entries()) { const m = take(re); if (m) return i % 2 ? m[1] : unescape(m[1]); }
    return fail('a text that does not end');
  };
  const key = () => {
    const parts = [];
    do {
      take(SPACE);
      parts.push(/["']/.test(src[at] || '') ? string() : take(BARE)?.[0] ?? fail('a name was expected'));
      take(SPACE);
    } while (is('.'));
    return parts;
  };
  /** The table a dotted name leads to. An array of tables means its last one. */
  const inside = (table, parts) => parts.reduce((t, name) => {
    const next = (t[name] ??= newTable());
    const one = Array.isArray(next) ? next.at(-1) : next;
    return isTable(one) ? one : fail(`"${name}" is not a table`);
  }, table);
  const pair = (table) => {
    const parts = key();
    if (!is('=')) fail('"=" was expected');
    take(SPACE);
    const target = inside(table, parts.slice(0, -1));
    if (parts.at(-1) in target) fail(`"${parts.at(-1)}" is written twice`);
    target[parts.at(-1)] = value();
  };
  const several = (end, one) => {
    for (;;) {
      take(BLANK);
      if (is(end)) return;
      one();
      take(BLANK);
      if (!is(',') && !src.startsWith(end, at)) fail(`"${end}" was expected`);
    }
  };
  const value = () => {
    if (/["']/.test(src[at] || '')) return string();
    if (is('[')) { const list = []; several(']', () => list.push(value())); return list; }
    if (is('{')) { const table = newTable(); several('}', () => pair(table)); return table; }
    const word = take(SCALAR)?.[0] ?? fail('a value was expected');
    if (word === 'true' || word === 'false') return word === 'true';
    const number = Number(word.replaceAll('_', ''));
    return Number.isNaN(number) ? word : number;
  };

  const root = newTable();
  let table = root;
  for (;;) {
    take(BLANK);
    if (at >= src.length) return root;
    if (is('[[')) {
      const parts = key();
      if (!is(']]')) fail('"]]" was expected');
      const list = (inside(root, parts.slice(0, -1))[parts.at(-1)] ??= []);
      if (!Array.isArray(list)) fail(`"${parts.join('.')}" is not a list`);
      list.push(table = newTable());
    } else if (is('[')) {
      const parts = key();
      if (!is(']')) fail('"]" was expected');
      table = inside(root, parts);
    } else pair(table);
    if (!take(LINE_END)) fail('something is left on the line');
  }
}

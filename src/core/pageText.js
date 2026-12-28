const NAMED = new Map(Object.entries({
  lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…',
  bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', deg: '°', euro: '€', pound: '£', times: '×', rarr: '→', larr: '←', szlig: 'ß', sect: '§',
}));
const MARKS = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303', uml: '\u0308', ring: '\u030A', cedil: '\u0327' };
/** `&egrave;`, `&#232;` and `&#xE8;` are the same letter. One nobody knows stays as it was written. */
function letter(whole, name) {
  if (name[0] === '#') {
    const n = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return n > 31 && n <= 0x10FFFF ? String.fromCodePoint(n) : ' ';
  }
  const m = /^([a-z])(grave|acute|circ|tilde|uml|ring|cedil)$/i.exec(name);
  return m ? `${m[1]}${MARKS[m[2]]}`.normalize('NFC') : NAMED.get(name) ?? whole;
}
// Who writes a page can write it to keep ISL busy for hours: every pattern here reads the text once, whatever is in it.
const TAG = /<[^<>]+>/g;
export const decode = (s) => String(s).replace(TAG, '').replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,10});/gi, letter).trim();

/** Without some elements, and what is in them. One that is never closed stays. */
export function without(html, names) {
  const s = String(html ?? '');
  const open = new RegExp(`<(${names.join('|')})(?![\\w:-])`, 'gi');
  const never = new Set();
  let out = '';
  let at = 0;
  for (let m; (m = open.exec(s));) {
    const name = m[1].toLowerCase();
    if (never.has(name)) continue;
    const close = new RegExp(`</${name}\\s*>`, 'gi');
    close.lastIndex = open.lastIndex;
    if (!close.exec(s)) { never.add(name); continue; }
    out += `${s.slice(at, m.index)} `;
    at = open.lastIndex = close.lastIndex;
  }
  return out + s.slice(at);
}
/** What is in the first of these elements, up to where the last one like it is closed. */
function inside(html, names) {
  const never = new Set();
  for (const m of html.matchAll(new RegExp(`<(${names.join('|')})\\b[^<>]*>`, 'gi'))) {
    const name = m[1].toLowerCase();
    if (never.has(name)) continue;
    const last = [...html.matchAll(new RegExp(`</${name}>`, 'gi'))].at(-1);
    if (last && last.index >= m.index) return html.slice(m.index + m[0].length, last.index);
    never.add(name);
  }
  return html;
}

/** Markup that is not text to read. It goes before the tags do, or what is inside it would stay. */
const NOT_TEXT = ['script', 'style', 'noscript', 'svg', 'head'];
const AROUND = ['nav', 'footer', 'aside'];

/** What a page says, without its code. With `lines`, a point of a list is a line, and so is a row of a table. */
export function pageText(html, { lines = false } = {}) {
  const body = inside(String(html ?? ''), ['body']);
  if (lines) {
    // A manual is read by its headings and its paragraphs, so they are kept; the menus around the text are not.
    const marked = without(inside(body, ['main', 'article']), [...NOT_TEXT, ...AROUND])
      .replace(/<li\b[^<>]*>\s*(?:<p\b[^<>]*>)?/gi, '<li>- ')
      .replace(/(<t[dh]\b[^<>]*>)\s*<p\b[^<>]*>/gi, '$1').replace(/<\/p>\s*(<\/t[dh]>)/gi, '$1').replace(/<\/t[dh]>\s*(?=<t[dh]\b)/gi, ' | ')
      .replace(/<h([1-6])\b[^<>]*>/gi, (_, n) => `\n\n${'#'.repeat(Number(n))} `).replace(/<(?:br|\/?(?:p|div|li|tr|pre|ul|ol|table|section|dt|dd|h[1-6]))\b[^<>]*>/gi, '\n');
    return decode(marked).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return decode(without(body, NOT_TEXT).replace(TAG, ' ')).replace(/\s+/g, ' ').trim();
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * AN EVENT NAME IS A CONTRACT BETWEEN TWO FILES THAT NEVER IMPORT EACH OTHER.
 *
 * A listener on a misspelled name does not fail: it simply never runs, and a field that is not in the
 * payload reads as `undefined`. Both were true here for as long as the code existed (`iteration.loop`,
 * `catalog.finished`, `e.summary` on `verify.finished`). So this reads the source and compares what is
 * listened for with what is emitted, names and fields.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const EVENT = /^[a-z]+(?:[._][a-z_]+)*\.[a-z_]+$/;
const ENVELOPE = new Set(['type', 'ts', 'id']); // added by bus.emit() itself

/**
 * Promises the interface makes and nothing keeps yet. An entry here is a debt with an owner, not an
 * exemption: delete it when the event is emitted (or when the listener goes).
 */
const OWED = {};

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(path.join(dir, d.name)) : /\.m?js$/.test(d.name) ? [path.join(dir, d.name)] : []);

/** The code without its comments (an event named in prose is not an event) and without its regular
 * expressions (a quote or a bracket inside one is not a quote or a bracket). */
function withoutComments(src) {
  let out = '';
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (src.startsWith('/*', i)) { i = src.indexOf('*/', i + 2) + 2; if (i < 2) break; out += ' '; continue; }
    const regex = c === '/' && /(?:^|[(,=:[!&|?{};\n]|return)\s*$/.test(out.slice(-12));
    if (c === "'" || c === '"' || c === '`' || regex) {
      let j = i + 1;
      let inClass = false;
      while (j < src.length && (src[j] !== c || inClass)) {
        if (src[j] === '\\') j++;
        else if (regex && src[j] === '[') inClass = true;
        else if (regex && src[j] === ']') inClass = false;
        j++;
      }
      out += regex ? '/_/' : src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** The text between the bracket at `open` and the one that closes it. */
function inside(src, open) {
  const pairs = { '(': ')', '{': '}', '[': ']' };
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (pairs[c]) depth++;
    else if (c === ')' || c === '}' || c === ']') { if (--depth === 0) return src.slice(open + 1, i); }
  }
  return src.slice(open + 1);
}

/** Split on the commas that are not inside a bracket or a string. */
function topLevel(text) {
  const parts = [''];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('({['.includes(c)) { const body = inside(text, i); parts[parts.length - 1] += c + body + (text[i + body.length + 1] ?? ''); i += body.length + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { let j = i + 1; while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1; parts[parts.length - 1] += text.slice(i, j + 1); i = j; continue; }
    if (c === ',') parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** name → { fields: Set, open: boolean }. `open` when a payload is not written out where it is emitted. */
function emitted(files) {
  const out = new Map();
  for (const { code } of files) {
    for (const m of code.matchAll(/\b(?:busEmit|emit)\(/g)) {
      const [name, payload = '{}'] = topLevel(inside(code, m.index + m[0].length - 1));
      const event = /^'([^']+)'$/.exec(name || '')?.[1];
      if (!event || !EVENT.test(event)) continue;
      const known = out.get(event) ?? { fields: new Set(), open: false };
      if (payload.startsWith('{')) {
        for (const p of topLevel(payload.slice(1, -1))) {
          if (p.startsWith('...')) known.open = true;
          else known.fields.add(/^['"]?([\w$]+)/.exec(p)?.[1]);
        }
      } else known.open = true;
      out.set(event, known);
    }
  }
  return out;
}

/** Every field of the payload a handler reads, through the methods it hands the payload to. */
function reads(code, body, param, depth = 0) {
  const fields = new Set([...body.matchAll(new RegExp(`(?<![\\w.])${param}\\??\\.(\\w+)`, 'g'))].map((m) => m[1]));
  if (depth > 2) return fields;
  for (const m of body.matchAll(new RegExp(`this\\.(\\w+)\\((?:${param})\\b(?!\\??\\.)[^)]*\\)`, 'g'))) {
    const def = new RegExp(`\\n\\s+(?:async\\s+)?${m[1]}\\((\\w+)[^)]*\\)\\s*\\{`).exec(code);
    if (def) for (const f of reads(code, inside(code, def.index + def[0].length - 1), def[1], depth + 1)) fields.add(f);
  }
  // Kept for later: `this.last = e` and then `this.last.summary` somewhere else in the class.
  for (const m of body.matchAll(new RegExp(`this\\.(\\w+)\\s*=\\s*${param}\\b(?!\\??\\.)`, 'g'))) {
    for (const r of code.matchAll(new RegExp(`this\\.${m[1]}\\??\\.(\\w+)`, 'g'))) fields.add(r[1]);
  }
  return fields;
}

/** Every subscription: { file, event, fields }. */
function listened(files) {
  const out = [];
  const add = (file, code, event, handler) => {
    if (!EVENT.test(event)) return;
    const param = /^(?:async\s*)?\(?\s*(\w+)/.exec(handler || '')?.[1];
    const arrow = handler?.indexOf('=>') ?? -1;
    out.push({ file, event, fields: param && arrow > 0 && param !== 'async' ? reads(code, handler.slice(arrow + 2), param) : new Set() });
  };
  for (const { file, code } of files) {
    for (const m of code.matchAll(/\.(?:on|once)\(/g)) {
      const [name, handler] = topLevel(inside(code, m.index + m[0].length - 1));
      const literal = /^'([^']+)'$/.exec(name || '')?.[1];
      if (literal) { add(file, code, literal, handler); continue; }
      // `for (const e of ['a.b', 'c.d']) this.on(e, …)`: the nearest loop above over that variable.
      const loops = [...code.slice(0, m.index).matchAll(new RegExp(`for \\(const ${name} of \\[([^\\]]*)\\]\\)`, 'g'))];
      for (const q of (loops.at(-1)?.[1] ?? '').matchAll(/'([^']+)'/g)) add(file, code, q[1], handler);
    }
    // Whoever takes the whole stream sorts it by name.
    if (/\bbus\.on\('event'/.test(code)) {
      for (const m of code.matchAll(/(?:\bcase|\btype\s*===)\s*'([^']+)'/g)) add(file, code, m[1], null);
    }
  }
  return out;
}

/** What is wrong with a set of files, in sentences. */
function check(files) {
  const out = emitted(files);
  const silent = [];
  const missing = [];
  for (const s of listened(files)) {
    const e = out.get(s.event);
    if (!e) {
      if (!(OWED[s.file] ?? []).includes(s.event)) silent.push(`${s.file} listens for "${s.event}"`);
      continue;
    }
    if (e.open) continue;
    for (const f of s.fields) if (!e.fields.has(f) && !ENVELOPE.has(f)) missing.push(`${s.file} reads "${f}" of ${s.event}, which carries: ${[...e.fields].join(', ')}`);
  }
  return { silent: [...new Set(silent)], missing: [...new Set(missing)] };
}

const files = walk(path.join(ROOT, 'src')).map((abs) => ({
  file: path.relative(ROOT, abs).replace(/\\/g, '/'),
  code: withoutComments(fs.readFileSync(abs, 'utf8')),
}));
const out = emitted(files);
const subs = listened(files);
const found = check(files);

test('the reader finds the events that are certainly there', () => {
  // Without this, a scanner that stops finding anything would make every check below pass.
  for (const e of ['iteration.finished', 'control.loop', 'manager.message', 'verify.finished']) {
    assert.ok(out.has(e), `${e} is emitted and was not found`);
    assert.ok(subs.some((s) => s.event === e), `${e} is listened for and was not found`);
  }
  assert.ok(out.get('iteration.finished').fields.has('failure'));
  assert.ok(subs.length > 40, `only ${subs.length} subscriptions found`);
});

test('the reader reports a wrong name and a wrong field, in the ways they are written here', () => {
  const code = withoutComments(`
    emit('run.ended', { id, ok: r.ok, note }); // emit('only.prose', {})
    emit('run.streamed', { id, ...rest });
    class A {
      constructor() {
        for (const e of ['run.ended', 'run.finishd']) this.on(e, () => this.analyze());
        this.on('run.ended', (e) => this.take(e));
        this.on('run.ended', (e) => { this.last = e; if (/"/.test(e.note)) this.x(); });
        this.on('run.streamed', (e) => e.whatever);
      }
      take(ev = {}) { return ev.ok && ev.sumary; }
      later() { return this.last?.reason; }
    }`);
  const { silent, missing } = check([{ file: 'a.js', code }]);
  assert.deepEqual(silent, ['a.js listens for "run.finishd"']);
  assert.deepEqual(missing.map((m) => /reads "(\w+)"/.exec(m)[1]).sort(), ['reason', 'sumary']);
});

test('every event somebody listens for is emitted by somebody', () => {
  assert.deepEqual(found.silent, []);
});

test('every field a listener reads is in the event it listens for', () => {
  assert.deepEqual(found.missing, []);
});

test('the dashboard refreshes on events that exist', async () => {
  const { EVENT_KEYS } = await import('../dashboard/src/liveKeys.js');
  assert.deepEqual(Object.keys(EVENT_KEYS).filter((e) => !out.has(e)), []);
});

test('the dashboard is told when a coverage measurement ends, and which setting changed', () => {
  // Nothing on the server listens for these two: the pages do.
  assert.deepEqual([...out.get('coverage.measured').fields].sort(), ['available', 'error', 'pct', 'reason']);
  assert.ok(out.get('config.changed').fields.has('what'));
});

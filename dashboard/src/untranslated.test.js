import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import italian, { AREAS } from './i18n.it.js';

/**
 * Nothing a person reads may be written straight into a component: it goes through `t()`, and every such
 * sentence has its Italian. A page half in one language is what happens when this is left to memory.
 *
 * It parses the components, so it sees what is really rendered: text between tags, the attributes that are
 * shown or read aloud, the words picked by a condition, and the messages of toasts and confirmations.
 */
const { parse } = createRequire(import.meta.url)('@babel/parser');
const FILES = fs.readdirSync(__dirname, { recursive: true }).map((f) => String(f).replace(/\\/g, '/'))
  .filter((f) => f.endsWith('.jsx') && !f.includes('.test.')).sort();

const SHOWN = new Set(['title', 'placeholder', 'aria-label', 'alt', 'label', 'hint', 'subtitle', 'desc', 'description', 'emptyTitle', 'emptyHint', 'confirmLabel', 'what', 'how', 'openLabel', 'sub', 'text', 'message', 'body']);
/** Shown as they are in every language: names, units, commands, file names. */
const AS_IS = /^(?:ISL|Ollama|Docker|Git|GitHub|main|HEAD|Node|LLM|API|CVE|DORA|KPI|SHA|HTML|JSON|CSV|PDF|Terraform|GCP|AWS|Webhook|Alfred|Improvement|Loop|IMPROVEMENT LOOP|ok|ms|min|px|MB|GB|kB|Ctrl K?|Esc|v)$/i;
const CODE = new Set(['code', 'pre', 'kbd', 'style', 'script', 'title']);
const words = (s) => s.replace(/&\w+;/g, ' ').replace(/\s+/g, ' ').trim();
const readable = (s) => /\p{L}{2,}/u.test(s) && !AS_IS.test(s.replace(/[^\p{L}\s]/gu, '').trim()) && !/^[a-z]+(?:[-_./:][\w./*-]+)+$/i.test(s) && !/^https?:/.test(s);

/** Sentences written directly in a file, and the ones it passes to `t()`. */
function textsOf(file) {
  const ast = parse(fs.readFileSync(path.join(__dirname, file), 'utf8'), { sourceType: 'module', plugins: ['jsx'] });
  const bare = [], keys = [];
  const add = (node, s) => { const w = words(s); if (readable(w)) bare.push(`${node.loc.start.line}: ${w.slice(0, 90)}`); };
  /** The strings an expression can end up showing. A call to `t()` is where the search stops. */
  const shown = (n) => {
    if (!n) return;
    if (n.type === 'StringLiteral') add(n, n.value);
    else if (n.type === 'TemplateLiteral') { add(n, n.quasis.map((q) => q.value.cooked).join(' ')); n.expressions.forEach((e) => { if (e.type === 'ConditionalExpression' || e.type === 'LogicalExpression') shown(e); }); }
    else if (n.type === 'ConditionalExpression') { shown(n.consequent); shown(n.alternate); }
    else if (n.type === 'LogicalExpression') { if (n.operator !== '&&') shown(n.left); shown(n.right); }
    else if (n.type === 'BinaryExpression' && n.operator === '+') { shown(n.left); shown(n.right); }
  };
  const literals = (n) => {
    if (!n) return;
    if (n.type === 'StringLiteral') keys.push(n.value);
    else if (n.type === 'ConditionalExpression') { literals(n.consequent); literals(n.alternate); }
    else if (n.type === 'LogicalExpression') { literals(n.left); literals(n.right); }
  };
  const walk = (n, inCode) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach((x) => walk(x, inCode)); return; }
    if (!n.type) return;
    let code = inCode;
    if (n.type === 'JSXElement') code = inCode || CODE.has(n.openingElement.name.name);
    if (n.type === 'JSXText' && !code) add(n, n.value);
    if (n.type === 'JSXAttribute' && SHOWN.has(n.name.name ?? `${n.name.namespace?.name}`)) shown(n.value?.type === 'JSXExpressionContainer' ? n.value.expression : n.value);
    if ((n.type === 'JSXElement' || n.type === 'JSXFragment') && !code) for (const c of n.children) if (c.type === 'JSXExpressionContainer') shown(c.expression);
    if (n.type === 'CallExpression') {
      const name = n.callee.name || n.callee.property?.name;
      if (name === 'tr' || name === 't') literals(n.arguments[0]);
      if (name === 'counted') n.arguments.forEach(literals); // one or many: both sentences are handed over, and translated inside
      if (name === 'toast') shown(n.arguments[0]);
      if (name === 'confirm' || name === 'toast') for (const a of n.arguments) if (a.type === 'ObjectExpression') for (const p of a.properties) if (SHOWN.has(p.key?.name)) shown(p.value);
    }
    for (const k of Object.keys(n)) if (!['loc', 'start', 'end', 'leadingComments', 'trailingComments', 'innerComments', 'extra'].includes(k)) walk(n[k], code);
  };
  walk(ast.program, false);
  return { bare: [...new Set(bare)], keys: [...new Set(keys)] };
}

describe('every sentence goes through the translation', () => {
  for (const file of FILES) {
    it(file, () => {
      const { bare, keys } = textsOf(file);
      expect(bare, `${file}: written without tr()`).toEqual([]);
      expect(keys.filter((k) => !italian[k] && !/^\w+\.\w+$/.test(k)), `${file}: no Italian for these`).toEqual([]);
    });
  }
});

it('translates a sentence only once, whichever area it is in', () => {
  const seen = new Map(), twice = [];
  for (const [area, texts] of Object.entries(AREAS)) for (const [en, it] of Object.entries(texts)) {
    if (seen.has(en) && seen.get(en)[1] !== it) twice.push(`"${en}": ${seen.get(en).join(' → ')} / ${area} → ${it}`);
    seen.set(en, [area, it]);
  }
  expect(twice).toEqual([]);
});

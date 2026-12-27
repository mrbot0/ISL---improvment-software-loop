import { parse } from '@babel/parser';

/**
 * Every sentence a server file can write, read from its source.
 *
 * What is filled in becomes `{0}`, `{1}`… and a choice between two texts (`${n === 1 ? '' : 's'}`) becomes
 * both sentences, so what comes out is exactly the list of templates a translation has to cover.
 */
export function sentencesOf(source, { min = 2, errorsOnly = false, reasonsOnly = false, noticesOnly = false } = {}) {
  const ast = parse(source, { sourceType: 'module' });
  const out = new Set();
  const HOLE = '\u0000';

  /** The texts an expression can produce, or null when it is not a text. */
  const texts = (n) => {
    if (!n) return null;
    if (n.type === 'StringLiteral') return [n.value];
    if (n.type === 'TemplateLiteral') {
      let all = [''];
      n.quasis.forEach((q, i) => {
        all = all.map((s) => s + q.value.cooked);
        if (i < n.expressions.length) {
          const inside = texts(n.expressions[i]) || [HOLE];
          all = all.flatMap((s) => inside.map((x) => s + x));
        }
      });
      return all;
    }
    if (n.type === 'ConditionalExpression') {
      const a = texts(n.consequent), b = texts(n.alternate);
      return a || b ? [...(a || [HOLE]), ...(b || [HOLE])] : null;
    }
    if (n.type === 'BinaryExpression' && n.operator === '+') {
      const a = texts(n.left), b = texts(n.right);
      return a || b ? (a || [HOLE]).flatMap((x) => (b || [HOLE]).map((y) => x + y)) : null;
    }
    if (n.type === 'LogicalExpression') {
      const a = texts(n.left), b = texts(n.right);
      return a || b ? [...(a || [HOLE]), ...(b || [HOLE])] : null;
    }
    return null;
  };
  const words = (s) => (s.replaceAll(HOLE, ' ').match(/[A-Za-z]{2,}/g) || []).length;
  const keep = (n) => {
    const all = texts(n);
    for (const s of all || []) {
      if (words(s) < min || !/\s/.test(s.trim())) continue;
      let i = 0;
      out.add(s.replace(/\u0000/g, () => `{${i++}}`));
    }
    return !!all;
  };
  const SKIP = new Set(['ImportDeclaration', 'ExportAllDeclaration']);
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (SKIP.has(n.type)) return;
    if (/Literal$|^ConditionalExpression$|^BinaryExpression$|^LogicalExpression$/.test(n.type || '') && keep(n)) {
      // The expressions inside a template can hold whole sentences of their own.
      if (n.type === 'TemplateLiteral') n.expressions.forEach((e) => { if (!texts(e)) walk(e); });
      return;
    }
    for (const k of Object.keys(n)) if (k !== 'loc' && k !== 'leadingComments' && k !== 'trailingComments') walk(n[k]);
  };
  if (reasonsOnly) explanations(ast.program, walk);
  else if (errorsOnly) refusals(ast.program, walk);
  else if (noticesOnly) notices(ast.program, walk);
  else walk(ast.program);
  return [...out];
}

/** Only what is sent back as a refusal: `error: …` in an answer, and the text of an error that is thrown. */
function refusals(n, take) {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { n.forEach((x) => refusals(x, take)); return; }
  if (n.type === 'ObjectProperty' && !n.computed && n.key.name === 'error') take(n.value);
  if (n.type === 'NewExpression' && /Error|Violation|Refused/.test(n.callee.name || '')) n.arguments.forEach((a) => a.type !== 'ObjectExpression' && take(a));
  // `throw no('…', 404)`: most files have a short function of their own that makes the error.
  if (n.type === 'ThrowStatement' && n.argument.type === 'CallExpression' && n.argument.callee.type === 'Identifier') n.argument.arguments.forEach((a) => a.type !== 'ObjectExpression' && take(a));
  for (const k of Object.keys(n)) if (k !== 'loc') refusals(n[k], take);
}

/** Only what a notification says, and what is written in a message that goes out (`SAID`, `digestMessage`). */
function notices(n, take) {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { n.forEach((x) => notices(x, take)); return; }
  if (n.type === 'CallExpression' && /^notify(Once)?$/.test(n.callee.name || '')) {
    for (const p of n.arguments[0]?.properties || []) if (['title', 'body'].includes(p.key?.name)) take(p.value);
  }
  if (n.type === 'VariableDeclarator' && n.id.name === 'SAID') take(n.init);
  if (n.type === 'FunctionDeclaration' && n.id.name === 'digestMessage') take(n.body);
  for (const k of Object.keys(n)) if (k !== 'loc') notices(n[k], take);
}

/** Only what an answer says about itself: why something is so, what was found, what to do. */
const EXPLAINS = new Set(['reason', 'why', 'detail', 'warning', 'blockedReason', 'hint', 'summary']);
function explanations(n, take) {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { n.forEach((x) => explanations(x, take)); return; }
  if (n.type === 'ObjectProperty' && !n.computed && EXPLAINS.has(n.key.name)) take(n.value);
  // `const summary = …; return { summary }`: the text is written before the answer that carries it.
  if (n.type === 'VariableDeclarator' && EXPLAINS.has(n.id.name)) take(n.init);
  if (n.type === 'AssignmentExpression' && EXPLAINS.has(n.left.name || n.left.property?.name)) take(n.right);
  for (const k of Object.keys(n)) if (k !== 'loc') explanations(n[k], take);
}

/** The names of the figures a manager puts on its card: every key of an object kept in `stats`. */
export function figuresOf(source) {
  const out = new Set();
  const keep = (value) => { for (const p of value?.type === 'ObjectExpression' ? value.properties : []) if (p.key && !p.computed) out.add(p.key.name); };
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.type === 'VariableDeclarator' && n.id.name === 'stats') keep(n.init);
    if (n.type === 'ObjectProperty' && n.key.name === 'stats') keep(n.value);
    if (n.type === 'AssignmentExpression') {
      if (n.left.name === 'stats') keep(n.right);
      if (n.left.object?.name === 'stats') out.add(n.left.property.name);
    }
    for (const k of Object.keys(n)) if (k !== 'loc') walk(n[k]);
  };
  walk(parse(source, { sourceType: 'module' }).program);
  return [...out];
}

import fs from 'node:fs';
import path from 'node:path';
import { capabilityFor, isPublicPath } from './accessPolicy.js';

/**
 * THE DESCRIPTION OF THE API, READ FROM THE CODE.
 *
 * Written by hand it would be wrong at the first change. This reads the routes where they are declared: the address,
 * what is written above it, the fields the handler takes from the request, and the right it needs according to the same
 * table that enforces it. The format is OpenAPI 3.1, which most tools can read.
 */
const SRC = path.resolve(import.meta.dirname, '..');
const ROUTE = /\bapp\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;

function sources(dir = SRC, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) sources(path.join(dir, e.name), out);
    else if (e.name.endsWith('.js')) out.push(path.join(dir, e.name));
  }
  return out;
}

/** The comment that ends right above this place, as one line of text. */
function commentAbove(src, at) {
  const lines = src.slice(0, at).split('\n');
  lines.pop(); // what is before `app.` on its own line
  const said = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^\s*(?:\/\/|\/\*\*?|\*(?!\/)|\*\/)\s?(.*?)(?:\s*\*\/)?$/.exec(lines[i].trimEnd());
    if (!m) break;
    said.unshift(m[1].trim());
    if (/^\s*\/\*/.test(lines[i])) break;
  }
  return said.join(' ').replace(/[-─═]{3,}/g, ' ').replace(/\s+/g, ' ').trim();
}
/** ISL's documents are in English. A few old comments are not, and are left out rather than shown. */
const NOT_ENGLISH = /\b(?:della?|dello|sono|perch[eé]|quindi|questo|questa|viene|senza|dell['’]|nell['’])(?=\W|$)/i;

const names = (list) => list.split(',').map((x) => /^\s*(\w+)/.exec(x)?.[1]).filter(Boolean);
/** The fields a handler takes from `req.body` or `req.query`. */
function fieldsOf(code, part) {
  const out = new Set();
  for (const m of code.matchAll(new RegExp(`req\\.${part}\\??\\.(\\w+)`, 'g'))) out.add(m[1]);
  for (const m of code.matchAll(new RegExp(`\\{([^{}]*)\\}\\s*=\\s*\\(?\\s*req\\.${part}\\b`, 'g'))) names(m[1]).forEach((n) => out.add(n));
  return [...out].filter((n) => n !== 'rest');
}

const guardOf = (guards) => ({ admin: /\brequireAdmin\b/.test(guards), right: /\brequireRight\('([\w.]+)'\)/.exec(guards)?.[1] ?? null });

export function apiRoutes() {
  const routes = [];
  for (const file of sources()) {
    const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const found = [...src.matchAll(ROUTE)].filter((m) => m[2].startsWith('/api'));
    found.forEach((m, i) => {
      const code = src.slice(m.index, found[i + 1]?.index ?? m.index + 4000);
      const about = commentAbove(src, m.index);
      const method = m[1].toUpperCase();
      routes.push({
        method, path: m[2], about: NOT_ENGLISH.test(about) ? '' : about, query: fieldsOf(code, 'query'), body: method === 'GET' ? [] : fieldsOf(code, 'body'),
        ...guardOf(code.slice(0, code.search(/\bwrap\(|=>/) + 1)), needs: capabilityFor(method, m[2]), open: isPublicPath(method, m[2]), group: m[2].split('/')[2],
      });
    });
  }
  return routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

let kept = null;
export function apiDescription({ version = '0.0.0' } = {}) {
  if (kept) return kept;
  const paths = {};
  for (const r of apiRoutes()) {
    const at = r.path.replace(/:(\w+)(?:\([^)]*\))?\??/g, '{$1}').replace(/\*$/, '{rest}');
    const free = { schema: {} };
    const right = r.open ? 'No sign-in is needed.' : r.admin ? 'For an administrator.' : r.right ? `For an administrator, or who was given ${r.right === 'any' ? 'any right' : `the right "${r.right}"`} on ISL.` : r.needs ? `Needs the right "${r.needs}".` : 'For whoever is signed in.';
    (paths[at] ??= {})[r.method.toLowerCase()] = {
      tags: [r.group],
      summary: r.about ? r.about.split(/(?<=[.:])\s/)[0].slice(0, 160) : `${r.method} ${r.path}`,
      description: [r.about, right].filter(Boolean).join('\n\n'),
      operationId: `${r.method.toLowerCase()}${r.path.replace(/^\/api/, '').replace(/[^\w]+(\w?)/g, (_, c) => c.toUpperCase())}`,
      parameters: [
        ...[...at.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } })),
        ...r.query.map((name) => ({ name, in: 'query', schema: { type: 'string' } })),
      ],
      ...(r.body.length ? { requestBody: { content: { 'application/json': { schema: { type: 'object', properties: Object.fromEntries(r.body.map((n) => [n, {}])) } } } } } : {}),
      responses: {
        200: { description: 'Done.', content: { 'application/json': free } },
        ...(r.open ? {} : { 401: { $ref: '#/components/responses/SignIn' }, 403: { $ref: '#/components/responses/NotAllowed' } }),
        default: { $ref: '#/components/responses/Refused' },
      },
      ...(r.open ? { security: [] } : {}),
      'x-isl-right': r.open ? null : r.admin ? 'administrator' : r.right ?? r.needs,
    };
  }
  const refusal = (description) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Refusal' } } } });
  return (kept = {
    openapi: '3.1.0',
    info: {
      title: 'ISL', version,
      description: 'Read from the code of this version. Answers are described only by what they are about: their fields may change. Send a personal key as "Authorization: Bearer isl_…"; it is made in the menu of your account.',
    },
    security: [{ key: [] }, { session: [] }],
    paths,
    components: {
      securitySchemes: { key: { type: 'http', scheme: 'bearer' }, session: { type: 'apiKey', in: 'cookie', name: 'isl_session' } },
      schemas: { Refusal: { type: 'object', properties: { error: { type: 'string' }, field: { type: 'string' } }, required: ['error'], description: 'error says what went wrong, in English, and field which part of the request it is about, when it is about one. The header x-isl-request has the code that is in the log of ISL beside a fault of its own.' } },
      responses: { SignIn: refusal('Sign in, or send a key that is still good.'), NotAllowed: refusal('This person, or this key, may not do it.'), Refused: refusal('It was not done. The text says why.') },
    },
  });
}

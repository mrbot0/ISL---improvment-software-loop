import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import babel from '@babel/traverse';

/**
 * EVERY NAME IS THERE.
 *
 * A name that was never imported is not an error when the pages are built: it is one when somebody opens the page, and
 * only where that line runs. A part few people see can stay broken for a long time.
 */
const traverse = babel.default || babel;
const SRC = path.dirname(fileURLToPath(import.meta.url));

// What the pages use of the language and of the browser. A new one is written here, and then it is a choice.
const GIVEN = new Set(`undefined NaN Infinity Object Array String Number Boolean Date Math JSON Map Set WeakMap RegExp Promise Error Proxy Intl Uint8Array parseInt
  encodeURIComponent structuredClone TextEncoder TextDecoder URL URLSearchParams Blob FileReader Image Event AbortController WebSocket fetch atob btoa crypto
  window document location history navigator localStorage sessionStorage console getComputedStyle getSelection
  PerformanceObserver performance MutationObserver IntersectionObserver ResizeObserver setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame`.split(/\s+/));

const files = fs.readdirSync(SRC, { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f) && !/\.test\./.test(f));

it('uses no name that nobody defined, and imports nothing that is not used', () => {
  const missing = []; const idle = [];
  for (const f of files) {
    traverse(parse(fs.readFileSync(path.join(SRC, f), 'utf8'), { sourceType: 'module', plugins: ['jsx'] }), {
      Program(p) {
        missing.push(...Object.keys(p.scope.globals).filter((n) => !GIVEN.has(n)).map((n) => `${f}: ${n}`));
        idle.push(...Object.values(p.scope.bindings).filter((b) => b.kind === 'module' && !b.referenced).map((b) => `${f}: ${b.identifier.name}`));
        p.stop();
      },
    });
  }
  expect(missing).toEqual([]);
  expect(idle).toEqual([]);
});

import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * A request nobody makes is a feature that exists on the server and cannot be reached: thirty-three of them
 * had piled up, the approval policy and the roles among them.
 */
it('every request the dashboard can make is made by some page', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const methods = [...read('api.js').matchAll(/^\s+(\w+): (?:async )?\(/gm)].map((m) => m[1]);
  const code = fs.readdirSync(__dirname, { recursive: true }).map((f) => String(f).replace(/\\/g, '/'))
    .filter((f) => /\.jsx?$/.test(f) && !f.includes('.test.') && f !== 'api.js' && !f.startsWith('test/')).map(read).join('\n');
  expect(methods.length).toBeGreaterThan(100);
  expect(methods.filter((m) => !new RegExp(`\\bapi\\.${m}\\b`).test(code))).toEqual([]);
});

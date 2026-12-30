import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { cut } from '../wordsInPieces.js';
import italian from './italian.js';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-words-'));
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));
const write = (name, text) => { fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true }); fs.writeFileSync(path.join(folder, name), text); };

describe('the Italian, cut where the pages are cut', () => {
  it('goes with the piece that says it, and with the first one when it is said there too or nowhere', () => {
    write('main.jsx', "import { a } from './shared.js';\n// who's there: an apostrophe on its own\nconst V = lazy(() => import('./views/One.jsx'));\nt('Sign in');");
    write('shared.js', "export const a = t('Save');\n");
    write('views/One.jsx', "import { b } from '../deep/b.js';\nt('Save'); t(\"It\\'s here\"); t(`Many\\nlines`);\nconst W = () => import('./Two.jsx');");
    write('deep/b.js', "export const b = { label: 'Deep' };");
    write('views/Two.jsx', "import { b } from '../deep/b.js';\nt('Only two');");
    const { common, pieces } = cut(folder, ['Sign in', 'Save', "It's here", 'Many\nlines', 'Deep', 'Only two', 'Said by the server']);
    expect(common.sort()).toEqual(['Said by the server', 'Save', 'Sign in']);
    expect(Object.fromEntries([...pieces].map(([name, own]) => [name, own.sort()]))).toEqual({
      'views/One.jsx': ['Deep', "It's here", 'Many\nlines'],
      'views/Two.jsx': ['Deep', 'Only two'],
    });
  });

  it('leaves no sentence out, and keeps small what everybody downloads first', () => {
    const all = Object.keys(italian.pages);
    const { common, pieces } = cut(path.dirname(fileURLToPath(import.meta.url)), all);
    const kept = new Set([...common, ...[...pieces.values()].flat()]);
    expect(all.filter((s) => !kept.has(s))).toEqual([]);
    expect(pieces.size).toBeGreaterThan(40);
    expect(common.length).toBeLessThan(all.length / 2);
  });
});

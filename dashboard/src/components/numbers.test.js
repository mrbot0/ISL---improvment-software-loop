import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import italian from '../i18n.it.js';
import { PAGES } from '../pages.js';
import { ABOUT } from './numbers.js';

const SRC = path.resolve(__dirname, '..');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.jsx$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []));
const code = files(SRC).map((f) => [path.basename(f), fs.readFileSync(f, 'utf8')]);
const tabs = PAGES.flatMap((g) => g.pages).flatMap((p) => p.tabs.map((t) => t.id));

describe('every number says where it comes from', () => {
  it('no card is without', () => {
    const cards = code.flatMap(([f, text]) => [...text.matchAll(/<Kpi\b[^>]{0,60}/g)].map((m) => [f, m[0]]));
    expect(cards.length).toBeGreaterThan(50);
    expect(cards.filter(([, card]) => !/\babout=/.test(card)).map((c) => c.join(': '))).toEqual([]);
  });

  it('and names an explanation that is there', () => {
    const named = code.flatMap(([f, text]) => [...text.replace(/<(HistoryButton|SaveButton|DraftForm|Edits)\b[^>]*>/g, '').matchAll(/\babout="([^"]+)"/g)].map((m) => [f, m[1]]));
    expect(named.filter(([, key]) => !ABOUT[key]).map((c) => c.join(': '))).toEqual([]);
  });

  it('none is left that no card asks for', () => {
    const all = code.map(([, text]) => text).join('\n');
    expect(Object.keys(ABOUT).filter((key) => !all.includes(`"${key}"`) && !all.includes(`'${key}'`))).toEqual([]);
  });

  it.each(Object.entries(ABOUT))('%s: in Italian too, and the page it sends to exists', (_key, { how, now, page }) => {
    expect(italian[how]).toBeTruthy();
    if (now) expect(italian[now]).toBeTruthy();
    if (page) expect(tabs).toContain(page);
  });
});

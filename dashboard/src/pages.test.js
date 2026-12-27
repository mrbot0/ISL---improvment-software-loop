import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_PAGES, PAGES, pageOf } from './pages.js';
import { TAB_VIEWS } from './tabViews.jsx';
import { ICON_NAMES } from './components/Icon.jsx';
import italian from './i18n.it.js';

vi.mock('./api.js', () => ({ api: {} }));

const TABS = ALL_PAGES.flatMap((p) => p.tabs);
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n');
const sources = fs.readdirSync(__dirname, { recursive: true }).map((f) => String(f).replace(/\\/g, '/')).filter((f) => /\.jsx?$/.test(f) && !f.includes('.test.') && !f.startsWith('test/'));

describe('the page registry', () => {
  it('names each tab once, and each page after its first tab', () => {
    const ids = TABS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of ALL_PAGES) expect(p.tabs[0].id).toBe(p.id);
    expect(pageOf('telemetry').id).toBe('health');
    expect(pageOf('nowhere')).toBeUndefined();
  });

  it('has a view for every tab, and no view without a tab', () => {
    expect(Object.keys(TAB_VIEWS).sort()).toEqual(TABS.map((t) => t.id).sort());
  });

  it('opens only view files that exist, and leaves none unreachable', () => {
    const used = [...read('tabViews.jsx').matchAll(/import\('\.\/views\/(\w+)\.jsx'\)/g)].map((m) => m[1]).sort();
    const parts = ['SchemaPanel', 'SettingsLocal']; // pieces of another page
    const present = fs.readdirSync(path.join(__dirname, 'views')).filter((f) => /^\w+\.jsx$/.test(f)).map((f) => f.slice(0, -4)).filter((f) => !parts.includes(f)).sort();
    expect(used).toEqual(present);
  });
});

describe('icons', () => {
  it('uses only icons that are drawn', () => {
    const unknown = [];
    for (const t of [...ALL_PAGES, ...TABS]) if (!ICON_NAMES.includes(t.icon)) unknown.push(`${t.id}: ${t.icon}`);
    for (const f of sources) {
      for (const m of read(f).matchAll(/<Icon name="([^"]+)"|\b(?:icon|emptyIcon)(?:=|: )['"]([^'"]+)['"]/g)) {
        const name = m[1] || m[2];
        if (!ICON_NAMES.includes(name)) unknown.push(`${f}: ${name}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it('draws no emoji: every system shows them differently, and they ignore the theme', () => {
    const found = [];
    for (const f of sources) {
      const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      const m = code.match(/\p{Extended_Pictographic}/gu)?.filter((c) => !'©®™↔'.includes(c));
      if (m) found.push(`${f}: ${[...new Set(m)].join(' ')}`);
    }
    expect(found).toEqual([]);
  });
});

describe('Italian', () => {
  /** The files written, or rewritten, to be shown in the operator's language. */
  const COVERED = sources.filter((f) => f.startsWith('components/shell/') || [
    'App.jsx', 'tabViews.jsx', 'views/Inbox.jsx', 'views/Compare.jsx', 'views/System.jsx',
    ...['HealthWidget', 'ProjectSwitcher', 'CommandPalette', 'ConfirmDialog', 'TopBarInfo', 'Login', 'ModelAssignments', 'Resource'].map((n) => `components/${n}.jsx`),
  ].includes(f));

  it('has every page, tab and hint', () => {
    const texts = [...PAGES.map((g) => g.group), ...ALL_PAGES.map((p) => p.label), ...TABS.flatMap((t) => [t.label, t.hint])];
    expect(texts.filter((s) => !italian[s])).toEqual([]);
  });

  it('has every sentence of the translated screens', () => {
    const str = /'((?:[^'\\\n]|\\.)+)'/g;
    const missing = new Set();
    const need = (s) => { const k = s.replace(/\\'/g, "'"); if (/[a-z]/i.test(k) && !italian[k] && !/^[a-z]+\.[a-z]+$/.test(k)) missing.add(k); };
    for (const f of COVERED) {
      const code = read(f);
      // tr('…'), tr(a ? '…' : '…'), and the tables whose labels go through tr().
      for (const m of code.matchAll(/\btr\(((?:[^()]|\([^()]*\))*)\)/g)) for (const s of m[1].split(', {')[0].matchAll(str)) if (!/=== *$/.test(m[1].slice(0, s.index))) need(s[1]);
      for (const m of code.matchAll(/\blabel: '((?:[^'\\\n]|\\.)+)'/g)) need(m[1]);
      for (const m of code.matchAll(/^\s+act\((.*)$/gm)) for (const s of m[1].matchAll(str)) need(s[1]);
    }
    // The inbox receives its sentences from the server, as templates.
    const server = fs.readFileSync(path.resolve(__dirname, '../../src/platform/inbox.js'), 'utf8');
    for (const m of server.matchAll(/\bsay\(([^{]*)/g)) for (const s of m[1].matchAll(str)) if (/^[A-Z]/.test(s[1])) need(s[1]);
    expect([...missing]).toEqual([]);
  });

  it('keeps the same values in the translation as in the original', () => {
    const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    expect(Object.entries(italian).filter(([en, it]) => vars(en) !== vars(it)).map(([en]) => en)).toEqual([]);
  });
});

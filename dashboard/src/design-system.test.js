import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * THE DESIGN SYSTEM, PINNED.
 *
 * Visual polish is the first thing to rot: every one of these was true once, drifted, and had to be
 * put back. A rule nobody checks is a rule that lasts until the next hurried change, and "the
 * dashboard looks slightly cheaper than it did last month" is not something anyone files a bug for.
 *
 * These assert the properties that separate an enterprise console from a styled prototype — the
 * ones that are invisible when right and unmistakable when wrong.
 */
const SRC = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(SRC, 'index.css'), 'utf8');
const sourceFiles = ['views', 'components']
  .flatMap((dir) => fs.readdirSync(path.join(SRC, dir), { recursive: true }).map((f) => path.join(SRC, dir, f)))
  .filter((f) => f.endsWith('.jsx') && !f.includes('.test.'));

describe('typography', () => {
  it('has no text below the 10px readability floor', () => {
    // 32 occurrences of 8–9px text existed. At that size the anti-aliasing does more work than the
    // glyphs, and on a 1440p monitor it is genuinely unreadable rather than merely dense.
    const offenders = sourceFiles.flatMap((f) => {
      const hits = (fs.readFileSync(f, 'utf8').match(/text-\[[0-9]px\]/g) || []);
      return hits.map((h) => `${path.basename(f)}: ${h}`);
    });
    expect(offenders).toEqual([]);
  });

  it('keeps the type scale to a small set of sizes', () => {
    // A scale is a small set used consistently. Nine arbitrary sizes is not a scale, it is a habit.
    //
    // Logo.jsx is deliberately exempt: a wordmark is a logotype, sized optically against the mark it
    // sits beside, and dragging it onto the text scale would be the tail wagging the dog.
    const sizes = new Set();
    for (const f of sourceFiles.filter((f) => !f.endsWith('Logo.jsx'))) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/text-\[(\d+)px\]/g)) sizes.add(Number(m[1]));
    }
    expect([...sizes].sort((a, b) => a - b).length, `sizes in use: ${[...sizes].sort((a, b) => a - b)}`).toBeLessThanOrEqual(6);
  });
});

describe('surfaces and depth', () => {
  it('defines an elevation scale, not a single shadow', () => {
    for (const token of ['--elev-1', '--elev-2', '--elev-3']) {
      expect(css, `${token} is missing`).toContain(token);
    }
  });

  it('defines elevation for BOTH themes', () => {
    // A drop shadow is nearly invisible on a near-black background and heavy on a white one. One
    // set of values for both is how a dark UI ends up looking flat and a light one looks muddy.
    const dark = css.slice(0, css.indexOf("[data-theme='light']"));
    const light = css.slice(css.indexOf("[data-theme='light']"));
    expect(dark).toContain('--elev-1');
    expect(light).toContain('--elev-1');
  });

  it('cards use the scale rather than a hardcoded shadow', () => {
    const card = css.slice(css.indexOf('.card {'), css.indexOf('.card:hover'));
    expect(card).toMatch(/box-shadow:\s*var\(--elev-/);
  });
});

describe('keyboard focus', () => {
  /**
   * The rule that actually lands on buttons and inputs — the one in @layer components. Asserting the
   * bare `:focus-visible` in @layer base proves nothing: layers are resolved BEFORE specificity, so
   * a components rule wins over a base rule whatever the selectors look like. That is not a
   * hypothetical; the improved ring sat in base for a while and reached no control in the app.
   */
  const controlFocusRule = () => {
    const at = css.indexOf('.btn:focus-visible');
    expect(at, 'the shared control focus rule is gone').toBeGreaterThan(-1);
    return css.slice(at, css.indexOf('}', at));
  };

  it('separates the focus ring from the control it surrounds', () => {
    const offset = Number(controlFocusRule().match(/outline-offset:\s*(\d+)px/)?.[1] ?? 0);
    // At 1px the ring reads as a slightly thicker border on a dense dark panel, which is the same
    // as having no focus indicator at all.
    expect(offset).toBeGreaterThanOrEqual(2);
  });

  it('draws a ring that is actually visible', () => {
    const rule = controlFocusRule();
    // `outline-none` (Tailwind) compiles to `outline: 2px solid transparent`. Combined with a ring
    // utility that is later removed or restyled, it is how focus indicators disappear silently.
    expect(rule).not.toMatch(/outline:[^;]*transparent/);
    expect(rule).toMatch(/outline:\s*2px solid rgb\(var\(--brand-light\)\)/);
  });

  it('keeps the focus indicator theme-agnostic', () => {
    // A ring-offset painted with a fixed dark colour is a black halo on a white panel. The gap from
    // outline-offset shows the real background instead, so it is right in both themes.
    expect(controlFocusRule()).not.toMatch(/ink-950|ring-offset-\w/);
  });

  it('keeps a focused control clear of a sticky header', () => {
    expect(css).toMatch(/scroll-margin-block/);
  });
});

describe('data display', () => {
  it('uses tabular figures wherever numbers live', () => {
    // Every live figure here changes while you watch it. Proportional digits make a count going
    // 9 → 10 shove its neighbours, and no column of scores ever lines up.
    expect(css).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(css, 'the KPI value must not jitter').toMatch(/\.stat\s*\{[^}]*tabular-nums/s);
  });
});

describe('motion', () => {
  it('honours prefers-reduced-motion exactly once', () => {
    // It was declared twice — identical blocks in two layers. Harmless until someone edits one of
    // them and cannot work out why the change has no effect.
    const count = (css.match(/@media \(prefers-reduced-motion: reduce\)/g) || []).length;
    expect(count).toBe(1);
  });

  it('keeps interaction timing in the range that reads as responsive', () => {
    // Under ~100ms is imperceptible, over ~300ms feels sluggish. Anything outside that on a control
    // is either wasted or annoying.
    const durations = [...css.matchAll(/transition[^;]*?(\d+(?:\.\d+)?)s\s+ease/g)]
      .map((m) => Number(m[1]) * 1000)
      .filter((ms) => ms > 0);
    expect(durations.length, 'no transitions found to check').toBeGreaterThan(0);
    for (const ms of durations) expect(ms, `${ms}ms is outside the responsive range`).toBeLessThanOrEqual(400);
  });
});

/**
 * Most secondary text used to sit between 2.2:1 and 3.5:1, and on the light theme a yellow figure was
 * simply invisible. The minimum for reading comfortably (WCAG AA) is 4.5:1, so it is measured here.
 */
describe('contrast', () => {
  // The colours below are measured at full strength: a word that fades them is a word nobody measured.
  it('no word is written in a faded colour', () => {
    const faded = sourceFiles.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')
      .filter((line) => /\btext-[a-z]+(-\d+)?\/\d+/.test(line) || (/(?<!:)\bopacity-\d+/.test(line) && !/animate-ping|<circle|<path/.test(line)))
      .map((line) => `${path.basename(f)}: ${line.trim().slice(0, 90)}`));
    expect(faded).toEqual([]);
  });

  // What a page ends up with, for one combination of the choices a person has: every block that applies, in order.
  const blocks = [...css.matchAll(/((?::root[^{,]*,?\s*)+)\{([^}]*)\}/g)].map((m) => [m[1].split(',').map((x) => x.trim()), m[2]]);
  const worn = (choices) => Object.fromEntries(blocks
    .filter(([selectors]) => selectors.some((sel) => [...sel.matchAll(/\[data-(\w+)='(\w+)'\]/g)].every(([, k, v]) => choices[k] === v)))
    .flatMap(([, body]) => [...body.matchAll(/--([\w-]+): (\d+) (\d+) (\d+)/g)].map((m) => [m[1], m.slice(2, 5).map(Number)])));
  const THEMES = Object.fromEntries(['dark', 'light'].flatMap((theme) => ['normal', 'high'].flatMap((contrast) => ['default', 'colourblind'].map((palette) => [`${theme}, ${contrast} contrast, ${palette} colours`, { ...worn({ theme, contrast, palette }), least: contrast === 'high' ? 7 : 4.5 }]))));
  const lum = (c) => {
    const [r, g, b] = c.map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const over = (c, alpha, under) => c.map((x, i) => x * alpha + under[i] * (1 - alpha));

  for (const [name, t] of Object.entries(THEMES)) {
    it(`${name}: every grey used for text can be read on every surface`, () => {
      const weak = ['slate-200', 'slate-300', 'slate-400', 'slate-500', 'slate-600', 'brand-text']
        .flatMap((c) => ['ink-950', 'ink-900', 'ink-850', 'ink-800'].map((s) => [c, s, ratio(t[c], t[s])]))
        .filter(([, , r]) => r < t.least).map(([c, s, r]) => `${c} on ${s}: ${r.toFixed(2)}`);
      expect(weak).toEqual([]);
    });

    it(`${name}: the words on the primary button can be read`, () => {
      expect(ratio([255, 255, 255], t.brand)).toBeGreaterThan(4.5);
    });
  }

  for (const [name, t] of Object.entries(THEMES)) {
    it(`${name}: status colours can be read, on the page and on their own panel`, () => {
      const weak = Object.keys(t).filter((k) => k.startsWith('tint-')).flatMap((k) => {
        const wash = t[k.replace('tint', 'wash')] || t['ink-800'];
        const fill = t[k.replace('tint', 'fill')];
        return [t['ink-900'], t['ink-950'], over(wash, 0.25, t['ink-900']), ...(fill ? [over(fill, 0.15, t['ink-900'])] : [])].map((s) => [k, ratio(t[k], s)]);
      }).filter(([, r]) => r < 4.5).map(([k, r]) => `${k}: ${r.toFixed(2)}`);
      expect(weak).toEqual([]);
    });
  }

  it('for who does not tell green from red, well and broken differ in light and dark too', () => {
    for (const [name, t] of Object.entries(THEMES).filter(([n]) => n.includes('colourblind'))) {
      const [well, broken] = [t['fill-emerald'], t['fill-rose']];
      expect(Math.abs((well[2] - well[0]) - (broken[2] - broken[0])), `${name}: blue against orange`).toBeGreaterThan(150);
    }
  });
});

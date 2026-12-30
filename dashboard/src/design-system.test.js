import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwind from '../tailwind.config.js';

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
const theme = tailwind.theme.extend;
/** Where a pattern is still used, as "File.jsx: what". */
const using = (pattern, which = () => true) => sourceFiles.filter(which).flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(pattern)].map((m) => `${path.basename(f)}: ${m[0].trim().slice(0, 400)}`));
const sourceFiles = ['views', 'components']
  .flatMap((dir) => fs.readdirSync(path.join(SRC, dir), { recursive: true }).map((f) => path.join(SRC, dir, f)))
  .filter((f) => f.endsWith('.jsx') && !f.includes('.test.'));

describe('typography', () => {
  it('has no text below the 12px readability floor', () => {
    // Half of the words of the console were at 11px, and the labels at 10. The floor is the smallest size of the scale.
    const sizes = Object.values(theme.fontSize).map((s) => Number(s.replace('rem', '')) * 16);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    expect(css.match(/font-size: (\d+)px/g) || [], 'a size in pixels does not follow the one chosen in the browser').toEqual([]);
  });

  it('keeps the type scale to a small set of sizes', () => {
    // A scale is a small set used consistently. Nine arbitrary sizes is not a scale, it is a habit.
    //
    // Logo.jsx is deliberately exempt: a wordmark is a logotype, sized optically against the mark it
    // sits beside, and dragging it onto the text scale would be the tail wagging the dog.
    expect(Object.keys(theme.fontSize)).toEqual(['note', 'body', 'lead', 'head', 'title', 'figure', 'display']);
    expect(using(/\btext-(\[\d+(px|rem)\]|xs|sm|base|lg|[2-9]?xl)(?![\w-])/g, (f) => !f.endsWith('Logo.jsx'))).toEqual([]);
  });

  it('writes no label in capitals', () => {
    // Capitals take longer to read and shout. A letter in a square, as the initial of a project, is not a label.
    expect(using(/[^\n]*\buppercase\b[^\n]*/g, (f) => !f.endsWith('Logo.jsx')).filter((l) => !/first-letter:uppercase|place-items-center|font-mono/.test(l))).toEqual([]);
    expect(css).not.toMatch(/text-transform|[^-:]\buppercase\b/);
  });
});

/**
 * THE FEW NAMES. There were 101 shades of status colours, nine distances, seven corners and four widths of page:
 * nobody chose them, they piled up. Each of these is a small set, and what is not in it does not get in.
 */
describe('the few names of the look', () => {
  it('says a state only with the five meanings', () => {
    const hues = 'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
    expect(using(new RegExp(`\\b(text|bg|border|ring|accent|outline|fill|stroke|from|to|via)-(${hues})-\\d+`, 'g'))).toEqual([]);
  });

  it('uses the red of the brand only for the brand and the main action', () => {
    // An active tab, a ticked box and an error in the same red: none of the three can be told at a glance.
    const allowed = ['Logo.jsx', 'AdminLook.jsx', 'Sidebar.jsx', 'Bubble.jsx', 'Chat.jsx'];
    expect(using(/\b(text|bg|border|accent|ring)-brand\b[\w/-]*/g, (f) => !allowed.includes(path.basename(f)))).toEqual([]);
  });

  it('keeps five distances', () => {
    expect(using(/(?<![\w-])(space-[xy]|gap|gap-x|gap-y)-(?!(?:0|1|2|3|4|6)(?![\d.]))[\d.]+/g)).toEqual([]);
  });

  it('keeps three corners, and the full circle', () => {
    expect(using(/\brounded-(?!lg|xl|full|none|[lrtb]-(?:none|lg)\b)[\w[\]]+/g)).toEqual([]);
  });

  it('has one table', () => {
    // The others are not lists of rows: a matrix, a heat map, two texts side by side, a source with its line numbers, projects in columns.
    const own = ['Table.jsx', 'AdminRoles.jsx', 'CompetenceHeatmap.jsx', 'Compare.jsx', 'SchemaPanel.jsx', 'Compared.jsx'];
    expect(using(/<table\b/g, (f) => !own.includes(path.basename(f)))).toEqual([]);
  });

  it('keeps two sizes of icon', () => {
    expect(using(/<Icon\b[^>]*\bsize=(?!"big")[^ >]+/g)).toEqual([]);
  });

  it('has one card for a number, and one way to put them in a row', () => {
    expect(using(/^(?:const|function) (?:Figure|Stat|Tile|Kpi)\b[^\n]*/gm, (f) => path.basename(f) !== 'charts.jsx')).toEqual([]);
    expect(using(/className=[^\n]*(?<![\w-])stat(?![\w-])/g)).toEqual([]);
    const alone = sourceFiles.filter((f) => { const s = fs.readFileSync(f, 'utf8'); return s.includes('<Kpi ') && !s.includes('<Figures>'); });
    expect(alone.map((f) => path.basename(f))).toEqual([]);
  });

  it('moves with two lengths and named movements', () => {
    expect(using(/\b(?:duration-(?!slow\b)[\w[\]]+|transition-all|animate-(?!fadeIn|fromSide|rise|slideIn|spin|ping|pulse)[\w[\]]+)/g)).toEqual([]);
    expect(theme.transitionDuration).toEqual({ DEFAULT: '150ms', slow: '220ms' });
    for (const [name, said] of Object.entries(theme.animation)) expect(['150ms', '220ms'], name).toContain(said.split(' ')[1]);
  });

  it('never says only that there is nothing', () => {
    // Why there is nothing, or what to do: a title alone leaves who reads where they were. A tick says that it is well so.
    const mute = using(/<Empty\b[^\n]*?\/>/g).filter((s) => !/hint=|action=|icon="check"/.test(s));
    const bare = using(/<Resource\b(?:[^>]|=>)*?emptyTitle=(?:[^>]|=>)*>/g).filter((s) => !/emptyHint=|emptyAction=|emptyIcon="check"/.test(s));
    expect([...mute, ...bare]).toEqual([]);
  });

  it('keeps two widths of page', () => {
    expect(using(/mx-auto max-w-\w+ space-y-\d/g)).toEqual([]);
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
    expect(rule).toMatch(/outline:\s*2px solid rgb\(var\(--focus\)\)/);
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
    const kpi = fs.readFileSync(path.join(SRC, 'components/charts.jsx'), 'utf8').split('export function Kpi')[1];
    expect(kpi, 'the KPI value must not jitter').toMatch(/tabular-nums[^\n]*\n?[^\n]*\{value\}/);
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
      const surfaces = ['ink-950', 'ink-900', 'ink-850', 'ink-800'];
      const weak = ['good', 'warn', 'bad', 'info'].flatMap((k) => [
        ...surfaces.map((s) => [`${k} on ${s}`, ratio(t[`${k}-word`], t[s])]),
        ...surfaces.map((s) => [`${k} on its panel over ${s}`, ratio(t[`${k}-word`], over(t[k], 0.13, t[s]))]),
        // The heat map writes in the strongest grey on the shades of a colour.
        ...[0.28, 0.5].map((alpha) => [`a figure on ${k} at ${alpha}`, ratio(t['slate-200'], over(t[k], alpha, t['ink-900']))]),
      ]).concat([1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => surfaces.map((s) => [`cat-${n} on ${s}`, ratio(t[`cat-${n}`], t[s])])))
        .filter(([, r]) => r < 4.5).map(([k, r]) => `${k}: ${r.toFixed(2)}`);
      expect(weak).toEqual([]);
    });

    it(`${name}: a bar, a dot and the ring of the keyboard can be seen`, () => {
      const weak = ['good', 'warn', 'bad', 'info', 'focus', 'pick'].map((k) => [k, ratio(t[k], t['ink-900'])]).filter(([, r]) => r < (t.least > 4.5 ? 3 : 2.4)).map(([k, r]) => `${k}: ${r.toFixed(2)}`);
      expect(weak).toEqual([]);
    });

    it(`${name}: an error is not the red of the brand`, () => {
      expect(Math.hypot(...t.bad.map((v, i) => v - t.brand[i]))).toBeGreaterThan(45);
    });
  }

  it('for who does not tell green from red, well and broken differ in light and dark too', () => {
    for (const [name, t] of Object.entries(THEMES).filter(([n]) => n.includes('colourblind'))) {
      const [well, broken] = [t.good, t.bad];
      expect(Math.abs((well[2] - well[0]) - (broken[2] - broken[0])), `${name}: blue against orange`).toBeGreaterThan(150);
    }
  });
});

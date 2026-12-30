/**
 * Colors are driven by CSS variables (space-separated RGB channels) so a single
 * `data-theme` attribute on <html> reskins the whole app — every existing
 * `bg-ink-900`, `text-slate-300/60` etc. becomes theme-aware for free. The
 * channel values live in index.css under :root and :root[data-theme="light"].
 */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/**
 * THE FEW NAMES OF THE LOOK. Views use these and nothing else (`design-system.test.js` checks it):
 *   - what a colour means: `text-good`, `bg-good` (a bar, a dot), `bg-good-soft` (a panel), `border-good`; the same for
 *     `warn`, `bad` and `info`. `-mid` and `-strong` are only for a map whose shade is a quantity. `cat-1` to `cat-8` tell things apart without judging them;
 *   - sizes: note, body, lead, head, title, figure, display. In rem, so they follow the size chosen in the browser;
 *   - corners: `rounded` for what is small, `rounded-lg` for controls, `rounded-xl` for panels.
 */
const MEANINGS = ['good', 'warn', 'bad', 'info'];
const each = (make) => Object.fromEntries(MEANINGS.flatMap(make));

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}', ...(process.argv.includes('catalog') ? ['./catalog/*.jsx'] : [])],
  theme: {
    extend: {
      fontSize: {
        note: '0.75rem', body: '0.8125rem', lead: '0.875rem', head: '1rem', title: '1.25rem', figure: '1.5rem', display: '1.875rem',
      },
      fontFamily: {
        // Only what the computer already has: the page asks nobody for a font, and works without a network.
        display: ['"Bahnschrift Condensed"', 'Bahnschrift', '"Avenir Next Condensed"', '"Roboto Condensed"', '"Arial Narrow"', 'system-ui', 'sans-serif'],
        sans: ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Noto Sans"', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        // The console's own brand accent — the colour the ISL mark in Logo.jsx is drawn in.
        brand: {
          DEFAULT: v('brand'),
          light: v('brand-light'),
          dark: v('brand-dark'),
          muted: v('brand-muted'),
        },
        cream: v('cream'),
        pick: v('pick'),
        here: 'rgb(var(--here, var(--brand)) / <alpha-value>)', // the page one is on, in the menu: the second colour of the company, when it has one
        ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`cat-${n}`, v(`cat-${n}`)])),
        ink: {
          950: v('ink-950'),
          900: v('ink-900'),
          850: v('ink-850'),
          800: v('ink-800'),
          700: v('ink-700'),
          600: v('ink-600'),
          500: v('ink-500'),
        },
        slate: {
          100: v('content-strong'),
          200: v('slate-200'),
          300: v('slate-300'),
          400: v('slate-400'),
          500: v('slate-500'),
          600: v('slate-600'),
          700: v('slate-700'),
          900: v('ink-900'),
        },
        white: v('content-strong'),
        // Words on the brand colour, white unless the company has a pale one. `white` follows the theme, so on the light one it is dark.
        onbrand: v('onbrand'),
      },
      textColor: { ...each((m) => [[m, v(`${m}-word`)]]), brand: { light: v('brand-text') } },
      backgroundColor: each((m) => [[m, v(m)], [`${m}-soft`, `rgb(var(--${m}) / 0.13)`], [`${m}-mid`, `rgb(var(--${m}) / 0.28)`], [`${m}-strong`, `rgb(var(--${m}) / 0.5)`]]),
      borderColor: { ...each((m) => [[m, `rgb(var(--${m}) / 0.45)`]]), pick: v('pick') },
      accentColor: { ...each((m) => [[m, v(m)]]), pick: v('pick') },
      ringColor: each((m) => [[m, v(m)]]),
      outlineColor: each((m) => [[m, v(m)]]),
      boxShadow: {
        lift: '0 10px 30px -12px rgb(var(--shadow) / 0.45)',
        glow: '0 0 0 1px rgb(var(--brand) / 0.35), 0 8px 24px -8px rgb(var(--brand) / 0.4)',
      },
      keyframes: {
        slideIn: {
          '0%': { transform: 'translateX(110%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        fadeIn: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        rise: { '0%': { transform: 'translateY(6px)', opacity: '0' }, '100%': { transform: 'none', opacity: '1' } },
        fromSide: { '0%': { transform: 'translateX(2rem)', opacity: '0' }, '100%': { transform: 'none', opacity: '1' } },
      },
      // Two lengths and one curve: what answers to a press is quick, what comes in takes a little longer. Nothing bounces.
      transitionDuration: { DEFAULT: '150ms', slow: '220ms' },
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0.2, 0, 0, 1)' },
      animation: {
        slideIn: 'slideIn 220ms cubic-bezier(0.2, 0, 0, 1)',
        fromSide: 'fromSide 220ms cubic-bezier(0.2, 0, 0, 1)',
        rise: 'rise 150ms cubic-bezier(0.2, 0, 0, 1)',
        fadeIn: 'fadeIn 150ms cubic-bezier(0.2, 0, 0, 1)',
      },
    },
  },
  plugins: [],
};

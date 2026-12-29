/**
 * Colors are driven by CSS variables (space-separated RGB channels) so a single
 * `data-theme` attribute on <html> reskins the whole app — every existing
 * `bg-ink-900`, `text-slate-300/60` etc. becomes theme-aware for free. The
 * channel values live in index.css under :root and :root[data-theme="light"].
 */
import palette from 'tailwindcss/colors';

const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/**
 * The status colours keep Tailwind's own values on the dark theme. On the light one a pale yellow or
 * green word is invisible, and a near-black red panel is mud: there `--tint-*` (words) and `--wash-*`
 * (panels and borders) take their place. Same class names, so no view has to know which theme is on.
 */
const HUES = ['emerald', 'amber', 'rose', 'sky', 'violet', 'teal', 'orange', 'indigo', 'cyan', 'fuchsia'];
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
const themed = (role, shades) => Object.fromEntries(HUES.map((h) => [
  h, Object.fromEntries(shades.map((s) => [s, `rgb(var(--${role}-${h}, ${channels(palette[h][s])}) / <alpha-value>)`])),
]));

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}', ...(process.argv.includes('catalog') ? ['./catalog/*.jsx'] : [])],
  theme: {
    extend: {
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
      textColor: { ...themed('tint', [200, 300, 400, 500]), brand: { light: v('brand-text') } },
      // `--fill-*` is set only by the palette for who does not tell green from red.
      backgroundColor: Object.fromEntries(HUES.map((h) => [h, { ...themed('wash', [900, 950])[h], ...themed('fill', [400, 500, 600])[h] }])),
      borderColor: themed('wash', [800, 900]),
      boxShadow: {
        lift: '0 10px 30px -12px rgb(var(--shadow) / 0.45)',
        glow: '0 0 0 1px rgb(var(--brand) / 0.35), 0 8px 24px -8px rgb(var(--brand) / 0.4)',
      },
      keyframes: {
        pulseRing: {
          '0%': { boxShadow: '0 0 0 0 rgba(52,211,153,0.5)' },
          '100%': { boxShadow: '0 0 0 10px rgba(52,211,153,0)' },
        },
        slideIn: {
          '0%': { transform: 'translateX(110%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        fadeIn: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
      },
      animation: {
        pulseRing: 'pulseRing 1.8s ease-out infinite',
        slideIn: 'slideIn 0.22s cubic-bezier(0.16,1,0.3,1)',
        fadeIn: 'fadeIn 0.15s ease-out',
      },
    },
  },
  plugins: [],
};

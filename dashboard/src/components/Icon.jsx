/**
 * THE ICON SET.
 *
 * The interface used emoji and typographic symbols as icons: each operating system drew them
 * differently, they ignored the theme, no two had the same width, and a screen reader read them
 * aloud ("wrench Repair"). These are outlines on one 24-unit grid, drawn in the current text colour
 * and sized with the text around them.
 *
 * An icon is decoration next to a word, so it is hidden from assistive technology by default. Where
 * it stands alone, pass `label`.
 */
const PATHS = {
  /* navigation */
  home: 'M3.5 11.5 12 4l8.5 7.5M6 9.5V20h12V9.5M10 20v-5.5h4V20',
  inbox: 'M4 13.5h4.5l1.3 2.5h4.4l1.3-2.5H20M6 5h12l2.5 8.5V19h-17v-5.5L6 5Z',
  runs: 'M4.5 12a7.5 7.5 0 0 1 13-5.1L20 9.5M20 4.5v5h-5M19.5 12a7.5 7.5 0 0 1-13 5.1L4 14.5M4 19.5v-5h5',
  list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01',
  agents: 'M6 9h12v10H6V9ZM12 9V5.5M12 4.5h.01M9.5 13v1.5M14.5 13v1.5M3 13v3M21 13v3',
  managers: 'M12 4v4M12 8a2.5 2.5 0 1 0 0-.01M5.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM18.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM12 13v1.5M12 14h-6.5v1M12 14h6.5v1',
  memory: 'M12 4c4.4 0 7.5 1.2 7.5 2.8S16.4 9.6 12 9.6 4.5 8.4 4.5 6.8 7.6 4 12 4ZM4.5 6.8v10.4C4.5 18.8 7.6 20 12 20s7.5-1.2 7.5-2.8V6.8M4.5 12c0 1.6 3.1 2.8 7.5 2.8s7.5-1.2 7.5-2.8',
  projects: 'M4 4.5h6.5V11H4V4.5ZM13.5 4.5H20V11h-6.5V4.5ZM4 13.5h6.5V20H4v-6.5ZM13.5 13.5H20V20h-6.5v-6.5Z',
  book: 'M5 5.5A2 2 0 0 1 7 3.5h12v14H7a2 2 0 0 0-2 2v-14ZM5 19.5a1.5 1.5 0 0 0 1.5 1H19M9 7.5h6',
  shield: 'M12 3.5 19 6v5.5c0 4.3-2.9 7.4-7 9-4.1-1.6-7-4.7-7-9V6l7-2.5Z',
  chart: 'M4 4v16h16M8 16v-4.5M12.5 16V7.5M17 16v-6.5',
  box: 'M12 3.5 20 8v8l-8 4.5L4 16V8l8-4.5ZM4 8l8 4.5L20 8M12 12.5v8',
  rocket: 'M9 15c-2.5 0-4 1.5-4.5 4.5C7.5 19 9 17.5 9 15ZM9 15l-2-2c1.5-5 5.5-9 12.5-9.5C19 10.5 15 14.5 10 16l-1-1ZM14.5 9.5h.01',
  pulse: 'M3 12h4l2.5-7 5 14L17 12h4',
  sliders: 'M4 7.5h8M16 7.5h4M4 16.5h4M12 16.5h8M14 5.5v4M10 14.5v4',
  key: 'M8 20a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM11.2 12.3 19.5 4M16 7.5l2.5 2.5',

  /* actions */
  play: 'M7.5 5v14l11-7-11-7Z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  stop: 'M6.5 6.5h11v11h-11v-11Z',
  refresh: 'M4.5 12a7.5 7.5 0 0 1 13-5.1L20 9.5M20 4.5v5h-5M19.5 12a7.5 7.5 0 0 1-13 5.1L4 14.5M4 19.5v-5h5',
  restart: 'M4.5 4.5v5h5M5 9.5A7.7 7.7 0 1 1 4.4 13',
  search: 'M10.8 17.5a6.7 6.7 0 1 0 0-13.4 6.7 6.7 0 0 0 0 13.4ZM15.7 15.7 20.5 20.5',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h10.5v10.5H9zM5.5 15H4.5V4.5H15v1',
  minus: 'M5 12h14',
  check: 'm5 12.5 4.5 4.5L19.5 7',
  x: 'm6 6 12 12M18 6 6 18',
  edit: 'm4.5 19.5 1-4L16 5l3 3L8.5 18.5l-4 1ZM13.5 7.5l3 3',
  trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5M13.5 11v5',
  download: 'M12 4v11M7.5 11 12 15.5 16.5 11M4.5 19.5h15',
  up: 'M12 19.5V5M6 11l6-6 6 6',
  down: 'M12 4.5V19M6 13l6 6 6-6',
  undo: 'M8.5 5 4.5 9l4 4M4.5 9H15a4.7 4.7 0 0 1 0 9.5h-5',
  right: 'M4.5 12H19M13 6l6 6-6 6',
  'chevron-right': 'm9.5 6 6 6-6 6',
  'chevron-left': 'm14.5 6-6 6 6 6',
  'chevron-down': 'm6 9.5 6 6 6-6',
  'chevron-up': 'm6 14.5 6-6 6 6',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  menu: 'M4 6.5h16M4 12h16M4 17.5h16',
  sidebar: 'M4 5h16v14H4V5ZM9.5 5v14',
  power: 'M12 4v8M7 7.5a7 7 0 1 0 10 0',
  logout: 'M14 5H5.5v14H14M10 12h10M16.5 8l4 4-4 4',
  attach: 'm19 11.5-7.3 7.3a4.5 4.5 0 0 1-6.4-6.4l7.7-7.7a3 3 0 0 1 4.3 4.3l-7.6 7.6a1.5 1.5 0 0 1-2.2-2.2l7-6.9',
  external: 'M13.5 4.5h6v6M19.5 4.5 11 13M10 5.5H4.5v14h14V14',
  pin: 'M9 4.5h6l-.7 6 3.2 3.5H6.5l3.2-3.5L9 4.5ZM12 14v6',
  keyboard: 'M3 6.5h18v11H3v-11ZM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  compare: 'M9 4.5v15M15 4.5v15M9 8H4.5v8H9M15 8h4.5v8H15',

  /* objects and subjects */
  alert: 'M12 4 2.8 19.5h18.4L12 4ZM12 10v4.5M12 17h.01',
  help: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM9.6 9.7a2.4 2.4 0 1 1 3.5 2.1c-.8.4-1.1 1-1.1 1.8M12 16.4h.01',
  info: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 11v5M12 8h.01',
  lock: 'M6 11h12v9H6v-9ZM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  unlock: 'M6 11h12v9H6v-9ZM8.5 11V8a3.5 3.5 0 0 1 6.7-1.4',
  scale: 'M12 4v16M8 20h8M5 7h14M5 7l-2.3 6a2.5 2.5 0 0 0 4.6 0L5 7ZM19 7l-2.3 6a2.5 2.5 0 0 0 4.6 0L19 7Z',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5ZM10 20.5h4',
  target: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 12h.01',
  compass: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM15.5 8.5l-2 5-5 2 2-5 5-2Z',
  plan: 'M12 3.5 20.5 12 12 20.5 3.5 12 12 3.5ZM12 8.5v3.5l2.5 2',
  proposal: 'M14 3.5H6v17h12.5V8L14 3.5ZM14 3.5V8h4.5M9.5 14h5.5M12.2 11.2v5.5',
  file: 'M14 3.5H6v17h12.5V8L14 3.5ZM14 3.5V8h4.5',
  report: 'M14 3.5H6v17h12.5V8L14 3.5ZM14 3.5V8h4.5M9 12.5h6.5M9 16h6.5',
  folder: 'M3.5 6h6l2 2.5h9V19h-17V6Z',
  clipboard: 'M8.5 5H5.5v15.5h13V5h-3M9 3.5h6v3.5H9V3.5ZM9 12h6M9 15.5h6',
  code: 'm8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 5l-3 14',
  database: 'M12 4c4.4 0 7.5 1.2 7.5 2.8S16.4 9.6 12 9.6 4.5 8.4 4.5 6.8 7.6 4 12 4ZM4.5 6.8v10.4C4.5 18.8 7.6 20 12 20s7.5-1.2 7.5-2.8V6.8M4.5 12c0 1.6 3.1 2.8 7.5 2.8s7.5-1.2 7.5-2.8',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
  wrench: 'M14.5 6.5a4 4 0 0 1 5-1.3L16.7 8l1.3 1.3 2.8-2.8a4.2 4.2 0 0 1-5.6 5.3L8 19a2.1 2.1 0 0 1-3-3l7.2-7.2c0-.8.5-1.6 2.3-2.3Z',
  health: 'M12 19.5C6.5 16 3.5 12.8 3.5 9.2A4.3 4.3 0 0 1 12 7.8a4.3 4.3 0 0 1 8.5 1.4c0 3.6-3 6.8-8.5 10.3ZM6.5 12.5h3l1.5-2.5 2 4.5 1.5-2h3',
  model: 'M7 7h10v10H7V7ZM10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5',
  cloud: 'M7 18.5a4 4 0 0 1-.5-8A5.8 5.8 0 0 1 17.5 9a4.8 4.8 0 0 1-.5 9.5H7Z',
  globe: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM3.5 12h17M12 3.5c2.5 2.5 3.5 5.3 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.3-3.5-8.5s1-6 3.5-8.5Z',
  bolt: 'M13 3.5 5.5 13.5H11l-1 7 7.5-10H12l1-7Z',
  flask: 'M9.5 3.5h5M10.5 3.5V9.5L5 19a1 1 0 0 0 .9 1.5h12.2A1 1 0 0 0 19 19l-5.5-9.5v-6M8 14.5h8',
  broom: 'M14.5 9.5 20 4M9 9l6 6-4 5.5-8.5-1.5L4 10.5 9 9ZM7 16l2-2',
  person: 'M12 6.5h.01M5 9.5l7 1 7-1M12 10.5v4M12 14.5l-3 6M12 14.5l3 6',
  bricks: 'M4 5h16v14H4V5ZM4 9.7h16M4 14.3h16M12 5v4.7M8 9.7v4.6M16 9.7v4.6M12 14.3V19',
  spark: 'M11 4.5 12.8 10l5.7 1.8-5.7 1.9L11 19.5l-1.8-5.8-5.7-1.9L9.2 10 11 4.5ZM18.5 3.5v4M16.5 5.5h4',
  print: 'M7 9V3.5h10V9M7 17H3.5V9h17v8H17M7 14h10v6.5H7V14ZM17 11.7h.01',
  screen: 'M3.5 4.5h17V16h-17V4.5ZM12 16v3.5M8 19.5h8',
  ruler: 'M4 15.5 15.5 4 20 8.5 8.5 20 4 15.5ZM7.5 12l2 2M10.5 9l2 2M13.5 6l2 2',
  bulb: 'M9 17.5h6M10 20.5h4M8.7 14.5a6 6 0 1 1 6.6 0V17H8.7v-2.5Z',
  clock: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 7.5V12l3 2',
  calendar: 'M4.5 6h15v14h-15V6ZM4.5 10.5h15M8.5 3.5V7M15.5 3.5V7',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4',
  moon: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z',
  user: 'M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c.8-3.7 3.7-6 7.5-6s6.7 2.3 7.5 6',
  users: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 19.5c.6-3.3 3.2-5.3 6.5-5.3s5.9 2 6.5 5.3M15.5 5a3.5 3.5 0 0 1 0 6.3M17.5 14.5c2.2.7 3.6 2.5 4 5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  chat: 'M4 5h16v11.5h-8.5L7 20.5v-4H4V5ZM8 9.2h8M8 12.5h5',
  hat: 'M7.5 16V5.5h9V16M3.5 16h17M7.5 12.5h9M5.5 19h13',
  branch: 'M7 8.5v7M7 8.5a2.2 2.2 0 1 0 0-4.5 2.2 2.2 0 0 0 0 4.5ZM7 20a2.2 2.2 0 1 0 0-4.5A2.2 2.2 0 0 0 7 20ZM17 8.5A2.2 2.2 0 1 0 17 4a2.2 2.2 0 0 0 0 4.5ZM17 8.5c0 4-4 4.5-10 7',
  terminal: 'M3.5 5h17v14h-17V5ZM7 9.5l3 2.5-3 2.5M12.5 15H17',
  server: 'M4 4.5h16V11H4V4.5ZM4 13h16v6.5H4V13ZM7.5 7.7h.01M7.5 16.2h.01',
  cost: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM14.5 9.2c-.6-.8-1.5-1.2-2.6-1.2-1.5 0-2.6.7-2.6 1.9 0 2.8 5.5 1.3 5.5 4.2 0 1.2-1.2 1.9-2.7 1.9-1.2 0-2.2-.4-2.9-1.3M12 6.5V8M12 16v1.5',

  /* states */
  dot: 'M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  circle: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z',
  square: 'M5.5 5.5h13v13h-13v-13Z',
  'square-check': 'M5.5 5.5h13v13h-13v-13ZM8.5 12l2.5 2.5 4.5-5',
  impact: 'M4 12h4M16 12h4M12 4v4M12 16v4M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
};

const FILLED = new Set(['play', 'stop', 'dot']);

export const ICON_NAMES = Object.keys(PATHS);

/** Two sizes: the one of the words beside it, and `size="big"` for the sign of a whole panel or page. */
export default function Icon({ name, label, className = '', size }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size === 'big' ? '1.75rem' : '1.25em'}
      height={size === 'big' ? '1.75rem' : '1.25em'}
      className={`inline-block shrink-0 align-[-0.25em] ${className}`}
      fill={FILLED.has(name) ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <path d={d} />
    </svg>
  );
}

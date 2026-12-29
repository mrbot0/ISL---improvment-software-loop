import { Suspense, createContext } from 'react';

/**
 * What is coming, in its shape: a table waits as a table and figures as figures, so nothing jumps when they arrive.
 * `rows` is how many lines, cards or figures.
 */
const Bar = ({ w = 'w-full', h = 'h-3', className = '' }) => <div className={`skeleton ${h} ${w} ${className}`} />;
const times = (n, draw) => Array.from({ length: n }, (_, i) => draw(i));
const WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6'];
const SHAPES = {
  lines: (n) => <div className="space-y-2">{times(n, (i) => <Bar key={i} h="h-8" />)}</div>,
  list: (n) => <div className="card divide-y divide-ink-800">{times(n, (i) => <div key={i} className="flex items-center gap-3 px-4 py-3"><Bar w="w-8" h="h-8" /><div className="flex-1 space-y-2"><Bar w={WIDTHS[i % 4]} /><Bar w="w-1/3" h="h-2" /></div></div>)}</div>,
  table: (n) => <div className="card divide-y divide-ink-800">{times(n + 1, (i) => <div key={i} className="grid grid-cols-4 gap-4 px-4 py-3">{times(4, (j) => <Bar key={j} w={i ? WIDTHS[(i + j) % 4] : 'w-1/3'} h={i ? 'h-3' : 'h-2'} />)}</div>)}</div>,
  cards: (n) => <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{times(n, (i) => <div key={i} className="card space-y-3 p-4"><div className="flex items-center gap-3"><Bar w="w-8" h="h-8" /><Bar w="w-1/2" /></div><Bar /><Bar w={WIDTHS[i % 4]} /></div>)}</div>,
  figures: (n) => <div className="space-y-4"><div className="figures">{times(4, (i) => <div key={i} className="card space-y-3 p-4"><Bar w="w-1/2" h="h-2" /><Bar w="w-1/3" h="h-6" /></div>)}</div><div className="grid gap-4 lg:grid-cols-2">{times(Math.max(2, n - 2), (i) => <div key={i} className="card p-4"><Bar w="w-1/3" className="mb-4" /><Bar h="h-32" /></div>)}</div></div>,
  form: (n) => <div className="card space-y-4 p-4"><Bar w="w-1/3" />{times(n, (i) => <div key={i} className="space-y-2"><Bar w="w-1/4" h="h-2" /><Bar h="h-8" /></div>)}</div>,
};

export default function Skeleton({ shape = 'lines', rows = 3, className = '' }) {
  return <div className={className} aria-hidden="true">{(SHAPES[shape] ?? SHAPES.lines)(rows)}</div>;
}

/** The shape of the page one is on, for `<Resource shape="page">`. */
export const PageShape = createContext('list');

/** A page that has not arrived yet: its title, and the shape of what is under it. */
const PageSkeleton = ({ shape = 'list' }) => (
  <div className="page" aria-hidden="true">
    <div className="space-y-2"><Bar w="w-48" h="h-5" /><Bar w="w-80 max-w-full" /></div>
    <Skeleton shape={shape} rows={shape === 'cards' ? 6 : 5} />
  </div>
);

/** Where a page arrives. Until its code is here, and then until its data are, one sees its shape. */
export const Arriving = ({ shape = 'list', children }) => (
  <PageShape.Provider value={shape}><Suspense fallback={<PageSkeleton shape={shape} />}>{children}</Suspense></PageShape.Provider>
);

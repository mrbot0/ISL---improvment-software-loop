import { ErrorBoundary } from '../ErrorBoundary.jsx';
import { panelOf } from './panels.jsx';

/** The panels of a dashboard, two in a row and the wide ones by themselves. One that ISL no longer has is left out, and one that breaks breaks alone. */
export default function Board({ panels, context, paper }) {
  const drawn = panels.map((p) => ({ ...p, ...panelOf(p.id), wide: p.wide })).filter((p) => p.draw);
  return (
    <div className={`grid gap-4 ${paper ? '' : 'lg:grid-cols-2'}`}>
      {drawn.map((p) => <div key={p.id} className={`min-w-0 [&>*]:h-full ${p.wide ? 'lg:col-span-2' : ''}`}><ErrorBoundary>{p.draw(context)}</ErrorBoundary></div>)}
    </div>
  );
}

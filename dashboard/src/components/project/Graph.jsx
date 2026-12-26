import { useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { accentRgb } from '../charts.jsx';
import { Resource } from '../Resource.jsx';
import { CardHead } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { reach, rowsOf } from './graph.js';

const PER_ROW = 5; //  boxes side by side before a row is folded
const ROW = 84; //     px from one row to the next
const BOX = 44; //     px, the height of a box

/** Who uses whom: a press on one shows what it needs, and what stops with it. */
export default function Graph() {
  const res = useResource('dependency-graph', () => api.dependencyGraph(), { interval: 0 });
  return (
    <section className="card">
      <CardHead title={tr('Who uses whom')} level={3} />
      <div className="p-4">
        <Resource {...res} rows={5} isEmpty={(d) => !(d?.nodes?.length > 1)} emptyIcon="link" emptyTitle={tr('Only one part')} emptyHint={tr('There is nothing to connect: all the code is in one place.')}>
          {(d) => <Drawing key={d.of} {...d} />}
        </Resource>
      </div>
    </section>
  );
}

function Drawing({ of, nodes, edges }) {
  const [chosen, setChosen] = useState(null);
  const { at, height } = useMemo(() => {
    const lines = rowsOf(nodes, edges).flatMap((row) => { const out = []; for (let i = 0; i < row.length; i += PER_ROW) out.push(row.slice(i, i + PER_ROW)); return out; });
    return { at: new Map(lines.flatMap((line, y) => line.map((id, i) => [id, { x: ((i + 0.5) / line.length) * 100, y: y * ROW, share: 100 / line.length }]))), height: (lines.length - 1) * ROW + BOX };
  }, [nodes, edges]);

  const pick = nodes.some((n) => n.id === chosen) ? chosen : null;
  const uses = new Set(edges.filter((e) => e.from === pick).map((e) => e.to));
  const direct = new Set(edges.filter((e) => e.to === pick).map((e) => e.from));
  const breaks = pick ? reach(pick, (id) => edges.filter((e) => e.to === id).map((e) => e.from)) : new Set();
  const roleOf = (id) => (id === pick ? 'chosen' : breaks.has(id) ? 'breaks' : uses.has(id) ? 'uses' : 'apart');
  const far = [...breaks].filter((id) => !direct.has(id));
  const names = (ids) => [...ids].sort().join(', ');

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className="overflow-x-auto">
        <div className="relative min-w-[560px]" style={{ height }}>
          <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
            {edges.map((e) => {
              const a = at.get(e.from), b = at.get(e.to);
              if (!a || !b) return null;
              const hot = pick && (e.from === pick ? 'sky' : (e.to === pick || breaks.has(e.to)) && breaks.has(e.from) ? 'rose' : null);
              const down = b.y > a.y, level = b.y === a.y;
              const y1 = a.y + (down || level ? BOX : 0), y2 = b.y + (down ? 0 : BOX);
              const bend = level ? y1 + 18 : (y1 + y2) / 2;
              return <path key={`${e.from}>${e.to}`} d={`M${a.x} ${y1} C${a.x} ${bend} ${b.x} ${bend} ${b.x} ${y2}`} fill="none" stroke={accentRgb(hot || 'slate', hot ? 0.9 : pick ? 0.18 : 0.45)} strokeWidth={hot ? 2 : Math.min(3, 1 + Math.log10(Math.max(1, e.count)))} vectorEffect="non-scaling-stroke" />;
            })}
          </svg>
          <ul>
            {nodes.map((n) => {
              const p = at.get(n.id);
              const role = pick ? roleOf(n.id) : 'none';
              return (
                <li key={n.id} className="absolute -translate-x-1/2 px-1" style={{ left: `${p.x}%`, top: p.y, width: `${Math.min(p.share, 34)}%`, height: BOX }}>
                  <button type="button" aria-pressed={pick === n.id} onClick={() => setChosen(pick === n.id ? null : n.id)} title={n.id}
                    className={`flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-lg border bg-ink-900 px-1.5 text-center transition-colors hover:border-slate-400 ${LOOK[role]}`}>
                    <span className="w-full overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[11px]">{of === 'folders' && n.id === '.' ? tr('the main folder') : n.id}</span>
                    <span className="text-[11px] text-slate-500">{role === 'breaks' ? tr('would stop too') : role === 'uses' ? tr('it needs this') : n.files === 1 ? tr('1 file') : tr('{n} files', { n: n.files })}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="space-y-2 text-[12px] leading-relaxed" aria-live="polite">
        {!pick ? (
          <>
            <p className="text-slate-400">{of === 'services' ? tr('A line goes from a service to the one it calls. Press one to see what would stop with it.') : tr('This project has no separate services, so these are its folders. A line goes from a folder to the one it uses. Press one to see what would stop with it.')}</p>
            <Table nodes={nodes} edges={edges} />
          </>
        ) : (
          <>
            <h4 className="break-all font-mono text-[13px] text-slate-200">{pick}</h4>
            <p className="text-slate-400"><span className="text-rose-300">{tr('If it stops working')}</span>: {direct.size ? tr('these feel it at once: {names}.', { names: names(direct) }) : tr('nothing else in the project feels it.')}{far.length > 0 && ` ${tr('Through them, also: {names}.', { names: names(far) })}`}</p>
            <p className="text-slate-400"><span className="text-sky-300">{tr('To work it needs')}</span>: {uses.size ? `${names(uses)}.` : tr('nothing else in the project.')}</p>
            <button type="button" className="btn-ghost" onClick={() => setChosen(null)}>{tr('Show all')}</button>
          </>
        )}
      </div>
    </div>
  );
}

const LOOK = { none: 'border-ink-600 text-slate-200', chosen: 'border-slate-200 text-white', breaks: 'border-rose-500/60 text-rose-300', uses: 'border-sky-500/60 text-sky-300', apart: 'border-ink-700 text-slate-500' };

/** The same in words, for whoever does not see the lines. */
function Table({ nodes, edges }) {
  return (
    <details>
      <summary className="cursor-pointer text-slate-400">{tr('The same, as a list')}</summary>
      <ul className="mt-1 space-y-1 text-slate-400">
        {nodes.map((n) => {
          const to = edges.filter((e) => e.from === n.id).map((e) => e.to);
          return <li key={n.id} className="break-words"><span className="font-mono text-slate-300">{n.id}</span> {to.length ? tr('uses {names}', { names: to.sort().join(', ') }) : tr('uses no other part')}</li>;
        })}
      </ul>
    </details>
  );
}

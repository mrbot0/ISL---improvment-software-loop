import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { accentRgb } from '../charts.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import Chips from '../runs/Chips.jsx';
import { SavedTable } from '../Saved.jsx';
import { ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { Panel, num } from './parts.jsx';
import { LENSES, entriesAt, largest, squarify } from './treemap.js';

const WIDE = 160, TALL = 100; // the shape of the drawing, not its size
const COLOUR = { risk: 'rose', covered: 'emerald', tested: 'emerald', changes: 'sky' };

/** The whole project as boxes: as large as the code in them, and as strong in colour as what is being looked for. */
export default function ProjectMap() {
  const res = useResource('project-map', () => api.projectMap(), { interval: 0 });
  return (
    <Panel title={tr('Map of the project')} note={tr('each box is as large as the code in it')}>
      <Resource {...res} rows={5} isEmpty={(d) => !d?.files?.length} emptyIcon="folder" emptyTitle={tr('No code to show')}>
        {(d) => <Map d={d} />}
      </Resource>
    </Panel>
  );
}

function Map({ d }) {
  const [look, setLook] = useState('risk');
  const [dir, setDir] = useState('');
  const [chosen, setChosen] = useState(null);
  const by = look === 'covered' && !d.measured ? 'tested' : look;
  const lens = LENSES[by];
  const entries = entriesAt(d.files, dir);
  const { shown, rest } = largest(entries);
  const items = [...shown, ...(rest ? [rest] : [])].map((e) => ({ ...e, weight: e.lines, value: lens.value(e.files) }));
  const full = lens.full ?? Math.max(1, ...items.map((i) => i.value ?? 0));
  const said = (v) => says(by, v, d.days);
  const file = chosen && d.files.find((f) => f.file === chosen);
  const steps = dir ? dir.split('/').map((name, i, all) => ({ name, path: all.slice(0, i + 1).join('/') })) : [];
  const goTo = (path) => { setDir(path); setChosen(null); };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Chips label={tr('Colour')} value={look} onChange={setLook} options={[
          { id: 'risk', label: tr('Risk'), hint: tr('Much used, little tested, or long') },
          { id: 'covered', label: tr('Tests') },
          { id: 'changes', label: tr('Recent changes') },
        ]} />
        <span className="flex items-center gap-1.5 text-[11px] text-slate-500" aria-hidden="true">
          {tr('less')}
          {[0, 0.33, 0.66, 1].map((x) => <span key={x} className="h-3 w-5 rounded-sm border border-ink-700" style={{ background: shade(by, x) }} />)}
          {tr('more')}
        </span>
      </div>
      <nav aria-label={tr('Folder')} className="flex flex-wrap items-center gap-1 text-[12px]">
        <button type="button" className="rounded px-1 text-slate-400 hover:text-slate-200" onClick={() => goTo('')} aria-current={dir ? undefined : 'location'}>{tr('The whole project')}</button>
        {steps.map((s) => (
          <span key={s.path} className="flex items-center gap-1">
            <span className="text-slate-500" aria-hidden="true">/</span>
            <button type="button" className="rounded px-1 font-mono text-slate-400 hover:text-slate-200" onClick={() => goTo(s.path)} aria-current={s.path === dir ? 'location' : undefined}>{s.name}</button>
          </span>
        ))}
      </nav>

      <ul className="relative w-full overflow-hidden rounded-lg border border-ink-800" style={{ aspectRatio: `${WIDE} / ${TALL}`, minHeight: 260 }}>
        {squarify(items, WIDE, TALL).map((b) => {
          const roomy = b.w > 11 && b.h > 8;
          const name = b.path === null ? tr('{n} smaller ones', { n: num(b.entries) }) : b.name;
          const facts = [tr('{n} lines', { n: num(b.lines) }), said(b.value)].join(', ');
          return (
            <li key={b.path ?? ''} className="absolute p-px" style={{ left: `${(b.x / WIDE) * 100}%`, top: `${(b.y / TALL) * 100}%`, width: `${(b.w / WIDE) * 100}%`, height: `${(b.h / TALL) * 100}%` }}>
              <button
                type="button"
                disabled={b.path === null}
                title={`${name}\n${facts}`}
                aria-label={`${name}: ${facts}`}
                aria-pressed={b.path !== null && !b.folder ? chosen === b.path : undefined}
                onClick={() => (b.folder ? goTo(b.path) : setChosen(chosen === b.path ? null : b.path))}
                className={`flex h-full w-full flex-col items-start overflow-hidden rounded-sm border p-1 text-left leading-tight hover:border-slate-400 ${chosen === b.path && b.path ? 'border-slate-200' : 'border-ink-700'}`}
                style={{ background: shade(by, b.value == null ? null : b.value / full) }}
              >
                {roomy && <span className="w-full overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[11px] text-slate-100">{name}{b.folder && '/'}</span>}
                {roomy && b.h > 14 && <span className="text-[11px] text-slate-200">{said(b.value)}</span>}
              </button>
            </li>
          );
        })}
      </ul>

      {file && <FileFacts f={file} d={d} />}
      {by === 'tested' && <p className="text-[11px] text-slate-500">{tr('Nobody has measured the tests yet: the colour says only whether a file has one. Measure them here below.')}</p>}
      {d.left > 0 && <p className="text-[11px] text-slate-500">{tr('The {n} smallest files are not on the map.', { n: num(d.left) })}</p>}
      <details className="text-[12px]">
        <summary className="cursor-pointer text-slate-400">{tr('The same, as a table')}</summary>
        <SavedTable name={tr('Map of the project')} className="mt-2 max-h-80 overflow-y-auto">
          <table className="w-full text-left text-[12px]">
            <thead><tr className="text-[11px] text-slate-500"><th className="py-1 pr-3 font-medium">{tr('Name')}</th><th className="pr-3 text-right font-medium">{tr('Lines')}</th><th className="text-right font-medium">{tr(HEAD[by])}</th></tr></thead>
            <tbody className="divide-y divide-ink-800">
              {entries.map((e) => (
                <tr key={e.path}>
                  <td className="break-all py-1 pr-3 font-mono text-slate-300">{e.folder ? <button type="button" className="text-left underline decoration-ink-600 underline-offset-2 hover:text-white" onClick={() => goTo(e.path)}>{e.name}/</button> : e.name}</td>
                  <td className="pr-3 text-right tabular-nums text-slate-400">{num(e.lines)}</td>
                  <td className="text-right tabular-nums text-slate-400">{figure(lens.value(e.files))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SavedTable>
      </details>
    </div>
  );
}

const HEAD = { risk: 'Risk, out of 100', covered: 'Lines covered (%)', tested: 'Code with a test (%)', changes: 'Changes' };
const figure = (v) => (v == null ? '—' : num(Math.round(v)));

/** Never so strong that the name written on it cannot be read. Nothing known is no colour at all. */
const shade = (by, part) => (part == null ? 'transparent' : accentRgb(COLOUR[by], 0.06 + 0.42 * Math.sqrt(Math.min(1, Math.max(0, part)))));

function says(by, v, days) {
  if (v == null) return tr('not measured');
  const n = num(Math.round(v));
  if (by === 'risk') return tr('risk {n} out of 100', { n });
  if (by === 'covered') return tr('{n}% covered', { n });
  if (by === 'tested') return v === 100 ? tr('has a test') : v === 0 ? tr('no test') : tr('{n}% has a test', { n });
  return v === 0 ? tr('not changed in {days} days', { days }) : v === 1 ? tr('changed once in {days} days', { days }) : tr('changed {n} times in {days} days', { n, days });
}

/** One file: how it stands, and who would feel a mistake in it. */
function FileFacts({ f, d }) {
  const res = useResource(`blast:${f.file}`, () => api.blastRadius(f.file), { interval: 0 });
  const facts = [
    tr('{n} lines', { n: num(f.lines) }), says('risk', f.risk), d.measured ? says('covered', f.covered) : says('tested', f.tested ? 100 : 0),
    says('changes', f.changes, d.days) + (f.changedAt ? ` (${tr('last {time}', { time: ago(f.changedAt) })})` : ''),
  ];
  return (
    <section aria-label={f.file} className="rounded-lg border border-ink-800 bg-ink-950/40 p-3 text-[12px]">
      <h4 className="flex items-start gap-1.5 break-all font-mono text-slate-200"><Icon name="file" />{f.file}</h4>
      <p className="mt-1 text-slate-400">{facts.join(' · ')}</p>
      <Resource {...res} rows={1} isEmpty={() => false}>
        {(b) => (b.dependentCount
          ? (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-slate-400">{b.dependentCount === 1 ? tr('A mistake here reaches 1 file') : tr('A mistake here reaches {n} files', { n: num(b.dependentCount) })}</summary>
              <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto break-all font-mono text-[11px] text-slate-400">{b.dependents.map((x) => <li key={x}>{x}</li>)}</ul>
              {b.dependentCount > b.dependents.length && <p className="text-[11px] text-slate-500">{tr('and {n} more', { n: num(b.dependentCount - b.dependents.length) })}</p>}
            </details>
          )
          : <p className="mt-1.5 text-slate-500">{tr('No other file uses it.')}</p>)}
      </Resource>
    </section>
  );
}

import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_LIVE_MS } from '../liveKeys.js';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import { failureText } from '../components/runs/failureWords.js';
import { RunStatus } from '../components/runs/pills.jsx';
import { runStatus } from '../components/runs/states.js';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

const SCORES = [
  ['total', 'Score'], ['review', 'Review'], ['security', 'Security'], ['regression', 'Regression'], ['test', 'Tests'], ['workbench', 'Boot check'],
];

/** The files a run touched. The diff is the truth; the tasks are what is left when a run stored none. */
export function filesOf(run) {
  const fromDiff = [...String(run?.diff || run?.pendingDiff || '').matchAll(/^diff --git a\/.+? b\/(.+)$/gm)].map((m) => m[1]);
  const files = fromDiff.length ? fromDiff : (run?.tasks || []).flatMap((t) => t.filesChanged || []);
  return [...new Set(files)].sort();
}

export function splitFiles(a, b) {
  const inA = new Set(filesOf(a));
  const inB = new Set(filesOf(b));
  return {
    onlyA: [...inA].filter((f) => !inB.has(f)),
    both: [...inA].filter((f) => inB.has(f)),
    onlyB: [...inB].filter((f) => !inA.has(f)),
  };
}

const minutes = (ms) => (ms == null ? null : Math.round(ms / 6000) / 10);
const sum = (a, b) => (a == null && b == null ? null : (a || 0) + (b || 0));

/**
 * Two runs side by side: "why did this one land and that one not", which used to mean opening both and
 * remembering the first.
 */
export default function Compare({ onNavigate }) {
  const list = useResource('iterations', () => api.iterations(250), { interval: SAFETY_NET_LIVE_MS });
  const runs = (list.data || []).filter((r) => r.status !== 'running');
  const [picked, setPicked] = useState({ a: null, b: null });
  // The two most recent ones: the question is nearly always about the last run.
  const a = picked.a ?? runs[1]?.id ?? null;
  const b = picked.b ?? runs[0]?.id ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Compare')} subtitle={tr('Pick two runs to see what changed between them.')} />
      <Resource {...list} isEmpty={() => runs.length < 2} emptyIcon="compare" emptyTitle={tr('Not enough runs yet')} emptyHint={tr('Two finished runs are needed for a comparison.')} rows={4}>
        {() => (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <Picker label={tr('First')} runs={runs} value={a} onChange={(id) => setPicked({ a: id, b })} />
              <button type="button" className="btn-ghost" onClick={() => setPicked({ a: b, b: a })} aria-label={tr('Swap')} title={tr('Swap')}><Icon name="compare" /></button>
              <Picker label={tr('Second')} runs={runs} value={b} onChange={(id) => setPicked({ a, b: id })} />
            </div>
            <Pair key={`${a}-${b}`} a={a} b={b} onNavigate={onNavigate} />
          </>
        )}
      </Resource>
    </div>
  );
}

const Picker = ({ label, runs, value, onChange }) => (
  <label className="min-w-0 flex-1 basis-56">
    <span className="stat-label">{label}</span>
    <select className="input mt-1 w-full" value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))}>
      {runs.map((r) => <option key={r.id} value={r.id}>#{r.id} · {runStatus(r.status)} · {r.planTitle || tr('no plan')}</option>)}
    </select>
  </label>
);

function Pair({ a, b, onNavigate }) {
  const first = useResource(`iteration:${a}`, () => api.iteration(a), { enabled: a != null });
  const second = useResource(`iteration:${b}`, () => api.iteration(b), { enabled: b != null });
  const [x, y] = [first.data, second.data];
  if (!x || !y) return <Resource {...(first.error ? first : second)} data={null} loading={!(first.error || second.error)} rows={6} />;

  const files = splitFiles(x, y);
  const landed = (r) => (r.tasks || []).filter((t) => t.status === 'done').length;
  const rows = [
    ...SCORES.map(([k, label]) => ({ label, a: x.scores?.[k], b: y.scores?.[k], better: 'high' })),
    { label: 'Tasks landed', a: landed(x), b: landed(y), better: 'high', of: [x.tasks?.length, y.tasks?.length] },
    { label: 'Files changed', a: x.filesChanged, b: y.filesChanged },
    { label: 'Lines added', a: x.additions, b: y.additions },
    { label: 'Lines removed', a: x.deletions, b: y.deletions },
    { label: 'Minutes', a: minutes(x.durationMs), b: minutes(y.durationMs), better: 'low' },
    { label: 'Tokens', a: sum(x.tokensIn, x.tokensOut), b: sum(y.tokensIn, y.tokensOut), better: 'low' },
  ];

  return (
    <>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[34rem] text-[12px]">
          <thead>
            <tr className="border-b border-ink-800 text-left align-top">
              <td className="w-40 px-4 py-3" />
              {[x, y].map((r, i) => (
                <th key={i} scope="col" className="px-4 py-3 font-normal">
                  <button type="button" className="text-left font-medium text-slate-200 hover:underline" onClick={() => onNavigate('iterations')}>#{r.id} {r.planTitle}</button>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <RunStatus status={r.status} />
                    {r.failure?.title && <span className="text-[11px] text-slate-500">{failureText(r.failure.title)}</span>}
                  </div>
                </th>
              ))}
              <th scope="col" className="w-28 px-4 py-3 text-right font-normal text-slate-500">{tr('Difference')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-ink-800/60 last:border-0">
                <th scope="row" className="px-4 py-2 text-left font-normal text-slate-400">{tr(r.label)}</th>
                {[r.a, r.b].map((v, i) => <td key={i} className="px-4 py-2 tabular-nums text-slate-200">{v == null ? '—' : v.toLocaleString()}{v != null && r.of?.[i] ? <span className="text-slate-500"> / {r.of[i]}</span> : null}</td>)}
                <td className="px-4 py-2 text-right tabular-nums"><Difference {...r} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Files title={tr('Only in the first')} files={files.onlyA} />
        <Files title={tr('In both')} files={files.both} />
        <Files title={tr('Only in the second')} files={files.onlyB} />
      </div>
    </>
  );
}

function Difference({ a, b, better }) {
  if (a == null || b == null) return <span className="text-slate-600">—</span>;
  const d = Math.round((b - a) * 10) / 10;
  if (!d) return <span className="text-slate-500">=</span>;
  const good = better && (d > 0) === (better === 'high');
  return <span className={!better ? 'text-slate-300' : good ? 'text-emerald-300' : 'text-rose-300'}>{d > 0 ? '+' : '−'}{Math.abs(d).toLocaleString()}</span>;
}

const Files = ({ title, files }) => (
  <section className="card p-3">
    <h3 className="text-[12px] font-medium text-slate-300">{title} <span className="tabular-nums text-slate-500">{files.length}</span></h3>
    {files.length
      ? <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto font-mono text-[11px] text-slate-400">{files.map((f) => <li key={f} className="truncate" title={f}>{f}</li>)}</ul>
      : <p className="mt-2 text-[11px] text-slate-500">{tr('No files')}</p>}
  </section>
);

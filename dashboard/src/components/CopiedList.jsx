import { t as tr } from '../i18n.js';
import { Pill } from './ui.jsx';

const TONE = { permissive: 'good', copyleft: 'bad', unknown: 'warn' };
const ASKS = { permissive: 'it can be used: keep its notice', copyleft: 'it asks for something in return', unknown: 'nobody knows what it allows' };

/** Pieces of code that somebody else wrote too: where they are here, and where they come from. */
export default function CopiedList({ found = [], marks = [] }) {
  const rows = [
    ...found.map((f) => ({ at: `${f.file}:${f.line}–${f.lastLine}`, from: `${f.from.name} ${f.from.version} · ${f.from.file}:${f.from.line}`, licence: f.from.licence, kind: f.from.kind })),
    ...marks.map((m) => ({ at: `${m.file}:${m.line}`, from: m.what === 'licence' ? null : m.text, licence: m.what === 'licence' ? m.text : null, kind: m.kind })),
  ];
  return (
    <ul className="max-h-80 divide-y divide-ink-800 overflow-y-auto">
      {rows.map((r) => (
        <li key={`${r.at} ${r.from} ${r.licence}`} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-body">
          <Pill asIs tone={TONE[r.kind]}>{r.licence || tr('licence unknown')}</Pill>
          <span className="min-w-0 flex-1 basis-56">
            <span className="block break-all font-mono text-slate-300">{r.at}</span>
            <span className="block break-words text-note text-slate-500">{r.from && `${r.from} — `}{tr(ASKS[r.kind])}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

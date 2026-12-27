import { useRef } from 'react';
import Icon from './Icon.jsx';
import { useToast } from './Toast.jsx';
import { chartImage, fileName, saveFile, tableRows, toCsv, toPng } from './saving.js';
import { t as tr } from '../i18n.js';

const CSV = 'text/csv;charset=utf-8';
const LINK = 'inline-flex min-w-6 items-center justify-center gap-1 rounded text-[11px] text-slate-500 hover:text-slate-200';

/** A table that can be taken away as a file. `name` is what the file is called. */
export function SavedTable({ name, className = '', children, ...rest }) {
  const box = useRef(null);
  return (
    <div>
      <div ref={box} className={`relative overflow-x-auto ${className}`} {...rest}>{children}</div>
      <div className="mt-1.5 flex justify-end">
        <button type="button" className={LINK} aria-label={tr('Save "{name}" as CSV', { name })} onClick={() => saveFile(fileName(name, 'csv'), toCsv(tableRows(box.current.querySelector('table'))), CSV)}>
          <Icon name="download" /> CSV
        </button>
      </div>
    </div>
  );
}

/** The two ways of taking a chart away: the picture for a slide, the figures for a spreadsheet. */
export function SaveChart({ chart, colourOf }) {
  const toast = useToast();
  const name = chart.title || tr('Chart');
  const image = async () => {
    try { saveFile(fileName(name, 'png'), await toPng(chartImage(chart, colourOf))); } catch { toast?.(tr('The image could not be made'), { type: 'error' }); }
  };
  const figures = () => {
    const rows = chart.kind === 'lines'
      ? [['', ...chart.series.map((s) => s.label || s.key)], ...chart.rows.map((r, i) => [r.ts ? new Date(r.ts).toISOString() : r.id ?? i + 1, ...chart.series.map((s) => r[s.key] ?? '')])]
      : [['', ''], ...chart.rows.map((r) => [r.label, r.value])];
    saveFile(fileName(name, 'csv'), toCsv(rows), CSV);
  };
  return (
    <div className="mt-1.5 flex justify-end gap-3">
      <button type="button" className={LINK} onClick={image} aria-label={tr('Save "{name}" as an image', { name })}><Icon name="download" /> {tr('Image')}</button>
      <button type="button" className={LINK} onClick={figures} aria-label={tr('Save "{name}" as CSV', { name })}>CSV</button>
    </div>
  );
}

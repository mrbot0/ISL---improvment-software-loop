import { getLocale } from '../i18n.js';
import { known, stretchesOf } from './charts/scale.js';

/** A file made here, offered to the browser as a download. */
export function saveFile(name, content, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileName = (title, ending) => `${String(title).normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'isl'}-${new Date().toISOString().slice(0, 10)}.${ending}`;

/**
 * Rows as a CSV that a spreadsheet opens. A text that begins like a formula gets a quote in front of it: the
 * words come from the code of the project and from models, and a spreadsheet would run them.
 */
export function toCsv(rows) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    const safe = typeof v !== 'number' && /^[=+\-@\t\r]/.test(s) && !/^-?[\d.,\s]+%?$/.test(s) ? `'${s}` : s;
    return /[",;\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The colours of the page are names; an image needs what they are worth now. */
function resolver() {
  const probe = document.createElement('span');
  document.body.append(probe);
  return { of: (colour) => { probe.style.color = ''; probe.style.color = colour; return getComputedStyle(probe).color || colour; }, done: () => probe.remove() };
}

/**
 * The image of a chart, drawn again from its figures: a picture of the page would have its fonts cut and no title.
 * @param {{ kind: 'lines'|'bars', title: string, rows: object[], series?: object[], max?: number, ticks?: number[], places?: number[], names?: object[], goal?: object, format?: Function }} chart
 * @returns {{ svg: string, width: number, height: number }}
 */
export function chartImage({ kind, title, rows, series = [], max, ticks = [], places = [], names = [], goal, format }, colourOf) {
  const colours = resolver();
  try {
    const [paper, ink, soft, line] = ['--ink-900', '--content-strong', '--slate-400', '--ink-700'].map((v) => colours.of(`rgb(var(${v}))`));
    const width = 960;
    const text = (x, y, s, { size = 14, fill = soft, anchor = 'start', weight = 400 } = {}) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${esc(fill)}" text-anchor="${anchor}">${esc(s)}</text>`;
    const paint = (accent) => colours.of(colourOf(accent));
    const show = (v) => Number(v || 0).toLocaleString(getLocale(), { maximumFractionDigits: 1 });
    let body = '';
    let height;
    if (kind === 'lines') {
      height = 460;
      const left = 24 + 8 * Math.max(...ticks.map((v) => format(v).length));
      const x = (i) => left + places[i] * (930 - left);
      const y = (v) => 380 - (Math.min(max, Math.max(0, v)) / max) * 300;
      body += ticks.map((v) => `<line x1="${left}" x2="930" y1="${y(v)}" y2="${y(v)}" stroke="${line}"/>${text(left - 8, y(v) + 4, format(v), { anchor: 'end', size: 12 })}`).join('');
      if (goal) body += `<line x1="${left}" x2="930" y1="${y(goal.value)}" y2="${y(goal.value)}" stroke="${ink}" stroke-dasharray="6 4"/>${text(930, y(goal.value) - 6, `${goal.label}: ${format(goal.value)}`, { anchor: 'end', size: 12, fill: ink })}`;
      body += series.flatMap((s) => {
        const values = rows.map((r) => known(r[s.key]));
        return stretchesOf(values).map((part) => (part.length > 1
          ? `<polyline fill="none" stroke="${paint(s.accent)}" stroke-width="2.5" points="${part.map((i) => `${x(i)},${y(values[i])}`).join(' ')}"/>`
          : `<circle cx="${x(part[0])}" cy="${y(values[part[0]])}" r="4" fill="${paint(s.accent)}"/>`));
      }).join('');
      body += names.map((n) => text(x(n.i), 402, n.text, { size: 12, anchor: rows.length < 2 ? 'middle' : n.i === 0 ? 'start' : n.last ? 'end' : 'middle' })).join('');
      body += series.map((s, i) => `<rect x="${60 + i * 220}" y="426" width="12" height="12" fill="${paint(s.accent)}"/>${text(78 + i * 220, 437, s.label || s.key, { size: 13 })}`).join('');
    } else {
      height = 80 + rows.length * 34;
      const top = max ?? Math.max(1, ...rows.map((r) => Number(r.value) || 0));
      body = rows.map((r, i) => {
        const y = 64 + i * 34;
        return `${text(270, y + 16, String(r.label).slice(0, 34), { anchor: 'end' })}<rect x="284" y="${y}" width="${Math.max(2, (Math.min(top, Number(r.value) || 0) / top) * 540)}" height="22" rx="3" fill="${paint(r.accent)}"/>${text(930, y + 16, r.shown ?? show(r.value), { anchor: 'end', fill: ink })}`;
      }).join('');
    }
    return {
      width, height,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui, 'Segoe UI', sans-serif"><rect width="100%" height="100%" fill="${paper}"/>${text(30, 38, title || 'ISL', { size: 19, fill: ink, weight: 600 })}${body}</svg>`,
    };
  } finally { colours.done(); }
}

/** An SVG as a PNG, twice as large so that it is sharp on paper and on a slide. */
export async function toPng({ svg, width, height }) {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: width * 2, height: height * 2 });
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((done, fail) => { canvas.toBlob((b) => (b ? done(b) : fail(new Error('no image'))), 'image/png'); });
}

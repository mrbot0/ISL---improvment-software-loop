import { getLocale } from '../i18n.js';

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

/** What a table on the page says. A button counts only where there is nothing else to read, as in a name one can press. */
export function tableRows(table) {
  const read = (el, buttons) => [...el.childNodes].map((n) => {
    if (n.nodeType === 3) return n.textContent;
    if (n.nodeName === 'SELECT') return n.selectedOptions[0]?.textContent || '';
    if (n.nodeName === 'INPUT') return n.type === 'checkbox' ? '' : n.value;
    return n.nodeName === 'svg' || (n.nodeName === 'BUTTON' && !buttons) ? '' : read(n, buttons);
  }).join(' ');
  const words = (td) => (read(td, false).trim() || read(td, true)).replace(/\s+/g, ' ').trim();
  return [...table.querySelectorAll('tr')].map((tr) => [...tr.children].map(words)).filter((r) => r.some(Boolean));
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
 * @param {{ kind: 'lines'|'bars', title: string, rows: object[], series?: object[], max?: number, ends?: string[] }} chart
 * @returns {{ svg: string, width: number, height: number }}
 */
export function chartImage({ kind, title, rows, series = [], max, ends }, colourOf) {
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
      const top = max ?? Math.max(1, ...rows.flatMap((r) => series.map((s) => Number(r[s.key]) || 0)));
      const x = (i) => 60 + (rows.length < 2 ? 435 : (i / (rows.length - 1)) * 870);
      const y = (v) => 380 - (Math.min(top, Math.max(0, Number(v) || 0)) / top) * 300;
      body += [0, 0.5, 1].map((f) => `<line x1="60" x2="930" y1="${y(top * f)}" y2="${y(top * f)}" stroke="${line}"/>${text(52, y(top * f) + 5, show(top * f), { anchor: 'end', size: 12 })}`).join('');
      body += series.map((s) => `<polyline fill="none" stroke="${paint(s.accent)}" stroke-width="2.5" points="${rows.map((r, i) => `${x(i)},${y(r[s.key])}`).join(' ')}"/>`).join('');
      if (ends) body += text(60, 406, ends[0], { size: 12 }) + (rows.length > 1 ? text(930, 406, ends[1], { size: 12, anchor: 'end' }) : '');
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

/**
 * A spreadsheet file, written here. An `.xlsx` is a zip of a few XML pages: a library for that weighs more than
 * the whole page that would use it, and the figures would pass through somebody else's code.
 *
 * What it gives over a CSV: numbers and dates are numbers and dates whatever the language of the computer, and the
 * first row stays in sight. Words are written as words, so one that begins with `=` is never worked out as a formula.
 */
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip whose files are not squeezed: a table is small, and this way there is nothing to get wrong. */
export function zip(files) {
  const enc = new TextEncoder();
  const parts = [], index = [];
  let at = 0;
  for (const [name, text] of files) {
    const path = enc.encode(name), body = enc.encode(text), crc = crc32(body);
    // Version, flags (names in UTF-8), no compression, a fixed date (1 January 1980), then the sizes.
    const common = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [body.length, 4], [body.length, 4], [path.length, 2], [0, 2]];
    const head = number([[0x04034b50, 4], ...common]);
    index.push(number([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), path);
    parts.push(head, path, body);
    at += head.length + path.length + body.length;
  }
  const size = index.reduce((n, p) => n + p.length, 0);
  const all = [...parts, ...index, number([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2]])];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of all) { out.set(p, to); to += p.length; }
  return out;
}
function number(fields) {
  const out = new Uint8Array(fields.reduce((n, [, size]) => n + size, 0));
  let at = 0;
  for (const [value, size] of fields) for (let i = 0; i < size; i++) out[at++] = (value >>> (8 * i)) & 0xff;
  return out;
}

// Control characters are not allowed in XML at all, not even written as a code.
// eslint-disable-next-line no-control-regex
const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const column = (i) => (i < 26 ? '' : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
/** Days since 1899, in the time zone of who reads it: a spreadsheet has no other notion of a date. */
const serial = (d) => (d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000 + 25_569;
const LONGEST = 32_767; // characters in a cell: over this the file does not open

function cell(value, ref, head) {
  if (value == null || value === '') return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : `<c r="${ref}" s="2"><v>${serial(value)}</v></c>`;
  if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${ref}"><v>${value}</v></c>` : '';
  return `<c r="${ref}" t="inlineStr"${head ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(String(value).slice(0, LONGEST))}</t></is></c>`;
}
const wide = (v) => (v instanceof Date ? 17 : String(v ?? '').length);

/** @param {string} title the name of the sheet  @param {Array<Array<string|number|Date|null>>} rows the first one is the heads */
export function toXlsx(title, rows) {
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = 'http://schemas.openxmlformats.org';
  const name = xml(String(title).replace(/[\\/?*[\]:']/g, ' ').trim().slice(0, 31) || 'ISL');
  const widths = (rows[0] || []).map((_, i) => Math.min(60, Math.max(8, ...rows.slice(0, 200).map((r) => wide(r[i]) + 2))));
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="22" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `${HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, `${column(x)}${y + 1}`, y === 0)).join('')}</row>`).join('')}</sheetData></worksheet>`],
  ]);
}
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

/** Max characters of extracted text we keep per document (bounds DB + LLM cost). */
export const MAX_DOC_CHARS = 200_000;

const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.text', '.rst', '.adoc', '.asciidoc', '.mdx']);
export const DOC_EXTENSIONS = new Set([...TEXT_EXT, '.pdf', '.docx', '.doc', '.odt']);

export function classify(ext) {
  const e = ext.toLowerCase();
  if (e === '.md' || e === '.markdown' || e === '.mdx') return 'md';
  if (e === '.pdf') return 'pdf';
  if (e === '.docx') return 'docx';
  if (e === '.doc') return 'doc';
  if (e === '.odt') return 'odt';
  if (e === '.rst') return 'rst';
  if (e === '.adoc' || e === '.asciidoc') return 'adoc';
  if (e === '.txt' || e === '.text') return 'txt';
  return 'other';
}

/** First markdown/asciidoc heading, or the file name, as a human title. */
function deriveTitle(text, fallback) {
  const m = String(text || '').match(/^\s*#{1,3}\s+(.+)$/m) || String(text || '').match(/^(.+)\n[=-]{3,}\s*$/m);
  return (m && m[1].trim().slice(0, 120)) || fallback;
}

const clip = (s) => {
  const t = String(s || '').replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n');
  return t.length > MAX_DOC_CHARS ? t.slice(0, MAX_DOC_CHARS) + '\n\n…[truncated]' : t;
};

const MOST_OPENED = 100_000_000;
/**
 * A Word document is an archive, and a few megabytes can hold thousands of times as many. Each part is opened here with a
 * limit before the library opens them all without one. What it declares is not believed, and one that is not written as
 * it should be is not opened: the library could find in it a part that was not seen here.
 */
export function opensWithin(zip, most) {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) return true; // not an archive: the library says so
  let left = most;
  try {
    let at = zip.readUInt32LE(end + 16);
    const parts = zip.readUInt16LE(end + 10);
    // On one disk, all its parts counted, and the list of them right before its end.
    if (zip.readUInt32LE(end + 4) !== 0 || zip.readUInt16LE(end + 8) !== parts || parts === 0xffff || at + zip.readUInt32LE(end + 12) !== end) return false;
    for (let n = parts; n > 0; n--) {
      const local = zip.readUInt32LE(at + 42);
      if (zip.readUInt32LE(at) !== 0x02014b50 || zip.readUInt32LE(local) !== 0x04034b50) return false;
      const size = zip.readUInt32LE(at + 20);
      const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const part = zip.subarray(from, from + size);
      const packed = zip.readUInt16LE(at + 10);
      if (part.length !== size || ![0, 8].includes(packed)) return false;
      left -= packed === 8 ? zlib.inflateRawSync(part, { maxOutputLength: Math.max(1, left) }).length : part.length;
      if (left <= 0) return false;
      at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    }
    return at === end;
  } catch { return false; } // too big, or not an archive after all
}

/**
 * Extract plain text from a document. Never throws — a failed extraction returns
 * `{ error }` so ingestion can record it and move on.
 */
export async function extractText(absPath) {
  const stat = fs.statSync(absPath);
  return { mtime: stat.mtimeMs, ...(await extractBuffer(fs.readFileSync(absPath), path.basename(absPath))) };
}

/** The same, for a document that is not a file here: its content, and the name that says what it is. */
export async function extractBuffer(buffer, name) {
  const ext = path.extname(name);
  const type = classify(ext);
  const hash = crypto.createHash('sha1').update(buffer).digest('hex');
  const base = { type, size: buffer.length, hash };

  try {
    let text = '';
    if (TEXT_EXT.has(ext.toLowerCase())) {
      text = buffer.toString('utf8');
    } else if (type === 'pdf') {
      // pdf-parse v2 is ESM-only, publishes no `./lib/*` subpath and has no default export: it
      // exports a PDFParse class. The v1-shaped call this replaces threw on import, so every PDF
      // was stored empty. `pages[].text` is preferred over `parsed.text` because the latter
      // interleaves "-- 1 of 38 --" markers, which a model reads as content inside the corpus.
      const { PDFParse } = await import('pdf-parse');
      const parser = new PDFParse({ data: buffer });
      try {
        const parsed = await parser.getText();
        text = Array.isArray(parsed?.pages)
          ? parsed.pages.map((p) => p?.text || '').join('\n')
          : parsed?.text || '';
      } finally {
        // Releases the pdf.js worker. Without it a folder of PDFs leaks one per document, and the
        // supervisor restarting on an out-of-memory would be the only thing to notice.
        try {
          await parser.destroy();
        } catch {
          /* already torn down */
        }
      }
    } else if (type === 'docx') {
      if (!opensWithin(buffer, MOST_OPENED)) return { ...base, error: 'It is too big once it is opened, or it is damaged', text: '', chars: 0, title: name };
      const mammoth = await import('mammoth');
      const { value } = await mammoth.extractRawText({ buffer });
      text = value || '';
    } else if (type === 'doc' || type === 'odt') {
      // Legacy binary Word / ODT: no pure-JS extractor bundled. Best-effort strings.
      text = buffer
        .toString('latin1')
        .replace(/[^\x09\x0a\x0d\x20-\x7e]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (text.length < 40) return { ...base, error: `Unsupported binary format (${type}) — install LibreOffice for full extraction`, text: '', chars: 0, title: name };
    } else {
      text = buffer.toString('utf8');
    }
    const clipped = clip(text);
    return { ...base, text: clipped, chars: clipped.length, title: deriveTitle(clipped, name) };
  } catch (err) {
    return { ...base, error: err.message, text: '', chars: 0, title: name };
  }
}

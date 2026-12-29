import { expect, it } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { crc32, toXlsx, zip } from './xlsx.js';

/** The files of a zip, read as anybody else would: from the index at the end. */
function unzip(bytes) {
  const b = Buffer.from(bytes);
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const files = {};
  let at = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    const [how, crc, size, name, extra, note, head] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 16), b.readUInt32LE(at + 20), b.readUInt16LE(at + 28), b.readUInt16LE(at + 30), b.readUInt16LE(at + 32), b.readUInt32LE(at + 42)];
    const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28);
    const body = b.subarray(from, from + size);
    expect(crc32(body)).toBe(crc);
    files[b.toString('utf8', at + 46, at + 46 + name)] = (how ? inflateRawSync(body) : body).toString('utf8');
    at += 46 + name + extra + note;
  }
  return files;
}
const sheet = (rows, title = 'Runs') => { const f = unzip(toXlsx(title, rows)); return { ...f, page: new DOMParser().parseFromString(f['xl/worksheets/sheet1.xml'], 'application/xml') }; };

it('makes a zip that can be read back', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926); // the value every description of this sum gives
  expect(unzip(zip([['a.txt', 'one'], ['b/è.txt', 'più']]))).toEqual({ 'a.txt': 'one', 'b/è.txt': 'più' });
});

it('keeps numbers as numbers, dates as dates and words as words', () => {
  const { page } = sheet([['Name', 'Cost', 'When'], ['=1+1', 12.5, new Date(2026, 0, 2, 12)], ['a & <b>', null, new Date(NaN)]]);
  const cells = Object.fromEntries([...page.querySelectorAll('c')].map((c) => [c.getAttribute('r'), [c.getAttribute('t'), c.textContent]]));
  expect(cells.A2).toEqual(['inlineStr', '=1+1']); // words, so nothing is worked out
  expect(cells.B2).toEqual([null, '12.5']);
  expect(cells.C2).toEqual([null, '46024.5']);
  expect(cells.A3).toEqual(['inlineStr', 'a & <b>']);
  expect(cells.B3 ?? cells.C3).toBeUndefined();
  expect(page.querySelector('parsererror')).toBeNull();
});

it('leaves out what an XML page cannot hold, and shortens the name of the sheet', () => {
  const f = sheet([['bell\u0007 and null\u0000']], 'Who did: what [on] this / installation, since ever');
  expect(f.page.querySelector('t').textContent).toBe('bell and null');
  expect(/<sheet name="([^"]*)"/.exec(f['xl/workbook.xml'])[1]).toHaveLength(31);
});

it('goes past the column Z', () => {
  const { page } = sheet([Array.from({ length: 28 }, (_, i) => `c${i}`)]);
  expect([...page.querySelectorAll('c')].at(-1).getAttribute('r')).toBe('AB1');
});

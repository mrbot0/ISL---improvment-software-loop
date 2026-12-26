import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { qrCode, qrPath } from './qr.js';

const print = (rows) => createHash('sha256').update(rows.map((r) => r.join('')).join('\n')).digest('hex');

describe('the QR code', () => {
  // Made by another program (segno 1.6, level M, bytes), module by module.
  it.each([
    ['otpauth://totp/ISL:ann%40example.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ISL', 2, 41, 'daa689bc09f6159e460e7e041eea89888af8449736d46b591c1e5709a9a54e86'],
    ['ISL', 0, 21, '525d4da51e6ae4da6b524ba1a4635abb93458cb3e00240cdd9dd9caf29180ad6'],
    ['x'.repeat(300), 5, 69, '7f9032829c49bb37a3892d610787b3c0fe01ada55c942c44dccf1cd5cdd1dfcd'],
  ])('is the one everybody else draws', (text, mask, side, wanted) => {
    const rows = qrCode(text, { mask });
    expect(rows.length).toBe(side);
    expect(print(rows)).toBe(wanted);
  });

  it('chooses one of the eight masks by itself, and says when a text is too long', () => {
    const text = 'otpauth://totp/ISL';
    const own = print(qrCode(text));
    expect(Array.from({ length: 8 }, (_, mask) => print(qrCode(text, { mask })))).toContain(own);
    expect(qrCode('x'.repeat(667))).toBeNull();
    expect(qrCode('x'.repeat(666)).length).toBe(97);
  });

  it('becomes one drawing', () => expect(qrPath([[1, 0], [0, 1]])).toBe('M0 0h1v1h-1zM1 1h1v1h-1z'));
});

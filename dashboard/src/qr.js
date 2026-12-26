/**
 * A QR code from a text, drawn here so that the key of the second factor is never sent to anybody who draws one.
 * ISO/IEC 18004: bytes, correction level M, versions 1 to 20 (666 bytes). `qr.test.js` compares it with codes
 * made by another program.
 */
const EC_EACH = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];
const MOST = 20;

/* ------------------------------- the numbers ------------------------------- */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x << 1 ^ (x & 128 ? 0x11d : 0); }
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function correction(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) gen = [...gen, 0].map((c, j) => c ^ times(gen[j - 1] || 0, EXP[i]));
  const rest = new Uint8Array(n);
  for (const b of data) {
    const lead = b ^ rest[0];
    rest.copyWithin(0, 1);
    rest[n - 1] = 0;
    for (let j = 0; j < n; j++) rest[j] ^= times(gen[j + 1], lead);
  }
  return rest;
}

/** How many modules are left for the bits, once the fixed patterns have taken theirs. */
function roomFor(version) {
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const n = Math.floor(version / 7) + 2;
    bits -= (25 * n - 10) * n - 55;
    if (version >= 7) bits -= 36;
  }
  return bits;
}
const wordsIn = (v) => Math.floor(roomFor(v) / 8);
const dataWords = (v) => wordsIn(v) - EC_EACH[v] * BLOCKS[v];

/* ---------------------------------- the data -------------------------------- */

function wordsOf(bytes, version) {
  const bits = [];
  const put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push(value >> i & 1); };
  put(4, 4); // bytes
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const room = dataWords(version) * 8;
  put(0, Math.min(4, room - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((n, b) => n << 1 | b, 0));
  for (let pad = 0xec; data.length < room / 8; pad ^= 0xec ^ 0x11) data.push(pad);

  // In blocks, the longer ones last, and then one word from each in turn.
  const n = BLOCKS[version];
  const short = Math.floor(data.length / n);
  const longer = data.length % n;
  const blocks = [];
  for (let i = 0, at = 0; i < n; i++) { const size = short + (i >= n - longer ? 1 : 0); blocks.push(data.slice(at, at + size)); at += size; }
  const ecs = blocks.map((b) => correction(b, EC_EACH[version]));
  const out = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < EC_EACH[version]; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

/* --------------------------------- the drawing ------------------------------ */

const MASKS = [
  (r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2,
  (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2,
];

function centres(version, size) {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => size - 7 - (n - 2 - i) * step)];
}

/** What is the same in every code of this size, and where it is. */
function frame(version) {
  const size = version * 4 + 17;
  const on = Array.from({ length: size }, () => new Uint8Array(size));
  const fixed = Array.from({ length: size }, () => new Uint8Array(size));
  const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < size && c < size) { on[r][c] = v ? 1 : 0; fixed[r][c] = 1; } };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [r, c] of [[3, 3], [3, size - 4], [size - 4, 3]]) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(r + y, c + x, d !== 2 && d !== 4); }
  }
  const at = centres(version, size);
  for (const r of at) {
    for (const c of at) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(r + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
  }
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = rest << 1 ^ (rest >> 11) * 0x1f25;
    const bits = version << 12 | rest;
    for (let i = 0; i < 18; i++) { const [a, b] = [size - 11 + i % 3, Math.floor(i / 3)]; set(a, b, bits >> i & 1); set(b, a, bits >> i & 1); }
  }
  return { size, on, fixed, set };
}

function writeFormat({ size, set }, mask) {
  const data = 0 << 3 | mask; // 0 is level M
  let rest = data;
  for (let i = 0; i < 10; i++) rest = rest << 1 ^ (rest >> 9) * 0x537;
  const bits = (data << 10 | rest) ^ 0x5412;
  const bit = (i) => bits >> i & 1;
  for (let i = 0; i <= 5; i++) set(i, 8, bit(i));
  set(7, 8, bit(6)); set(8, 8, bit(7)); set(8, 7, bit(8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, bit(i));
  for (let i = 0; i < 8; i++) set(8, size - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) set(size - 15 + i, 8, bit(i));
  set(size - 8, 8, 1);
}

/** The lower the better: long rows of one colour, squares, and what looks like a corner confuse the camera. */
function penalty(on, size) {
  let p = 0;
  let dark = 0;
  const lines = [...on.map((r) => [...r]), ...Array.from({ length: size }, (_, c) => on.map((r) => r[c]))];
  for (const line of lines) {
    for (let i = 0, run = 0; i < size; i++) { run = i && line[i] === line[i - 1] ? run + 1 : 1; if (run === 5) p += 3; else if (run > 5) p++; }
    const s = line.join('');
    for (const corner of ['10111010000', '00001011101']) for (let i = s.indexOf(corner); i >= 0; i = s.indexOf(corner, i + 1)) p += 40;
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      dark += on[r][c];
      if (r && c && on[r][c] === on[r - 1][c] && on[r][c] === on[r][c - 1] && on[r][c] === on[r - 1][c - 1]) p += 3;
    }
  }
  return p + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
}

/**
 * @returns {number[][]|null} the rows, 1 where it is dark, without the white border; null when the text is too long
 */
export function qrCode(text, { mask = null } = {}) {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= MOST && dataWords(version) * 8 < 4 + (version < 10 ? 8 : 16) + bytes.length * 8) version++;
  if (version > MOST) return null;

  const words = wordsOf(bytes, version);
  const f = frame(version);
  writeFormat(f, 0); // takes its places
  const cells = [];
  for (let right = f.size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5; // the column of the dashes
    for (let i = 0; i < f.size; i++) {
      const r = (right + 1 & 2) === 0 ? f.size - 1 - i : i;
      for (const c of [right, right - 1]) if (!f.fixed[r][c]) cells.push([r, c]);
    }
  }
  const drawn = (m) => {
    writeFormat(f, m);
    cells.forEach(([r, c], i) => { f.on[r][c] = ((words[i >> 3] ?? 0) >> (7 - (i & 7)) & 1) ^ (MASKS[m](r, c) === 0 ? 1 : 0); });
    return f.on.map((row) => [...row]);
  };
  if (mask !== null) return drawn(mask);
  let best = null;
  for (let m = 0; m < 8; m++) { const on = drawn(m); const p = penalty(on, f.size); if (!best || p < best.p) best = { p, on }; }
  return best.on;
}

/** The dark modules as one path, for an SVG whose unit is a module. */
export const qrPath = (rows) => rows.map((row, y) => row.map((v, x) => (v ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('');

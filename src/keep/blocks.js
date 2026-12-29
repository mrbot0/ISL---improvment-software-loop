import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';

/**
 * A FILE IN PIECES, each one closed.
 *
 * A database changes a few pages at a time, so only the pieces that changed travel. The name of a piece says whether two
 * are the same and nothing of what is in them; what is in them is closed with a key made from ISL_SECRET_KEY, so whoever
 * looks after PostgreSQL, or has a copy of it, reads nothing.
 */
export const PIECE = 64 * 1024;
export const NAME = 16;

/** @param {string} secret  ISL_SECRET_KEY as it is written */
export function boxFor(secret) {
  const from = crypto.createHash('sha256').update(secret.trim()).digest();
  const key = (what) => Buffer.from(crypto.hkdfSync('sha256', from, '', `ISL copy: ${what}`, 32));
  const [names, body] = [key('names'), key('body')];
  return {
    /** Which key this is, for who has to choose between the one of now and the one before. */
    id: crypto.createHmac('sha256', names).update('which key').digest('hex').slice(0, 16),
    nameOf: (piece) => crypto.createHmac('sha256', names).update(piece).digest().subarray(0, NAME),
    /** @param {string} what  what it is: closed as one thing, it does not open as another */
    close(plain, what) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', body, iv);
      c.setAAD(Buffer.from(what));
      const closed = Buffer.concat([c.update(zlib.deflateRawSync(plain, { level: 3 })), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), closed]);
    },
    /** @returns {Buffer | null} */
    open(closed, what, most = PIECE) {
      try {
        const d = crypto.createDecipheriv('aes-256-gcm', body, closed.subarray(0, 12), { authTagLength: 16 });
        d.setAAD(Buffer.from(what));
        d.setAuthTag(closed.subarray(12, 28));
        return zlib.inflateRawSync(Buffer.concat([d.update(closed.subarray(28)), d.final()]), { maxOutputLength: most });
      } catch { return null; }
    },
  };
}

/** The pieces of a file, in order. */
export function* piecesOf(file) {
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const piece = Buffer.alloc(PIECE);
      let have = 0;
      for (let n; have < PIECE && (n = fs.readSync(fd, piece, have, PIECE - have, null)) > 0;) have += n;
      if (!have) return;
      yield piece.subarray(0, have);
      if (have < PIECE) return;
    }
  } finally { fs.closeSync(fd); }
}

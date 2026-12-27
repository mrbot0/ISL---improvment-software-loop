import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

/**
 * ANSWERS THAT TRAVEL SMALLER.
 *
 * The files of the dashboard shrink to a quarter, and so do the lists. The files are compressed once and kept; an
 * answer of the API is compressed only for who is on another machine, because on this one the wire costs nothing.
 */
const TOOLS = {
  br: promisify((buf, done) => zlib.brotliCompress(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }, done)),
  gzip: promisify((buf, done) => zlib.gzip(buf, { level: 6 }, done)),
};
const WORTH_IT = 1024;
const TYPES = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', json: 'application/json; charset=utf-8' };

/** Nothing in front of us and the same machine at the other end. */
const isHere = (req) => /^(?:::1|(?:::ffff:)?127\.\d+\.\d+\.\d+)$/.test(req.socket.remoteAddress || '') && !req.headers['x-forwarded-for'] && !req.headers.forwarded;

/**
 * The files of a build, whose names change with what is in them: they can be kept by the browser for ever, and a name
 * that is not there any more is a 404 and not the first page of the dashboard.
 */
export function builtFiles(dist) {
  const made = new Map(); // name and encoding → what is sent
  return async (req, res, next) => {
    const name = /^\/assets\/([\w.-]+\.(\w+))$/.exec(req.path);
    if (!name || !['GET', 'HEAD'].includes(req.method)) return next();
    const file = path.join(dist, 'assets', name[1]);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat?.isFile()) return res.status(404).type('text').send('This file belongs to another version of the dashboard. Reload the page.');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    // The smaller of those the browser takes: browsers name them in no order of merit.
    const how = TYPES[name[2]] && stat.size >= WORTH_IT && ['br', 'gzip'].find((e) => req.acceptsEncodings(e));
    if (!how) return next();
    try {
      const key = `${name[1]}|${stat.mtimeMs}|${how}`;
      if (!made.has(key)) {
        for (const old of made.keys()) if (old.startsWith(`${name[1]}|`) && !old.startsWith(`${name[1]}|${stat.mtimeMs}|`)) made.delete(old);
        made.set(key, fs.promises.readFile(file).then(TOOLS[how]));
      }
      const body = await made.get(key).catch((err) => { made.delete(key); throw err; });
      res.setHeader('Content-Type', TYPES[name[2]]);
      res.setHeader('Content-Encoding', how);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', body.length);
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch (err) { return next(err); }
  };
}

/** Compresses the JSON answers for who is far. Sign-in is left out: a secret and a text sent by others must not be compressed together. */
export function smallAnswers(req, res, next) {
  if (isHere(req) || !/^\/api\/(?!auth\/|admin\/)/.test(req.path)) return next();
  if (!req.acceptsEncodings('gzip')) return next();
  const plain = res.json.bind(res);
  res.json = (data) => {
    const text = JSON.stringify(data);
    if (text === undefined || text.length < WORTH_IT) return plain(data);
    const send = (body, encoding) => {
      if (res.headersSent || res.destroyed) return;
      res.setHeader('Content-Type', TYPES.json);
      res.setHeader('Vary', 'Accept-Encoding');
      if (encoding) res.setHeader('Content-Encoding', encoding);
      res.setHeader('Content-Length', body.length);
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    TOOLS.gzip(Buffer.from(text)).then((body) => send(body, 'gzip'), () => send(Buffer.from(text)));
    return res;
  };
  next();
}

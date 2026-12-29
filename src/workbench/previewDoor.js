import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { server as serverCfg } from '../config.js';
import { log } from '../logger.js';
import { SESSION_COOKIES, parseCookies } from '../platform/authMiddleware.js';
import { typeOf } from './looks.js';

/**
 * THE DOOR OF THE PREVIEWS.
 *
 * The application of a preview listens on this computer only. Who opens it comes in through here, with an address of its
 * own for each preview (`<id>.localhost`, or a name of the company) and a key that is in the link.
 *
 * What is behind it is code nobody may have read yet, opened in the browser of a person who is signed in to ISL. So it
 * has another name than ISL and never receives its cookies; it is told to talk to itself only; and what it answers cannot
 * set a cookie for the names around it.
 */
const lg = log.for('preview');
const KEY = 'isl-key', COOKIE = 'isl-preview';
const ALONE = "connect-src 'self'; form-action 'self'; frame-src 'self'; object-src 'none'";
const NOT_PASSED = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection', 'te', 'trailer', 'strict-transport-security', 'clear-site-data']);

const OURS = new Set([COOKIE, ...SESSION_COOKIES]);
const nameOf = (part) => part.split('=')[0].trim();

const same = (a, b) => { const [x, y] = [a, b].map((s) => crypto.createHash('sha256').update(String(s)).digest()); return crypto.timingSafeEqual(x, y); };
const idOf = (req) => String(req.headers.host || '').split(':')[0].split('.')[0].toLowerCase();
const mayEnter = (req, p) => same(parseCookies(req.headers.cookie)[COOKIE] ?? '', p.key);

/** The headers for the application: as they came, without what is ISL's. */
function passed(raw) {
  const out = [];
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i].toLowerCase();
    if (name === 'cookie') {
      const rest = raw[i + 1].split(';').map((c) => c.trim()).filter((c) => c && !OURS.has(nameOf(c)));
      if (rest.length) out.push(raw[i], rest.join('; '));
    } else out.push(raw[i], raw[i + 1]);
  }
  return out;
}
/** What it answers: its cookies stay on its own address. */
function given(headers) {
  const out = Object.fromEntries(Object.entries(headers).filter(([k]) => !NOT_PASSED.has(k)));
  // Taken apart as a browser does: ` Domain =x` is a domain for it too.
  if (out['set-cookie']) out['set-cookie'] = [out['set-cookie']].flat().map((c) => c.split(';')).filter(([pair]) => !OURS.has(nameOf(pair))).map(([pair, ...more]) => [pair, ...more.filter((a) => nameOf(a).toLowerCase() !== 'domain')].join(';'));
  out['content-security-policy'] = [headers['content-security-policy'], ALONE].flat().filter(Boolean);
  out['x-robots-tag'] = 'noindex';
  return out;
}

function sayPlainly(res, status, english, italian) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
  res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>ISL</title><body style="font:16px/1.5 system-ui;max-width:34rem;margin:15vh auto;padding:0 1rem"><p>${english}</p><p lang="it" style="color:#666">${italian}</p>`);
}

const sendFile = (req, res, file) => {
  res.writeHead(200, given({ 'content-type': typeOf(file), 'cache-control': 'no-cache' }));
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
};

function answer(req, res, find) {
  const p = find(idOf(req));
  if (!p) { sayPlainly(res, 404, 'This preview is closed. Open it again from ISL.', 'Questa anteprima è chiusa. Riaprila da ISL.'); return; }
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400).end(); return; }
  if (url.searchParams.has(KEY) && same(url.searchParams.get(KEY), p.key)) {
    url.searchParams.delete(KEY);
    res.writeHead(302, { location: `/${url.pathname.replace(/^\/+/, '')}${url.search}`, 'set-cookie': `${COOKIE}=${p.key}; Path=/; HttpOnly; SameSite=Lax`, 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' }).end();
    return;
  }
  if (!mayEnter(req, p)) { sayPlainly(res, 403, 'This address needs the whole link. Copy it from ISL.', 'Per questo indirizzo serve il link intero. Copialo da ISL.'); return; }
  p.used = Date.now();

  const reads = req.method === 'GET' || req.method === 'HEAD';
  let rel = null;
  try { rel = decodeURIComponent(url.pathname); } catch { /* not the name of a file */ }
  const file = reads && p.files && rel != null ? p.files(rel) ?? p.files(path.join(rel, 'index.html')) : null;
  if (file) { sendFile(req, res, file); return; }
  // An address of the interface is not a file: its own page opens, and works out what to show.
  const page = reads && p.files && /text\/html/.test(req.headers.accept || '') ? p.files('index.html') : null;
  if (p.port) { pass(req, res, p, page); return; }
  if (page) { sendFile(req, res, page); return; }
  res.writeHead(404).end();
}

function pass(req, res, p, page) {
  const headers = passed(req.rawHeaders);
  const up = http.request({ host: '127.0.0.1', port: p.port, method: req.method, path: req.url, headers, setHost: false, agent: false }, (r) => {
    const forPeople = /html/.test(r.headers['content-type'] || '') || (r.statusCode >= 300 && r.statusCode < 400);
    if (page && (!forPeople || r.statusCode === 404)) { r.resume(); sendFile(req, res, page); return; }
    res.writeHead(r.statusCode, given(r.headers));
    r.on('error', () => res.destroy()).pipe(res);
  });
  up.on('error', () => { if (res.headersSent) res.destroy(); else sayPlainly(res, 502, 'The application did not answer. ISL shows what it wrote.', 'L’applicazione non ha risposto. ISL mostra che cosa ha scritto.'); });
  res.on('close', () => up.destroy());
  req.pipe(up);
}

/** A connection that stays open (WebSocket) goes through as it is. */
function passOpen(req, socket, head, find) {
  const p = find(idOf(req));
  if (!p?.port || !mayEnter(req, p)) { socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n'); return; }
  p.used = Date.now();
  const up = http.request({ host: '127.0.0.1', port: p.port, method: req.method, path: req.url, headers: passed(req.rawHeaders), setHost: false, agent: false });
  // The answer that opens it can set a cookie as any other can.
  const say = (r, more) => socket.write(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\r\n${Object.entries({ ...given(r.headers), ...more }).flatMap(([k, v]) => [v].flat().map((x) => `${k}: ${x}\r\n`)).join('')}\r\n`, 'latin1');
  up.on('upgrade', (r, other, first) => {
    say(r, { connection: 'Upgrade', upgrade: r.headers.upgrade });
    if (first.length) socket.write(first);
    if (head.length) other.write(head);
    other.pipe(socket); socket.pipe(other);
    for (const [one, two] of [[other, socket], [socket, other]]) { one.on('error', () => two.destroy()); one.on('close', () => two.destroy()); }
  });
  up.on('response', (r) => { say(r, { connection: 'close' }); r.on('error', () => socket.destroy()).pipe(socket); });
  up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy());
  socket.on('close', () => up.destroy());
  up.end();
}

/**
 * Where the previews are for who is not at this computer: `https://*.preview.example.com`. The star is the name of the
 * preview, so each one stays apart from the others and from ISL. The company points that name at the port of the door.
 */
export function outsideAddress(value = process.env.ISL_PREVIEW_ADDRESS) {
  if (!value) return null;
  const m = /^(https?):\/\/\*\.([a-z0-9.-]+)(:\d{1,5})?\/?$/i.exec(value.trim());
  if (!m) { lg.warn('ISL_PREVIEW_ADDRESS has to be like https://*.preview.example.com: it is not used'); return null; }
  return { scheme: m[1].toLowerCase(), name: `${m[2]}${m[3] ?? ''}` };
}

/** @param {(id: string) => object|null} find  the preview with this name, when it can be opened */
export async function openDoor(find) {
  const door = http.createServer((req, res) => { try { answer(req, res, find); } catch (e) { lg.warn(e.message); res.destroy(); } });
  door.on('upgrade', (req, socket, head) => { try { passOpen(req, socket, head, find); } catch (e) { lg.warn(e.message); socket.destroy(); } });
  const out = outsideAddress();
  const listen = (port) => new Promise((ok, no) => { door.once('error', no); door.listen(port, out ? serverCfg.host : '127.0.0.1', () => { door.off('error', no); ok(); }); });
  const wanted = Number(process.env.ISL_PREVIEW_PORT) || (serverCfg.port ? serverCfg.port + 1 : 0);
  // The name of the company points at one port. Without one, any other will do.
  await listen(wanted).catch((e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    if (out) throw new Error(`port ${wanted}, where the previews of the company are, is taken by another program or by another project that ISL has open`);
    return listen(0);
  });
  const { port } = door.address();
  door.on('error', (e) => lg.warn(e.message));
  return {
    linkTo: (p) => `${out ? `${out.scheme}://${p.id}.${out.name}` : `http://${p.id}.localhost:${port}`}/?${KEY}=${p.key}`,
    close: () => { door.close(); door.closeAllConnections?.(); },
  };
}

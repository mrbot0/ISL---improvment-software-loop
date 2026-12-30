import crypto from 'node:crypto';
import { causeOf, nobodyThere } from '../core/unreachable.js';
import { log } from '../logger.js';
import { normalPath } from './accessPolicy.js';

/**
 * HOW A REQUEST THAT WENT WRONG IS ANSWERED, the same everywhere.
 *
 * Whoever asked gets the reason, the field it is about when it is about one, and a number. With a fault of ISL, or of
 * something ISL called, the number is written in the log beside what happened: who looks after ISL finds in a moment the
 * very line of the person who writes "it does not work".
 */
const lg = log.for('requests');
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // none that can be read as another
const HEADER = 'x-isl-request';
const newCode = () => { const c = [...crypto.randomBytes(8)].map((b) => LETTERS[b % LETTERS.length]).join(''); return `${c.slice(0, 4)}-${c.slice(4)}`; };
const ASKED_ALL_THE_TIME = new Set(['/api/ready', '/api/health']); // by who watches the machines: "not now" is an answer there

/** Gives each request its number. The server of a team goes on with the one of the main server, which passed the request on. */
export const numbered = ({ passedOn = false } = {}) => (req, res, next) => {
  const at = normalPath(req.path);
  if (!at.startsWith('/api/')) return next();
  const given = passedOn && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(req.headers[HEADER] ?? '') ? req.headers[HEADER] : null;
  req.code = given ?? newCode();
  req.headers[HEADER] = req.code;
  res.setHeader(HEADER, req.code);
  res.once('finish', () => { if (res.statusCode >= 500 && !req.toldWhy && !ASKED_ALL_THE_TIME.has(at)) lg.warn(`${req.code} ${req.method} ${at} was answered ${res.statusCode}`); });
  return next();
};

/** A mistake in the code of ISL, and not something that was asked in the wrong way: its words would mean nothing to who reads them. */
const isAMistake = (e) => !e.status && !nobodyThere(e) && (e.code === 'ERR_SQLITE_ERROR' || ((e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError) && !e.code));

/** @param {Error & {status?: number, field?: string, needsPassword?: boolean}} err */
export function refuse(req, res, err, { ours = isAMistake(err) } = {}) {
  const nobody = !ours && nobodyThere(err);
  const status = ours ? 500 : nobody ? 502 : err.status ?? 400;
  if (status >= 500) {
    req.toldWhy = true;
    // Only a mistake of ISL is an error for who looks after ISL: a model that does not answer is told to who asked, and passes.
    lg[ours ? 'error' : 'warn'](`${req.code ?? '-'} ${req.method} ${normalPath(req.path)}: ${ours ? err.stack || err.message : nobody ? `${err.message} (${causeOf(err)})` : err.message}`);
  }
  if (res.headersSent) return res.end(); // it had begun to answer: there is no other way left to say it
  return res.status(status).json({
    error: ours ? 'Something went wrong inside ISL. The log says what.' : nobody ? 'The service that was asked cannot be reached.' : err.message,
    ...(err.field && { field: err.field }),
    ...(err.needsPassword && { needsPassword: true }),
  });
}

/** What a route does, whether it answers now or later, and whatever happens to it. */
export const wrap = (fn) => (req, res) => {
  // `new Promise`, so that what is thrown at once is caught too.
  new Promise((resolve) => resolve(fn(req, res))).catch((err) => refuse(req, res, err));
};

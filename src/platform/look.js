import crypto from 'node:crypto';
import { emit } from '../bus.js';
import { audit, getPlatformSetting, setPlatformSetting } from './platformDb.js';
import { ofField } from '../core/ofField.js';

/**
 * THE NAME, THE LOGO AND THE COLOUR OF THE COMPANY, in place of those of ISL.
 *
 * One for the whole installation. It is read before anybody has signed in, because the page to sign in wears it too: so
 * there is nothing in it that a stranger should not see. The colour is one; what is written on it, and how it reads on
 * each theme, the page works out by itself.
 */
const KEY = 'company.look';
const HEAVIEST = 300 * 1024;
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

/** What may come before the drawing is stepped over one piece at a time, so a file made of nothing else takes no longer than its length. */
function isDrawing(text) {
  for (let rest = text.replace(/^\uFEFF/, '').trimStart(); ;) {
    const end = rest.startsWith('<!--') ? '-->' : /^<(?:\?xml|!doctype)/i.test(rest) ? '>' : null;
    if (!end) return /^<svg[\s>]/i.test(rest);
    const at = rest.indexOf(end);
    if (at < 0) return false;
    rest = rest.slice(at + end.length).trimStart();
  }
}
/** What a picture is, by how it begins and not by what it says it is. */
const KINDS = {
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  'image/svg+xml': (b) => isDrawing(b.toString('utf8', 0, 20_000)),
};

const kept = () => getPlatformSetting(KEY, null) || {};
const TONES = ['info', 'good', 'warn', 'bad'];
const aLine = (v) => String(v ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
/**
 * Which one this is, when a company has more than one: production, test. Two pages that look the same are how somebody
 * tries a thing in the wrong one. `ISL_ENVIRONMENT` counts more than what is written in the database: a copy of the one
 * of production, put in the one for tests, would go on saying production.
 */
function whichOne({ place }) {
  const here = aLine(process.env.ISL_ENVIRONMENT).slice(0, 20);
  if (here) return { name: here, tone: /prod/i.test(here) ? 'bad' : 'warn', fixed: true };
  return place ? { ...place, fixed: false } : null;
}

/** @returns {{name: string|null, color: string|null, logo: string|null, plate: boolean, place: {name: string, tone: string, fixed: boolean}|null}} */
export function companyLook() {
  const now = kept();
  const { name = null, color = null, logo = null, plate = false } = now;
  return { name, color, logo: logo ? `/api/look/logo?v=${logo.mark}` : null, plate: !!(logo && plate), place: whichOne(now) };
}
/** How ISL calls itself with people outside its pages: in an email, in the app of the codes. */
export const nameOfHere = () => kept().name || 'ISL';

export function companyLogo() {
  const { logo } = kept();
  return logo ? { type: logo.type, bytes: Buffer.from(logo.data, 'base64') } : null;
}

function pictureIn(text) {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/]+=*)$/.exec(String(text));
  const holds = m && Object.hasOwn(KINDS, m[1]) ? KINDS[m[1]] : null;
  if (!holds) throw bad('The logo has to be a PNG, JPEG, WebP or SVG picture');
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > HEAVIEST) throw bad('The logo is too heavy: 300 KB at most');
  if (!holds(bytes)) throw bad('This file is not the picture it says it is');
  return { type: m[1], data: bytes.toString('base64'), mark: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12) };
}

/** Changes what is named and leaves the rest. `null` goes back to what ISL has. */
export function setCompanyLook(patch = {}, { by }) {
  const next = { ...kept() };
  if (patch.name !== undefined) {
    // It ends up in titles and in the sender of an email: one line, with nothing in it that turns the reading around.
    const name = aLine(patch.name);
    if (name.length > 40) throw ofField('name', bad('The name is too long: 40 characters at most'));
    next.name = name || null;
  }
  if (patch.color !== undefined) {
    if (patch.color !== null && !/^#[0-9a-f]{6}$/i.test(String(patch.color))) throw ofField('color', bad('A colour is written like #1a73e8'));
    next.color = patch.color?.toLowerCase() ?? null;
  }
  if (patch.logo !== undefined) next.logo = patch.logo === null ? null : pictureIn(patch.logo);
  if (patch.plate !== undefined) next.plate = patch.plate === true;
  if (patch.place !== undefined) {
    const name = aLine(patch.place?.name);
    if (name.length > 20) throw bad('This name is too long: 20 characters at most');
    if (name && !TONES.includes(patch.place.tone)) throw bad('Choose the colour of the label');
    next.place = name ? { name, tone: patch.place.tone } : null;
  }
  setPlatformSetting(KEY, next);
  audit('look.changed', { actor: by, detail: { name: next.name ?? null, color: next.color ?? null, logo: next.logo?.mark ?? null, place: next.place?.name ?? null } });
  emit('company.look', {});
  return companyLook();
}

import crypto from 'node:crypto';
import { emit } from '../bus.js';
import { audit, getPlatformSetting, setPlatformSetting } from './platformDb.js';
import { ofField } from '../core/ofField.js';

/**
 * THE NAME, THE LOGO AND THE COLOURS OF THE COMPANY, in place of those of ISL, and what it says to who is about to sign in.
 *
 * One for the whole installation. It is read before anybody has signed in, because the page to sign in wears it too: so
 * there is nothing in it that a stranger should not see. The colours are two at most; what is written on them, and how they
 * read on each theme, the page works out by itself.
 */
const KEY = 'company.look';
const KB = 1024;
/** The pictures there can be: where each is served, and how heavy it may be. */
export const PICTURES = {
  logo: { at: 'logo', most: 300 * KB, name: 'logo' },
  logoDark: { at: 'logo-dark', most: 300 * KB, name: 'logo' },
  picture: { at: 'sign-in', most: 1000 * KB, name: 'picture' },
};
const WORDS = { most: 600, links: 4, label: 40 };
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

/** Another picture has another address, so that the old one is not shown from the memory of the browser. */
const addressOf = (now, which) => (now[which] ? `/api/look/${PICTURES[which].at}?v=${now[which].mark}` : null);

/**
 * @returns {{name: string|null, color: string|null, accent: string|null, logo: string|null, logoDark: string|null, plate: boolean,
 *   place: {name: string, tone: string, fixed: boolean}|null, signIn: {text: string|null, links: {label: string, url: string}[], picture: string|null}|null}}
 */
export function companyLook() {
  const now = kept();
  const { name = null, color = null, accent = null, plate = false, text = null, links = [] } = now;
  const picture = addressOf(now, 'picture');
  return {
    name, color, accent, logo: addressOf(now, 'logo'), logoDark: addressOf(now, 'logoDark'), plate: !!(now.logo && plate),
    place: whichOne(now), signIn: text || links.length || picture ? { text, links, picture } : null,
  };
}
/** How ISL calls itself with people outside its pages: in an email, in the app of the codes. */
export const nameOfHere = () => kept().name || 'ISL';

// Each in a setting of its own: the name is read at every email, and a picture would be read with it. A logo of before is still inside.
const dataKey = (which) => `${KEY}.${which}`;
export function companyPicture(which) {
  const it = kept()[which];
  const data = it && (it.data ?? getPlatformSetting(dataKey(which), null));
  return data ? { type: it.type, bytes: Buffer.from(data, 'base64') } : null;
}

function pictureIn(text, { most, name }) {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/]+=*)$/.exec(String(text));
  const holds = m && Object.hasOwn(KINDS, m[1]) ? KINDS[m[1]] : null;
  const logo = name === 'logo'; // each sentence whole: in another language the two are not said alike
  if (!holds) throw logo ? bad('The logo has to be a PNG, JPEG, WebP or SVG picture') : bad('The picture has to be a PNG, JPEG, WebP or SVG picture');
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > most) throw logo ? bad('The logo is too heavy: 300 KB at most') : bad('The picture is too heavy: 1000 KB at most');
  if (!holds(bytes)) throw bad('This file is not the picture it says it is');
  return { type: m[1], data: bytes.toString('base64'), mark: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12) };
}

/** What is said to who is about to sign in: a few lines, as they are written. */
function wordsIn(text) {
  const words = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map(aLine).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (words.length > WORDS.most) throw ofField('text', bad('The message is too long: 600 characters at most.'));
  return words || null;
}
/** Where who cannot get in can ask. An address of email is written as people write it. */
function linksIn(list) {
  if (!Array.isArray(list) || list.length > WORDS.links) throw bad('There can be four links at most.');
  return list.flatMap((l, i) => {
    const label = aLine(l?.label), url = aLine(l?.url).replace(/^(?=[^\s:/@]+@[^\s:/@]+$)/, 'mailto:');
    if (!label && !url) return []; // a line that was added and never filled in
    if (!label || label.length > WORDS.label) throw ofField(`links.${i}.label`, bad('Each link has a name, 40 characters at most.'));
    if (!/^https:\/\/[^\s<>"']{3,500}$/.test(url) && !/^mailto:[^\s<>"'?&]{1,200}@[^\s<>"'?&]{1,200}$/.test(url)) throw ofField(`links.${i}.url`, bad('Write an address that begins with https://, or one of email.'));
    return [{ label, url }];
  });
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
  for (const which of ['color', 'accent']) {
    if (patch[which] === undefined) continue;
    if (patch[which] !== null && !/^#[0-9a-f]{6}$/i.test(String(patch[which]))) throw ofField(which, bad('A colour is written like #1a73e8'));
    next[which] = patch[which]?.toLowerCase() ?? null;
  }
  const pictures = Object.entries(PICTURES).filter(([which]) => patch[which] !== undefined).map(([which, about]) => [which, patch[which] === null ? null : pictureIn(patch[which], about)]);
  if (patch.text !== undefined) next.text = wordsIn(patch.text);
  if (patch.links !== undefined) next.links = linksIn(patch.links);
  if (patch.plate !== undefined) next.plate = patch.plate === true;
  if (patch.place !== undefined) {
    const name = aLine(patch.place?.name);
    if (name.length > 20) throw bad('This name is too long: 20 characters at most');
    if (name && !TONES.includes(patch.place.tone)) throw bad('Choose the colour of the label');
    next.place = name ? { name, tone: patch.place.tone } : null;
  }
  for (const [which, now] of pictures) { // only now: nothing is written when something else was refused
    const { data = null, ...about } = now ?? {};
    setPlatformSetting(dataKey(which), data);
    next[which] = now && about;
  }
  setPlatformSetting(KEY, next);
  audit('look.changed', { actor: by, detail: {
    name: next.name ?? null, color: next.color ?? null, accent: next.accent ?? null, logo: next.logo?.mark ?? null, logoDark: next.logoDark?.mark ?? null, place: next.place?.name ?? null,
    ...(patch.text !== undefined || patch.links !== undefined || patch.picture !== undefined ? { signIn: { text: next.text ?? null, links: (next.links ?? []).map((l) => l.url), picture: next.picture?.mark ?? null } } : {}),
  } });
  emit('company.look', {});
  return companyLook();
}

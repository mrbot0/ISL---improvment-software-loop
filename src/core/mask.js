import crypto from 'node:crypto';

/**
 * PEOPLE AND CUSTOMERS STAY HERE.
 *
 * What goes to a model on somebody else's computer is made of code, and code is full of people: a test with a real
 * address, an exported row, a customer code in a comment. Before it leaves, each of them becomes a name that says only
 * what kind of thing it was (`MASKED_EMAIL_3F9A2C`), always the same for the same value, so the text still makes sense.
 * When the answer comes back the names become the values again: an edit written by the model fits the file it is for.
 *
 * The names are made with a key of this process, so nobody can find a value by trying the likely ones.
 *
 * What it cannot do: recognise a person's name in a sentence. The names that matter can be written down by hand.
 */
const KEY = crypto.randomBytes(32);
const NAME = /MASKED_[A-Z]{2,8}_[0-9A-F]{6}/gi;
/** The end of a piece of text that could be the beginning of a name. */
const BEGINNING = /(?:M|MA|MAS|MASK|MASKE|MASKED(?:_[A-Z]{0,8}(?:_[0-9A-F]{0,5})?)?)$/i;

const digits = (s) => s.replace(/\D/g, '');

function isCard(s) {
  const n = digits(s);
  if (n.length < 13 || n.length > 19 || !/^(?:[3-6]|2[2-7])/.test(n) || /^(\d)\1+$/.test(n)) return false;
  let sum = 0;
  for (let i = 0; i < n.length; i++) {
    const d = Number(n[n.length - 1 - i]) * (i % 2 ? 2 : 1);
    sum += d > 9 ? d - 9 : d;
  }
  return sum % 10 === 0;
}

function isIban(s) {
  const code = s.replace(/\s/g, '');
  if (code.length < 15 || code.length > 34) return false;
  let rest = 0;
  for (const c of code.slice(4) + code.slice(0, 4)) rest = Number(`${rest}${Number.parseInt(c, 36)}`) % 97;
  return rest === 1;
}
/** How long an account number is in each country. */
const IBAN = Object.fromEntries(('NO15 BE16 DK18 FI18 FK18 FO18 GL18 NL18 SD18 MK19 SI19 AT20 BA20 EE20 KZ20 LT20 LU20 MN20 XK20 CH21 HR21 LI21 LV21 BG22 BH22 CR22 DE22 GB22 GE22 IE22 ME22 RS22 VA22 '
  + 'AE23 GI23 IL23 IQ23 OM23 SO23 TL23 AD24 CZ24 ES24 MD24 PK24 RO24 SA24 SE24 SK24 TN24 VG24 LY25 PT25 ST25 IS26 TR26 BI27 DJ27 FR27 GR27 IT27 MC27 MR27 SM27 AL28 AZ28 BY28 CY28 DO28 GT28 HN28 HU28 LB28 NI28 PL28 SV28 '
  + 'BR29 EG29 PS29 QA29 UA29 JO30 KW30 MU30 YE30 MT31 SC31 LC32 RU33').split(' ').map((c) => [c.slice(0, 2), Number(c.slice(2))]));

/*
 * What looks like one can hold more than one thing: a card and the date it ends, an account and the amount. The whole
 * is then not a card, and the card would leave as it is. These give back the beginning that really is one, or null.
 */
function longest(s, is) {
  for (let end = s.length; end > 0; end = s.slice(0, end).search(/[ .()-]+[^ .()-]*$/)) if (is(s.slice(0, end))) return s.slice(0, end);
  return null;
}
function ibanAt(s, at, text) {
  let end = 0;
  for (let n = 0; n < IBAN[s.slice(0, 2)] && end < s.length; end++) if (s[end] !== ' ') n++;
  if (end && isIban(s.slice(0, end))) return s.slice(0, end);
  return isIban(s) && !/[A-Z0-9]/.test(text[at + s.length] ?? '') ? s : null;
}
const whole = (is) => (s, at, text) => (is(s, at, text) ? s : null);

/** The last letter of an Italian tax code follows from the others. */
const ODD = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
function isTaxCode(s) {
  const c = s.toUpperCase();
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    const n = /\d/.test(c[i]) ? Number(c[i]) : c.charCodeAt(i) - 65;
    sum += i % 2 ? n : ODD[n];
  }
  return String.fromCharCode(65 + (sum % 26)) === c[15];
}

/** Addresses nobody has: they are in every example and every test. And `git@host:…`, `logo@2x.png`. */
const NOBODY = /@(?:[\w-]+\.)*(?:example\.(?:com|org|net|edu)|test|example|invalid|localhost|local|png|jpe?g|svg|gif|webp|avif|ico|css|m?js|tsx?|json|md)$/i;
const isSomebody = (s) => !NOBODY.test(s) && !/^(?:git|hg|noreply|no-reply)@/i.test(s);

/** An address of the Internet, and not of a private network, of this computer or of a manual. */
function isPublicAddress(s) {
  const [a, b, c, d] = s.split('.').map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128)
    || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && ((b === 51 && c === 100) || b === 18 || b === 19)) || (a === 203 && b === 0 && c === 113));
}

/** An added line of a diff begins with a plus too: a bare number after it is a number. */
const isPhone = (s, at, text) => { const n = digits(s).length; return n >= 8 && n <= 15 && (/[ ().-]/.test(s) || (at > 0 && text[at - 1] !== '\n')); };

/** `[kind, what it looks like, how much of it really is one]`, the most particular first. Each one can begin only where a word does. */
const KINDS = [
  ['IBAN', /(?<![A-Z0-9])[A-Z]{2} ?\d{2}(?: ?[A-Z0-9]){11,30}/g, ibanAt],
  // In groups of four digits or more: a drawing is made of lists of small numbers, and one in ten would be a card.
  ['CARD', /(?<![\w.]|[A-Za-z_]-)\d{4,19}(?:[ -]\d{4,15}){0,4}(?:[ -]\d{1,3})?(?!\w|\.\d)/g, (s) => longest(s, isCard)],
  ['TAXCODE', /(?<![A-Z0-9])[A-Z]{6}[\dLMNP-V]{2}[A-EHLMPRST][\dLMNP-V]{2}[A-Z][\dLMNP-V]{3}[A-Z](?![A-Z0-9])/gi, whole(isTaxCode)],
  ['SSN', /(?<![\w-])(?!000|666|9)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-])/g, (s) => s],
  ['EMAIL', /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.){1,8}[\p{L}]{2,24}(?![\p{L}\p{N}-])/gu, whole(isSomebody)],
  ['PHONE', /(?<![\w+])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,6}(?!\w)/g, (s, at, text) => longest(s, (part) => isPhone(part, at, text))],
  ['PHONE', /(?<![\w.-])(?:\(\d{3}\) ?|\d{3}-)\d{3}-\d{4}(?![\w-])/g, (s) => s],
  ['PHONE', /(?<![\w.-])3\d{2}[ /-]\d{3} ?\d{3,4}(?![\w-])/g, (s) => s],
  ['ADDRESS', /(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w]|\.\d)/g, whole(isPublicAddress)],
];

const bad = (message) => Object.assign(new Error(message), { status: 400 });
/**
 * What an administrator wrote to hide as well: a name, or a code where `#` is a digit and `?` a letter (`CUST-######`).
 * Not a regular expression: one that is written badly stops everything, and is seen when it is too late.
 */
export function checkedHidden(list) {
  const lines = [...new Set((Array.isArray(list) ? list : []).map((s) => String(s ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean))];
  if (lines.length > 500) throw bad('At most 500 names or codes to hide.');
  for (const l of lines) if (l.length < 3 || l.length > 80 || !/[\p{L}\p{N}#?]{2}/u.test(l)) throw bad(`This is too short, or too long, to be hidden everywhere: ${l.slice(0, 40)}`);
  return lines;
}
function ofTheCompany(list) {
  if (!list?.length) return null;
  const one = (l) => l.replace(/[.*+^${}()|[\]\\/]/g, '\\$&').replace(/ /g, '\\s').replace(/#/g, '\\p{N}').replace(/\?/g, '\\p{L}');
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${[...list].sort((a, b) => b.length - a.length).map(one).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
}

/**
 * One for each call to a model: it knows what it hid, and only that comes back.
 * @param {string[]} alsoHide  see `checkedHidden`
 */
export function masker(alsoHide = []) {
  const values = new Map(); // name → what it stands for
  const names = new Map();
  const own = ofTheCompany(alsoHide);
  const kinds = own ? [['HIDDEN', own, (s) => s], ...KINDS] : KINDS;
  let count = 0;

  function hide(kind, value) {
    count++;
    const key = `${kind} ${value}`;
    for (let n = 0; !names.has(key); n++) {
      const name = `MASKED_${kind}_${crypto.createHmac('sha256', KEY).update(`${key} ${n}`).digest('hex').slice(0, 6).toUpperCase()}`;
      if (values.has(name)) continue; // two values with one name would come back as the same
      values.set(name, value);
      names.set(key, name);
    }
    return names.get(key);
  }
  /** What is hidden already is left alone: a code of three letters would find itself in a name. */
  const outsideNames = (text, work) => {
    let out = '';
    let from = 0;
    for (const m of text.matchAll(NAME)) { out += work(text.slice(from, m.index)) + m[0]; from = m.index + m[0].length; }
    return out + work(text.slice(from));
  };

  /** Where what looks like one is not, another may begin inside it: a row number, and then a card. */
  function hideAll(text, [kind, looks, real]) {
    let out = '';
    let from = 0;
    looks.lastIndex = 0;
    for (let m = looks.exec(text); m; m = looks.exec(text)) {
      const value = real(m[0], m.index, text);
      if (value) {
        out += text.slice(from, m.index) + hide(kind, value);
        from = looks.lastIndex = m.index + value.length;
      } else looks.lastIndex = m.index + (text.codePointAt(m.index) > 0xffff ? 2 : 1);
    }
    return out + text.slice(from);
  }
  const mask = (text) => kinds.reduce((t, kind) => outsideNames(t, (piece) => hideAll(piece, kind)), String(text ?? ''));

  const restore = (text) => (values.size && text ? String(text).replace(NAME, (m) => values.get(m.toUpperCase()) ?? m) : text);
  const restoreAll = (v) => {
    if (typeof v === 'string') return restore(v);
    if (Array.isArray(v)) return v.map(restoreAll);
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [restore(k), restoreAll(x)])) : v;
  };

  /** For an answer that is shown while it is written: a name can arrive in two pieces, and half of one is kept back. */
  function restoreInPieces(say) {
    const kept = {};
    const flush = (kind) => { const text = kept[kind]; kept[kind] = ''; if (text) say(restore(text), kind); };
    return {
      add(text, kind) {
        if (!values.size) return say(text, kind);
        const all = (kept[kind] ?? '') + text;
        const from = BEGINNING.exec(all)?.index ?? all.length;
        kept[kind] = all.slice(from);
        const ready = restore(all.slice(0, from));
        return ready ? say(ready, kind) : undefined;
      },
      end: () => Object.keys(kept).forEach(flush),
      forget: () => { for (const k of Object.keys(kept)) kept[k] = ''; },
    };
  }

  return { mask, restore, restoreAll, restoreInPieces, get count() { return count; } };
}

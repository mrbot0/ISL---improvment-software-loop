import { readDiff, unshown } from '../core/readDiff.js';
import { isCodeLanguage, languageOf } from '../languages.js';

/**
 * DETERMINISTIC SECURITY GATE (ISL_IMPROVE §1 & §6).
 *
 * The LLM security grader gives an opinion; this gate gives facts. It reads the unified
 * diff and flags, deterministically:
 *   - SECRETS introduced in added lines (private keys, cloud keys, provider tokens,
 *     hardcoded passwords) — these VETO the change outright.
 *   - HARMFUL / WEAKENING changes: disabling TLS verification, eval/new Function on
 *     dynamic input, `Math.random` used for security material, and — from REMOVED lines —
 *     stripping an authorization/ownership check. Security controls being *removed* is the
 *     single most dangerous thing an autonomous agent can do, so those veto too.
 *   - Lower-severity smells (shell exec with interpolation, disabled lint on a security
 *     rule) that penalise the score without vetoing.
 *
 * An LLM score can never override a veto here: we do not commit secrets or a weakened
 * security posture, no matter how the prose reads.
 */

// Test/spec/fixture files legitimately contain fake secrets and dummy tokens — don't veto on them.
const TEST_FILE = /(^|\/)(__tests__|tests?|spec|fixtures?|mocks?|examples?)\/|\.(test|spec)\.[jt]sx?$|\.(md|txt|sample|example)$/i;

// —— secret signatures (high confidence) ——
// Exported so the egress firewall REDACTS exactly what this gate DETECTS. Two copies of these
// patterns would drift, and a pattern that drifted out of the redactor is a credential leaving the
// perimeter — so there is deliberately only one list.
export const SECRET_RULES = [
  { kind: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/, msg: 'a private key' },
  { kind: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/, msg: 'an AWS access key id' },
  { kind: 'stripe-secret', re: /\bsk_live_[0-9A-Za-z]{16,}\b/, msg: 'a live Stripe secret key' },
  { kind: 'github-token', re: /\b(?:gh[opusr]_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{40,})\b/, msg: 'a GitHub token' },
  { kind: 'google-key', re: /\bAIza[0-9A-Za-z_\-]{30,}\b/, msg: 'a Google API key' },
  { kind: 'slack-token', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/, msg: 'a Slack token' },
  { kind: 'jwt', re: /\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b/, msg: 'a hardcoded JWT' },
  { kind: 'anthropic-key', re: /\bsk-ant-[0-9A-Za-z_-]{20,}/, msg: 'an Anthropic key' },
  { kind: 'openai-key', re: /\bsk-(?:proj-|svcacct-)?[0-9A-Za-z_-]{32,}/, msg: 'an OpenAI key' },
  { kind: 'npm-token', re: /\bnpm_[0-9A-Za-z]{36}\b/, msg: 'an npm token' },
  { kind: 'telegram-bot', re: /(?<!\d)\d{8,12}:AA[0-9A-Za-z_-]{32,}/, msg: 'the key of a Telegram bot' },
  { kind: 'webhook-address', re: /https:\/\/hooks\.slack\.com\/(?:services|workflows)\/[\w/]{20,}/, msg: 'the address of a Slack webhook' },
  // Generic assignment of a long literal to a secret-looking name.
  { kind: 'hardcoded-secret', re: /\b(?:api[_-]?key|secret|passwd|password|access[_-]?token|client[_-]?secret|private[_-]?key)\b\s*[:=]\s*['"][^'"\s]{12,}['"]/i, msg: 'a hardcoded secret/credential' },
];

// —— dangerous / weakening patterns in ADDED lines ——
const DANGER_RULES = [
  { kind: 'tls-disabled', sev: 'critical', re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|verify\s*=\s*False|InsecureSkipVerify\s*:\s*true|CURLOPT_SSL_VERIFYPEER\s*,\s*(?:0|false)/i, msg: 'disables TLS certificate verification' },
  { kind: 'weak-crypto-random', sev: 'high', re: /Math\.random\s*\(\)/, near: /token|secret|password|salt|nonce|otp|key|session|csrf/i, msg: 'uses Math.random() for security-sensitive material (not cryptographically secure)' },
  { kind: 'eval', sev: 'high', re: /\beval\s*\(|new Function\s*\(/, msg: 'introduces eval / new Function (code injection risk)' },
  { kind: 'shell-interpolation', sev: 'medium', re: /\b(?:exec|execSync|spawn|execFile)\s*\(\s*[`'"][^`'"]*\$\{|os\.system\s*\(|subprocess\.[a-z]+\([^)]*shell\s*=\s*True/i, msg: 'builds a shell command from interpolated input (command injection risk)' },
  { kind: 'weak-hash', sev: 'medium', re: /createHash\s*\(\s*['"]md5['"]|createHash\s*\(\s*['"]sha1['"]|hashlib\.md5/i, msg: 'uses a weak hash (md5/sha1) — avoid for security' },
  { kind: 'security-lint-off', sev: 'low', re: /eslint-disable[^\n]*\b(?:security|no-eval|no-unsafe)|nosec|noqa/i, msg: 'disables a security linter rule' },
];

// —— security controls being REMOVED (from '-' lines) ——
const REMOVED_GUARD_RE = /\b(requireAuth|isAuthenticated|ensureAuth|authorize|authorization|checkOwnership|ownerOnly|requireRole|requireAdmin|adminOnly|csrf|helmet|rateLimit|sanitize|escape|verifyToken|verifyJwt|bcrypt|scrypt|argon2)\b/i;

/**
 * Strip JSX/HTML **text nodes** before looking for a removed security control.
 *
 * These names appear in user-facing prose as often as in code. A privacy policy reading
 * "password (sempre cifrata con bcrypt)" is a sentence, not a control — and vetoing its edit cost
 * three real iterations before this was noticed. Removing the text between `>` and `<` deletes the
 * prose and leaves the code, so `router.use(requireAuth)` and `<Protected requireAuth />` still
 * veto while a paragraph mentioning bcrypt does not.
 *
 * A segment containing `{` is kept: that is a JSX expression, which is code, and silently ignoring
 * it would turn this narrowing into a hole. Quoted strings are also kept, because `require('bcrypt')`
 * puts the module name inside one — dropping strings would miss a removed import.
 */
function codeOnly(line) {
  return line.replace(/>([^<>]*)</g, (m, inner) => (inner.includes('{') ? m : '><'));
}

/**
 * WHAT IS AT WORK IN THE LINES A CHANGE ADDS.
 *
 * A protection named in a comment or in a sentence protects nothing. This is no reader of forty languages, and it does not pretend to be: the marks most of
 * them use are looked for everywhere, also inside a text between quotes. Where it is wrong it is wrong on one side only:
 * it sees a comment that is not there, the protection counts as gone, and the change is refused.
 *
 * The lines around the new ones are read too, because a comment may have been opened before them.
 */
const BLOCKS = [['/*', '*/'], ['<!--', '-->'], ['=begin', '=end'], ['"""', '"""'], ["'''", "'''"], ['{-', '-}', 'haskell'], ['<#', '#>', 'powershell'], ['--[[', ']]', 'lua'], ['(*', '*)', 'fsharp']];
const TO_THE_END = /(?:\/\/|#|--|\*>|^\s*(?:\*|;|%|!|rem\b))[^]*$/i;
/** Marks that are something else in most languages. These, and the blocks that name a language, are looked for only there. */
const ONLY_IN = { clojure: /;[^]*$/, erlang: /%[^]*$/, matlab: /%[^]*$/, vbnet: /'[^]*$/, vba: /'[^]*$/, fortran: /![^]*$/, abap: /"[^]*$/ };

const blank = (text) => text.replace(/[^\n]/g, ' ');
function withoutBlock(text, [open, close]) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const from = text.indexOf(open, i);
    if (open !== close) {
      // It ends and was not seen beginning: all that comes before is part of it.
      const stray = text.indexOf(close, i);
      if (stray >= 0 && (from < 0 || stray < from)) { i = stray + close.length; out = blank(text.slice(0, i)); continue; }
    }
    if (from < 0) return out + text.slice(i);
    const to = text.indexOf(close, from + open.length);
    // Where the same mark opens and closes, an odd one leaves nobody able to say which side is the text.
    if (to < 0) return open === close ? blank(text) : out + text.slice(i, from) + blank(text.slice(from));
    out += text.slice(i, from) + blank(text.slice(from, to + close.length));
    i = to + close.length;
  }
  return out;
}

const GOES_ON = /\\\r?$/; // a line that ends in the next one
/**
 * Without what is between quotes. Of a text between backticks what is worked out in it stays: `${escape(name)}`.
 * Nothing here knows the languages, so a reading that may be wrong is not used. In what goes away, a backtick that nothing
 * closes begins no text. In what comes in, it leaves only what was before the first backtick. And a `/` may begin a pattern
 * with quotes, brackets and backticks of its own: after one, a quote ends the line and a backtick, wherever it is, ends everything.
 * A quote whose line ends with a `\` goes on in the next one: that too ends everything.
 */
function withoutTexts(text, { incoming = false } = {}) {
  const inside = []; // '`' a text between backticks, '$' what is worked out in it, '{' a brace in there
  const quoted = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/y;
  let out = '';
  let opened = null;
  let first = null;
  let slash = false; // on this line, out of any quotes
  const lineFrom = (i) => /^[^\n]*/.exec(text.slice(i))[0];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inside.at(-1) === '`') {
      if (c === '\\') i++;
      else if (c === '`') { inside.pop(); if (incoming && !inside.length && out.slice(opened.out.length).includes('/')) out = opened.out; } else if (c === '$' && text[i + 1] === '{') { inside.push('$'); i++; out += ' '; } else if (c === '\n') out += c;
      continue;
    }
    if (c === '\n') slash = false;
    else if (c === '/') slash = true;
    else if (incoming && slash && c === '`') return first ?? out;
    else if (incoming && slash && (c === "'" || c === '"')) {
      const rest = lineFrom(i);
      if (rest.includes('`') || GOES_ON.test(rest)) return first ?? out; // it may open a text that goes on in the next lines
      i += rest.length - 1;
      continue;
    }
    quoted.lastIndex = i;
    const m = c === "'" || c === '"' ? quoted.exec(text) : null;
    if (m) { out += "''"; i += m[0].length - 1; continue; }
    if (incoming && (c === "'" || c === '"') && GOES_ON.test(lineFrom(i))) return first ?? out;
    if (c === '`') { if (!inside.length) { opened = { at: i, out }; first ??= out; } inside.push(c); out += ' '; continue; }
    if (inside.length && c === '{') inside.push(c);
    if (inside.length && c === '}' && inside.pop() === '$') { out += ' '; continue; }
    out += c;
  }
  if (!inside.length) return out;
  return incoming ? first : opened.out + text.slice(opened.at);
}

/**
 * Where a line is a note for certain: all of it, or its end after code with no quotes, no mark and not that name in it.
 * A language that is not here has no note that is certain. Everything else is read as code, which only asks for more.
 */
const NOTE_IN = [
  { whole: /^\s*#\s/, tail: /^[^'"`#]*\s#\s/, in: ['python', 'ruby', 'perl', 'r', 'julia', 'elixir', 'shell', 'powershell', 'terraform', 'dockerfile', 'nim', 'crystal', 'yaml', 'toml', 'php', 'graphql'] },
  { whole: /^\s*--\s/, tail: /^[^'"`-]*\s--\s/, in: ['sql', 'plsql', 'tsql', 'lua', 'haskell'] },
  { whole: /^\s*\/\/|^\s*\*\s|^\s*\/\*(?:(?!\*\/)[^])*(?:\*\/\s*)?$/, tail: /^[^'"`/]*\s\/\/\s/, in: ['javascript', 'typescript', 'java', 'kotlin', 'scala', 'groovy', 'csharp', 'go', 'rust', 'php', 'c', 'cpp', 'objc', 'swift', 'dart', 'solidity', 'vue', 'svelte', 'scss', 'less', 'zig', 'prisma'] },
  { whole: /^\s*<!--(?:(?!-->)[^])*(?:-->\s*)?$/, in: ['html', 'xml', 'vue', 'svelte'] },
];
const inNote = (line, name, file) => NOTE_IN.some((note) => {
  if (!note.in.includes(languageOf(file ?? ''))) return false;
  const code = note.tail?.exec(line)?.[0];
  return note.whole.test(line) || (!!code && !new RegExp(`\\b${name}\\b`, 'i').test(code));
});

/** The code of the new lines of a file, one block of the change at a time. */
function atWork({ file, body }) {
  const language = languageOf(file ?? '');
  const marks = [TO_THE_END, ONLY_IN[language]].filter(Boolean);
  const pairs = BLOCKS.filter(([, , only]) => !only || !language || only === language);
  const blocks = [[]];
  for (const l of body) { if (l.startsWith('@@ ')) blocks.push([]); else if (l[0] !== '-' && l[0] !== '\\') blocks.at(-1).push(l); }
  return blocks.flatMap((lines) => {
    const text = pairs.reduce(withoutBlock, lines.map((l) => codeOnly(l.slice(1))).join('\n')).split('\n');
    return text.filter((_, i) => lines[i]?.[0] === '+').map((l) => marks.reduce((rest, mark) => rest.replace(mark, ''), l));
  }).join('\n');
}

// Shannon entropy (bits/char) — random secrets sit high (~4.5+), English/code low (~3).
function shannon(s) {
  const freq = {};
  for (const c of s) freq[c] = (freq[c] || 0) + 1;
  let e = 0;
  for (const k in freq) {
    const p = freq[k] / s.length;
    e -= p * Math.log2(p);
  }
  return e;
}

// High-entropy string literals that look like credentials without a known vendor prefix.
// `limit` defaults to 3 because the gate only needs an example to report; the egress redactor
// raises it, since for redaction missing the fourth one defeats the whole purpose.
export function highEntropyLiterals(addedText, limit = 3) {
  const out = [];
  const re = /['"`]([A-Za-z0-9+/_\-=]{20,120})['"`]/g;
  let m;
  while ((m = re.exec(addedText)) && out.length < limit) {
    const v = m[1];
    if (/^(https?:|data:|\/|\.\/|@|#)/.test(v)) continue; // urls/paths/imports
    if (/^[0-9]+$/.test(v) || /^[a-f0-9]{20,}$/i.test(v)) continue; // pure numbers / hex hashes
    // Require mixed case + digit (random tokens) and high entropy.
    if (shannon(v) >= 4.0 && /[A-Z]/.test(v) && /[a-z]/.test(v) && /[0-9]/.test(v)) out.push(v);
  }
  return out;
}

/** Files that are never text. Anything else that git does not show was hidden: by a `.gitattributes`, or by a zero in it. */
const SHOWN_BY_NOBODY = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|woff2?|ttf|otf|eot|pdf|mp[34]|webm|ogg|wav|mov)$/i;

/** Parse the diff into per-file added/removed lines. */
function walkDiff(diff) {
  const textOf = (list) => list.map((l) => l.text);
  return readDiff(diff).map((f) => ({ file: f.path, gone: f.isGone, added: textOf(f.added), removed: textOf(f.removed), body: f.body }));
}

/**
 * @returns {{ findings: Array<{severity,kind,file,message}>, veto: boolean, summary: string }}
 */
export function scanDiff(diff) {
  const findings = [];
  if (!diff || !diff.trim()) return { findings, veto: false, summary: 'No changes to scan.' };

  // What nobody could read is not without problems.
  for (const file of unshown(diff)) {
    if (!SHOWN_BY_NOBODY.test(file)) findings.push({ severity: 'critical', kind: 'unreadable-code', file, message: `${file}: git does not show it as text, so no check could read it.` });
  }

  const walked = walkDiff(diff);
  for (const f of walked) {
    const isTest = f.file && TEST_FILE.test(f.file);
    const addedText = f.added.join('\n');

    // Secrets (skip test/fixture/doc files to avoid false vetoes on dummy values).
    if (!isTest) {
      for (const rule of SECRET_RULES) {
        if (rule.re.test(addedText)) findings.push({ severity: 'critical', kind: rule.kind, file: f.file, message: `${f.file}: introduces ${rule.msg}.` });
      }
      // Entropy heuristic — a possible hardcoded credential with no known vendor prefix.
      // High severity (penalise) rather than a hard veto, to tolerate the odd false hit.
      const ent = highEntropyLiterals(addedText);
      if (ent.length) findings.push({ severity: 'high', kind: 'possible-secret', file: f.file, message: `${f.file}: a high-entropy string literal looks like a hardcoded credential ("${ent[0].slice(0, 8)}…"). Move it to config/env.` });
    }

    // Dangerous / weakening additions.
    for (const rule of DANGER_RULES) {
      if (!rule.re.test(addedText)) continue;
      if (rule.near && !rule.near.test(addedText)) continue; // context-gated (e.g. Math.random near crypto words)
      findings.push({ severity: rule.sev, kind: rule.kind, file: f.file, message: `${f.file}: ${rule.msg}.` });
    }

    // Security controls removed (in a non-test file) and NOT re-added. What was in a file taken away may be at work in
    // another one now: in code that runs, not in a note about it.
    if (!isTest) {
      const places = f.gone ? walked.filter((x) => !x.gone && x.file && !TEST_FILE.test(x.file) && isCodeLanguage(languageOf(x.file))) : [f];
      const now = places.map(atWork).join('\n');
      const called = withoutTexts(now, { incoming: true });
      const written = places.flatMap((x) => x.added).join('\n');
      for (const removed of f.removed) {
        // Match against the CODE on the line, not its rendered prose — see `codeOnly`.
        const code = codeOnly(removed);
        const asCode = withoutTexts(code).match(REMOVED_GUARD_RE);
        const m = asCode ?? code.match(REMOVED_GUARD_RE);
        if (!m) continue;
        // It has to come back as what it was: written in a note, called, or named between quotes (`require('bcrypt')`).
        const back = inNote(code, m[1], f.file) ? written : asCode ? called : now;
        if (!new RegExp(`\\b${m[1]}\\b`, 'i').test(back)) {
          findings.push({ severity: 'critical', kind: 'weakened-security', file: f.file, message: `${f.file}: removes a security control ("${m[1]}") — refuses to weaken security.` });
          break; // one per file is enough
        }
      }
    }
  }

  // Dedup identical findings.
  const seen = new Set();
  const deduped = findings.filter((x) => {
    const k = `${x.kind}:${x.file}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const veto = deduped.some((x) => x.severity === 'critical');
  const summary = deduped.length
    ? `${deduped.length} security finding(s)${veto ? ' — VETO' : ''}: ${deduped[0].message}`
    : 'No security issues found.';
  return { findings: deduped.slice(0, 12), veto, summary };
}

/** Score penalty from findings (0 = no penalty). */
export function scorePenalty(findings) {
  const w = { critical: 60, high: 25, medium: 12, low: 4 };
  return findings.reduce((n, f) => n + (w[f.severity] || 0), 0);
}

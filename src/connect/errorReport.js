import { egressPolicy } from '../core/egress.js';
import { masker } from '../core/mask.js';
import { git } from '../sandbox/worktree.js';
import { clean } from './trackerTalk.js';

/**
 * An error of production as an entry of the backlog: what happened, how often, and where in this code.
 *
 * The message of an error often holds what somebody typed, or who they are. People are hidden before it is kept, for
 * good: here nobody needs to know who it happened to.
 */
const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : null);

/** The file of this project a call was in: `webpack:///./src/a.js?x` and `/usr/app/src/a.js` are both `src/a.js`. */
export function fileOfProject(name, files) {
  const parts = String(name || '').replace(/^[a-z][\w+.-]*:\/\/[^/]*\//i, '').replace(/[?#].*$/, '').split(/[\\/]/).filter((p) => p && p !== '.');
  for (let i = 0; i < parts.length; i++) { const path = parts.slice(i).join('/'); if (files.has(path)) return path; }
  return null;
}

/** Without the people and the secrets that are in it, on one line. */
export function safeText() {
  const { mask } = masker(egressPolicy().alsoHide);
  return (text, most) => clean(mask(String(text || ''))).replace(/\s+/g, ' ').trim().slice(0, most);
}

const filesHere = () => { try { return new Set(git(['-c', 'core.quotePath=off', 'ls-files']).split('\n').filter(Boolean)); } catch { return new Set(); } };

/**
 * @param {object} error  one of `open()` of a kind that counts errors
 * @param {{message?: string, version?: string, calls?: {file: string, line: number|null, name: string|null}[]}} about
 */
export function errorReport(error, about, environment) {
  const safe = safeText();
  const files = filesHere();
  const calls = (about.calls ?? []).map((c) => ({ ...c, ours: fileOfProject(c.file, files) }));
  const target = calls.find((c) => c.ours)?.ours;
  const often = [`Seen ${error.times} times in the last day`, error.people > 0 && `by ${error.people} people`].filter(Boolean).join(', ');
  const when = [error.firstSeen && `first on ${day(error.firstSeen)}`, error.lastSeen && `last on ${day(error.lastSeen)}`].filter(Boolean).join(', ');
  return {
    key: error.key, ref: error.ref, url: error.url, title: `Production: ${safe(error.title, 110) || 'an error without a name'} (${error.ref})`,
    text: [
      target && `Target: ${target}`,
      safe(about.message || error.title, 600),
      [`${often}${when ? ` (${when})` : ''}.`, environment && `Environment: ${environment}.`, about.version && `Version: ${safe(about.version, 60)}.`].filter(Boolean).join(' '),
      calls.length && `The calls that led to it, the last one first:\n${calls.map((c) => `${c.ours ?? safe(c.file, 160)}${c.line ? `:${c.line}` : ''}${c.name ? ` ${safe(c.name, 80)}` : ''}`).join('\n')}`,
    ].filter(Boolean).join('\n\n'),
  };
}

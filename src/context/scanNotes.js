import { scanRepoSecrets } from '../core/governance.js';
import { licenceInventory } from '../core/licences.js';
import { projectCache } from '../core/projectCache.js';
import { asData } from '../core/untrusted.js';
import { getLastDependencyScan } from '../deploy/depScan.js';

/**
 * WHAT THE SCANS FOUND, for the agent who looks after security.
 *
 * Secrets, known vulnerabilities and licences are looked for all the time, and the results were only on a page. The
 * Security Auditor started every pass from nothing, and could spend it on a style of quoting while a key was in the code.
 *
 * A secret is named by its place and its kind. Its value never goes into a prompt.
 */
const WEIGHT = { critical: 0, high: 1, moderate: 2, medium: 2, low: 3 };
const worst = (a, b) => (WEIGHT[a.severity] ?? 4) - (WEIGHT[b.severity] ?? 4);
const slow = projectCache('scan-notes', { ttlMs: 10 * 60_000 }); // both read thousands of files

/** @param {string[]} [files]  what the work is about: what was found there comes first */
export function scanNotes(files = []) {
  const { secrets, licences } = slow.get(() => {
    const safe = (fn) => { try { return fn(); } catch { return null; } };
    return { secrets: safe(() => scanRepoSecrets()), licences: safe(() => licenceInventory()) };
  });
  const parts = [];

  if (secrets?.findings.length) {
    const here = (f) => Number(!files.includes(f.file));
    const list = [...secrets.findings].sort((a, b) => here(a) - here(b) || worst(a, b)).slice(0, 12);
    parts.push(`Lines that look like a secret written in the code (${secrets.total}):\n${list.map((f) => `- ${f.file}:${f.line} — ${f.kind}, ${f.severity}`).join('\n')}\n`
      + 'Check each before you act: an example or a placeholder is not a secret. A real one has to leave the code AND be replaced where it was issued, because it stays in the history: say so to the operator.');
  } else if (secrets) parts.push(`No secret was found in the ${secrets.scanned} files that were read.`);

  const scan = getLastDependencyScan();
  if (!scan) parts.push('The libraries have not been checked for known vulnerabilities since ISL started.');
  else {
    const found = scan.projects.flatMap((p) => (p.top || []).map((t) => ({ ...t, dir: p.dir, ecosystem: p.ecosystem })));
    const seen = new Set();
    const list = found.sort(worst).filter((t) => { const k = `${t.ecosystem} ${t.name}`; return !seen.has(k) && seen.add(k); }).slice(0, 12);
    const dark = scan.projects.filter((p) => p.status !== 'ok').length;
    if (list.length) {
      parts.push(`Libraries with a known vulnerability:\n${list.map((t) => `- ${t.name}${t.version ? ` ${t.version}` : ''} (${t.ecosystem}, ${t.dir === '.' ? 'the project' : t.dir}) — ${t.severity}${t.title ? `: ${String(t.title).slice(0, 140)}` : ''}${t.fixed ? ` · fixed in ${t.fixed}` : ''}`).join('\n')}\n`
        + 'What counts is whether this project calls the weak part. Look at how it uses the library before you propose an upgrade, and read what the upgrade breaks.');
    } else parts.push('No library with a serious known vulnerability was found.');
    if (dark) parts.push(`${dark} list(s) of libraries could not be checked: do not say that they are safe.`);
  }

  const copyleft = (licences?.flagged || []).filter((l) => /^copyleft/.test(l.why)).slice(0, 8);
  if (copyleft.length) parts.push(`Libraries whose licence can put conditions on this project:\n${copyleft.map((l) => `- ${l.name} ${l.version || ''} — ${l.license}`).join('\n')}\nThis is a decision of the operator: report it, do not replace a library for it.`);

  return parts.length ? `WHAT THE SCANS OF ISL FOUND. Start from here: what is certain comes before what is only suspected.\n${asData(parts.join('\n\n'), 'results of the scans')}` : '';
}

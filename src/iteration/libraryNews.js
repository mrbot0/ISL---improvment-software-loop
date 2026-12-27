import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ACTIVE_PROJECT_ID, REPO_ROOT } from '../config.js';
import { directDependencies } from '../core/dependencyManifests.js';
import { get } from '../core/outbound.js';
import { inspect } from '../core/untrusted.js';
import { lookupAllowed } from '../deploy/depScan.js';
import { log } from '../logger.js';
import { appendEgress } from '../platform/platformDb.js';

/**
 * WHAT IS NEW IN THE LIBRARIES THIS PROJECT USES.
 *
 * Other products say what a project could offer; its own libraries say what it could do with less code. Their
 * release notes are read for that.
 *
 * To ask about newer versions, the names of the libraries go to the registry of their language and to GitHub. That
 * is the same consent as looking up their vulnerabilities, so it is the same switch. With it off only the notes that
 * came with the installed copies are read, and nothing leaves this machine.
 */
const lg = log.for('library-news');
const DAY = 24 * 3600_000;
const LOOK_AT = 12; // libraries asked about in one research
const TELL = 4; // libraries reported

const numbers = (v) => (/^[vV]?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(v || '')) || []).slice(1, 4).map((n) => Number(n || 0));
export function newer(a, b) {
  const [x, y] = [numbers(a), numbers(b)];
  if (!x.length || !y.length) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
/** A fix brings nothing to build on: only a new major or minor version is news. */
const isNews = (latest, have) => newer(latest, have) && (numbers(latest)[0] !== numbers(have)[0] || numbers(latest)[1] !== numbers(have)[1]);

const at = encodeURIComponent;
const parsed = (text) => { const v = JSON.parse(text); if (!v || typeof v !== 'object') throw new Error('not an answer'); return v; };
/** Where each registry says which version is the last, and where the source is. */
const REGISTRY = {
  npm: { url: (n) => `https://registry.npmjs.org/${at(n).replace(/^%40/, '@')}/latest`, read: (a) => ({ latest: a.version, links: [a.repository?.url ?? a.repository, a.homepage] }) },
  PyPI: { url: (n) => `https://pypi.org/pypi/${at(n)}/json`, read: (a) => ({ latest: a.info.version, links: [...Object.values(a.info.project_urls || {}), a.info.home_page] }) },
  'crates.io': { url: (n) => `https://crates.io/api/v1/crates/${at(n)}`, read: (a) => ({ latest: a.crate.max_stable_version, links: [a.crate.repository] }) },
  RubyGems: { url: (n) => `https://rubygems.org/api/v1/gems/${at(n)}.json`, read: (a) => ({ latest: a.version, links: [a.source_code_uri, a.changelog_uri, a.homepage_uri] }) },
  Packagist: { url: (n) => `https://repo.packagist.org/p2/${n.split('/').map(at).join('/')}.json`, read: (a, n) => { const [v] = a.packages[n]; return { latest: v.version, links: [v.source?.url] }; } },
  Pub: { url: (n) => `https://pub.dev/api/packages/${at(n)}`, read: (a) => ({ latest: a.latest.version, links: [a.latest.pubspec.repository, a.latest.pubspec.homepage] }) },
  Hex: { url: (n) => `https://hex.pm/api/packages/${at(n)}`, read: (a) => ({ latest: a.latest_stable_version, links: Object.values(a.meta?.links || {}) }) },
  Go: { url: (n) => `https://proxy.golang.org/${n.replace(/[A-Z]/g, (c) => `!${c.toLowerCase()}`)}/@latest`, read: (a, n) => ({ latest: a.Version, links: [`https://${n}`] }) },
};
const repoOf = (links) => { for (const l of links) { const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?].*)?$/.exec(String(l || '')); if (m) return `${m[1]}/${m[2]}`; } return null; };

const clip = (s, n) => { const t = String(s || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\n{2,}/g, '\n').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** The part of a changelog above the installed version. */
export function above(changelog, have) {
  const lines = String(changelog).split(/\r?\n/);
  const heads = lines.map((l, i) => ({ i, v: /^(?:#{1,4}\s*)?(?:\[)?(?:[\w@/-]+[@ ])?[vV]?(\d+\.\d+(?:\.\d+)?)\b/.exec(l)?.[1] })).filter((h) => h.v && (/^#|^\[|^v/i.test(lines[h.i]) || /^[=-]{3,}/.test(lines[h.i + 1] || '') || /^\d+\.\d+\.\d+\s*(?:$|[(/-])/.test(lines[h.i])));
  const first = heads.findIndex((h) => newer(h.v, have));
  if (first < 0) return '';
  const stop = heads.slice(first).find((h) => !newer(h.v, have));
  return lines.slice(heads[first].i, stop ? stop.i : heads[first].i + 120).join('\n');
}

async function notesOf(repo, name, have, ask) {
  try {
    const list = JSON.parse(await ask(`https://api.github.com/repos/${repo}/releases?per_page=40`));
    const short = name.split(/[/:]/).pop();
    const mine = (Array.isArray(list) ? list : []).filter((r) => !r.draft && !r.prerelease)
      // One repository can hold many packages, each with its own tags: `core@2.1.0`, `cli-v3.0.0`.
      .map((r) => ({ ...r, who: /^(.*?)[@/_-]?v?\d+\.\d+/.exec(r.tag_name)?.[1] || '', v: /(\d+\.\d+(?:\.\d+)?)/.exec(r.tag_name)?.[1] }))
      .filter((r) => r.v && (!r.who || r.who === name || r.who.split('/').pop() === short) && isNews(r.v, have) && r.body?.trim());
    if (mine.length) return mine.slice(0, 3).map((r) => `${r.v}: ${clip(r.body, 700)}`).join('\n');
  } catch { /* no releases there: the changelog may be in the repository */ }
  for (const file of ['CHANGELOG.md', 'HISTORY.md', 'CHANGES.md']) {
    try { const text = above(await ask(`https://raw.githubusercontent.com/${repo}/HEAD/${file}`), have); if (text) return clip(text, 1800); } catch { /* it has another name */ }
  }
  return '';
}

/** What came with the copy that is installed. */
function installedNotes(root, dep) {
  if (dep.ecosystem !== 'npm') return '';
  const dir = path.join(root, dep.dir, 'node_modules', dep.name);
  let file;
  try { file = fs.readdirSync(dir).find((f) => /^(?:changelog|history|changes)\.(?:md|markdown|txt)$/i.test(f)); } catch { return ''; }
  if (!file) return '';
  const [major] = numbers(dep.version);
  return clip(above(fs.readFileSync(path.join(dir, file), 'utf8').slice(0, 300_000), `${Math.max(0, major - 1)}.9999.0`), 900);
}

const answers = new Map(); // address → what was answered, for a day: an iteration every few minutes must not ask again
async function askOnce(address) {
  const kept = answers.get(address);
  if (kept && Date.now() - kept.at < DAY) { if (kept.text === null) throw new Error('not there'); return kept.text; }
  appendEgress({
    projectId: ACTIVE_PROJECT_ID, purpose: 'library-news', provider: new URL(address).hostname, model: null, host: new URL(address).hostname, destination: 'remote', decision: 'allow',
    reason: null, bytes: Buffer.byteLength(address), parts: 1, redactions: 0, tripwires: [], payloadSha: crypto.createHash('sha256').update(address).digest('hex'), payload: null,
  });
  const res = await get(address, { headers: { 'user-agent': 'improvement-loop', accept: 'application/json, text/plain' }, timeoutMs: 8000 });
  // A registry that is busy is asked again the next time; a page that is not there is not.
  if (res.status === 200 || res.status === 404) { if (answers.size > 500) answers.clear(); answers.set(address, { at: Date.now(), text: res.status === 200 ? res.text : null }); }
  if (res.status !== 200) throw new Error(`answered ${res.status}`);
  return res.text;
}

/** One library somebody is working on: the last version there is, and what changed since the one in use. */
export async function notesFor(name, { root = REPO_ROOT, ask = askOnce, online = lookupAllowed() } = {}) {
  const dep = directDependencies(root).find((d) => d.name === String(name || '').trim());
  if (!dep) return `This project does not declare a library called "${String(name || '').slice(0, 80)}". Use the name as it is written in the file that declares it.`;
  const have = dep.version || 'a version that is not written';
  const copy = installedNotes(root, dep);
  if (!online || !REGISTRY[dep.ecosystem]) {
    return `${dep.name}: this project uses ${have}. ${online ? 'Its registry is not one ISL can ask' : 'Asking about newer versions is not allowed by the operator'}, so say in finish() which version a person should check.`
      + (copy ? `\nFrom the notes of the installed copy:\n${copy}` : '');
  }
  try {
    const r = REGISTRY[dep.ecosystem];
    const { latest, links } = r.read(parsed(await ask(r.url(dep.name))), dep.name);
    if (!dep.version || !newer(latest, dep.version)) return `${dep.name}: this project uses ${have}, and the last version is ${latest}. There is nothing to move to.`;
    const repo = repoOf(links);
    const notes = repo ? await notesOf(repo, dep.name, dep.version, ask) : '';
    const said = `${dep.name}: this project uses ${have}, the last version is ${latest}.\n${notes ? `What the newer versions say of themselves:\n${notes}` : 'Its release notes were not found: look for them with read_docs.'}`;
    inspect(said, repo ? `https://github.com/${repo}` : dep.name);
    return said;
  } catch (err) { return `${dep.name}: this project uses ${have}. Its registry could not be asked (${err.message}).${copy ? `\n${copy}` : ''}`; }
}

/**
 * @returns {Promise<{lines: string[], looked: number, online: boolean}>} `lines` is text written by other people:
 *          it goes to a model only between the marks of untrusted.js.
 */
export async function libraryNews({ root = REPO_ROOT, ask = askOnce, online = lookupAllowed(), order = () => Math.random() - 0.5, signal } = {}) {
  const deps = directDependencies(root).filter((d) => d.version);
  if (!online) {
    const lines = [];
    for (const d of [...deps].sort(order).slice(0, 40)) {
      const text = installedNotes(root, d);
      if (text) lines.push(`- ${d.name} ${d.version} (installed) — what its versions brought:\n${text}`);
      if (lines.length >= TELL) break;
    }
    return { lines, looked: deps.length, online };
  }
  const asked = deps.filter((d) => REGISTRY[d.ecosystem]).sort(order).slice(0, LOOK_AT);
  const behind = (await Promise.all(asked.map(async (d) => {
    try {
      const r = REGISTRY[d.ecosystem];
      const { latest, links } = r.read(parsed(await ask(r.url(d.name))), d.name);
      return isNews(latest, d.version) ? { ...d, latest: String(latest).replace(/^v/i, ''), repo: repoOf(links) } : null;
    } catch { return null; }
  }))).filter(Boolean);
  const lines = [];
  for (const d of behind) {
    if (lines.length >= TELL || signal?.aborted) break;
    const notes = d.repo ? await notesOf(d.repo, d.name, d.version, ask) : '';
    const line = `- ${d.name}: this project has ${d.version}, the last one is ${d.latest}${notes ? `. What the newer versions say of themselves:\n${notes}` : ' (its notes were not found)'}`;
    inspect(line, d.repo ? `https://github.com/${d.repo}` : d.name);
    lines.push(line);
  }
  if (asked.length) lg.info(`${asked.length} library(ies) asked about, ${behind.length} with a newer version`);
  return { lines, looked: asked.length, online };
}

import fs from 'node:fs';
import path from 'node:path';
import { asData } from '../core/untrusted.js';
import { egressPolicy, guardEgress, redactText } from '../core/egress.js';
import { masker } from '../core/mask.js';
import { projectRoots } from '../core/projectRoots.js';
import { get } from '../core/outbound.js';
import { pageText } from '../iteration/websearch.js';

/**
 * The documentation of a library, one page at a time.
 *
 * The copy that came with the installed version is read first: it describes the version the project really uses,
 * and nothing leaves the machine. A page on the web is opened only when the operator's data policy lets this
 * project talk to the outside, and only on the sites below: an agent that may open any address can be led to one,
 * and an address is a way to carry something out.
 */

/** The sites that document a language, a runtime or a widely used library, each written by who makes it. */
export const OFFICIAL_DOCS = new Set([
  'developer.mozilla.org', 'www.w3.org', 'html.spec.whatwg.org', 'www.rfc-editor.org', 'nodejs.org', 'www.typescriptlang.org',
  'react.dev', 'vuejs.org', 'svelte.dev', 'angular.dev', 'nextjs.org', 'vite.dev', 'expressjs.com', 'fastify.dev', 'docs.nestjs.com',
  'docs.python.org', 'packaging.python.org', 'docs.djangoproject.com', 'flask.palletsprojects.com', 'fastapi.tiangolo.com', 'docs.sqlalchemy.org', 'docs.pytest.org',
  'go.dev', 'pkg.go.dev', 'doc.rust-lang.org', 'docs.rs', 'docs.oracle.com', 'docs.spring.io', 'kotlinlang.org', 'learn.microsoft.com',
  'www.php.net', 'laravel.com', 'symfony.com', 'docs.ruby-lang.org', 'guides.rubyonrails.org', 'hexdocs.pm', 'api.dart.dev', 'docs.flutter.dev',
  'docs.swift.org', 'developer.apple.com', 'developer.android.com', 'www.postgresql.org', 'dev.mysql.com', 'www.sqlite.org', 'redis.io', 'www.mongodb.com',
  'docs.docker.com', 'kubernetes.io', 'docs.github.com', 'owasp.org', 'cheatsheetseries.owasp.org',
]);

const MOST = 9000;
const NAME = /^(?:@[\w.-]+\/)?[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/;

const README = /^(?:readme(?:\.(?:md|markdown|rst|txt))?|metadata|docs?\.md)$/i;
const readmeIn = (dir) => {
  try { return fs.readdirSync(dir).filter((f) => README.test(f)).map((f) => path.join(dir, f))[0] ?? null; } catch { return null; }
};

/** The site-packages of the virtual environments a project keeps in its own folder. */
function pythonHomes(at) {
  const out = [];
  for (const env of ['.venv', 'venv', 'env']) {
    out.push(path.join(at, env, 'Lib', 'site-packages'));
    try { for (const v of fs.readdirSync(path.join(at, env, 'lib'))) out.push(path.join(at, env, 'lib', v, 'site-packages')); } catch { /* no such environment */ }
  }
  return out;
}

/** The documentation that came with the installed copy: {file, version} or null. */
export function installedDocs(root, name) {
  if (typeof name !== 'string' || !NAME.test(name) || name.split('/').includes('..')) return null;
  for (const project of ['.', ...projectRoots(root)]) {
    const at = path.join(root, project);
    for (const dir of [path.join(at, 'node_modules', name), path.join(at, 'vendor', name)]) {
      const file = readmeIn(dir);
      if (!file) continue;
      let version = null;
      try { version = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version ?? null; } catch { /* not every kind of package says it there */ }
      return { file, version };
    }
    const plain = name.toLowerCase().replace(/[-_.]+/g, '_');
    for (const home of pythonHomes(at)) {
      let dirs;
      try { dirs = fs.readdirSync(home); } catch { continue; }
      const m = dirs.map((d) => /^(.+)-([\w.!+]+)\.dist-info$/.exec(d)).find((x) => x && x[1].toLowerCase().replace(/[-_.]+/g, '_') === plain);
      const file = m && readmeIn(path.join(home, m[0]));
      if (file) return { file, version: m[2] };
    }
  }
  return null;
}

/** The part of a text that speaks of something, or its beginning with the list of its headings. */
export function sectionOf(text, find) {
  const lines = String(text).split(/\r?\n/);
  if (find) {
    const words = String(find).toLowerCase();
    const heading = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.toLowerCase().includes(words));
    const at = heading >= 0 ? heading : lines.findIndex((l) => l.toLowerCase().includes(words));
    if (at < 0) return null;
    return lines.slice(Math.max(0, at - 3), at + 160).join('\n').slice(0, MOST);
  }
  if (text.length <= MOST) return text;
  const headings = lines.filter((l) => /^#{1,3}\s/.test(l)).slice(0, 60);
  return `${text.slice(0, MOST - 2000)}\n[…]\n${headings.length ? `Headings of the rest (ask for one with "find"):\n${headings.join('\n').slice(0, 1900)}` : ''}`;
}

/** The address of a page that may be opened, or why it may not. */
export function officialPage(address, policy = egressPolicy()) {
  let url;
  try { url = new URL(String(address)); } catch { return { why: 'That is not the address of a page.' }; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return { why: 'Only a plain https address can be opened.' };
  if (policy.mode === 'local-only') return { why: 'The operator keeps this project on this machine: no page of the web can be opened. Use the installed copy ("package") or the code of the project.' };
  const known = OFFICIAL_DOCS.has(url.hostname) && policy.mode === 'any';
  if (!known && !policy.approvedHosts.includes(url.hostname)) {
    return { why: `${url.hostname} is not among the documentation sites that can be opened${policy.mode === 'any' ? `: ${[...OFFICIAL_DOCS].slice(0, 12).join(', ')} and others like them` : ''}.` };
  }
  url.search = ''; //  what a page needs to be found is in its path; the rest is where something could be carried out
  url.hash = '';
  const page = decodeURIComponent(url.pathname);
  // Four numbers with dots are a version here, not a computer.
  const names = /MASKED_(?!ADDRESS_)/.test(masker(policy.alsoHide).mask(page));
  if (url.pathname.length > 200 || redactText(page).count || names) return { why: 'That address does not look like a page of a manual.' };
  return { url };
}

/** @returns {Promise<string>} what the agent reads */
export async function readDocs(root, { package: name = null, url = null, find = null } = {}, { fetchPage = get } = {}) {
  if (name) {
    const doc = installedDocs(root, name);
    if (doc) {
      const text = sectionOf(fs.readFileSync(doc.file, 'utf8').slice(0, 400_000), find);
      if (text === null) return `The documentation of ${name} does not mention "${find}". Ask without "find" to see its headings.`;
      return `=== ${name}${doc.version ? ` ${doc.version}` : ''}, documentation of the installed copy ===\n${asData(text, `documentation of ${name}`)}`;
    }
    if (!url) return `There is no documentation of "${name}" beside the installed copy. Give the address of its official page in "url", or look at how the project already uses it with search_code.`;
  }
  if (!url) return 'Give the name of a library in "package", or the address of an official page in "url".';
  const page = officialPage(url);
  if (page.why) return page.why;
  guardEgress({ purpose: 'documentation', provider: 'web', url: page.url.href, parts: [page.url.href] });
  let res;
  // A redirect is judged like the address that was asked for, before anything is sent to where it leads.
  const follow = (to) => {
    if (officialPage(to.href).why) throw Object.assign(new Error(`The page leads to another site (${to.hostname}), which was not opened.`), { elsewhere: true });
    guardEgress({ purpose: 'documentation', provider: 'web', url: to.href, parts: [to.href] });
  };
  try { res = await fetchPage(page.url.href, { headers: { accept: 'text/html,text/plain,text/markdown' }, follow }); } catch (e) { return e.elsewhere ? e.message : `The page did not answer: ${e.message}`; }
  if (res.status !== 200) return `The page answered ${res.status}: it is not there, or it moved.`;
  if (!/^text\/(?:html|plain|markdown)|application\/xhtml/i.test(res.type)) return 'That address is not a page of text.';
  const whole = /html/i.test(res.type) ? pageText(res.text, { lines: true }) : res.text;
  const text = sectionOf(whole, find);
  if (text === null) return `The page does not mention "${find}".`;
  return `=== ${page.url.href} ===\n${asData(text, page.url.href)}`;
}

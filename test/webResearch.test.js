import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { tempDir } from './tempDir.js';
import '../src/db_iteration.js';
import { openProjectDb } from '../src/db.js';
import { askEngines, engines, readDuck, searchState } from '../src/iteration/searchEngines.js';
import { readPage } from '../src/iteration/websearch.js';
import { above, libraryNews, newer } from '../src/iteration/libraryNews.js';
import { directDependencies } from '../src/core/dependencyManifests.js';
import { ideaPrompt } from '../src/iteration/researcher.js';

/** Where a search is asked, what happens when an engine cannot be read, and what the libraries say of themselves. */

const WIDE = `<div><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa%3Fb%3D100%2525&amp;rut=1">One &amp; <b>two</b></a>
  <a class="result__snippet" href="x">First <b>words</b></a></div><div><a class="result__a" href="https://example.com/c">Three</a></div>`;
const LITE = "<td><a rel=\"nofollow\" href=\"https://example.com/d\" class='result-link'>Four</a></td><tr><td class='result-snippet'> Some\n words </td></tr>";

test('both pages of DuckDuckGo are read, and a page that is new is not taken for an empty one', () => {
  assert.deepEqual(readDuck(WIDE), [{ title: 'One & two', snippet: 'First words', url: 'https://example.com/a?b=100%25' }, { title: 'Three', snippet: '', url: 'https://example.com/c' }]);
  assert.deepEqual(readDuck(LITE), [{ title: 'Four', snippet: 'Some words', url: 'https://example.com/d' }]);
  assert.deepEqual(readDuck('<div class="no-results">No results.</div>'), []);
  assert.throws(() => readDuck('<main><article class="hit">New look</article></main>'), /written in a way ISL does not read/);
  assert.throws(() => readDuck('<form id="challenge-form">bots use DuckDuckGo too</form>'), /proof that a person is searching/);
});

test('the next engine is asked when one cannot be read, and it is said when none can', async () => {
  const good = { name: 'B', host: 'b', search: async () => [{ title: 't', snippet: 's', url: null }] };
  const bad = { name: 'A', host: 'a', search: async () => { throw Object.assign(new Error('its page is new'), { unreadable: true }); } };
  const asked = [];
  const leave = (e, q) => { asked.push([e.name, q]); return q; };
  assert.equal((await askEngines('x', { among: [bad, good], leave })).length, 1);
  assert.deepEqual(asked, [['A', 'x'], ['B', 'x']]);
  assert.equal(searchState().blind, false);
  assert.match(searchState().problem, /A: its page is new/);
  good.search = async () => { throw new Error('boom'); };
  assert.deepEqual(await askEngines('x', { among: [bad, good], leave }), []);
  assert.equal(searchState().blind, true);
  const empty = { name: 'B', host: 'b', search: async () => [] };
  assert.deepEqual(await askEngines('x', { among: [empty, bad], leave: (e, q) => { assert.equal(e.name, 'B'); return q; } }), []);
});

test('a question to a search engine passes the same door as everything that leaves this machine', async () => {
  const { setEgressPolicy } = await import('../src/core/egress.js');
  const { listEgress } = await import('../src/platform/platformDb.js');
  const heard = [];
  const engine = { name: 'E', host: 'localhost', search: async (q) => { heard.push(q); return []; } };
  await askEngines('booking apps AKIAIOSFODNN7EXAMPLE', { among: [engine] });
  assert.match(heard[0], /^booking apps «redacted:/);
  assert.equal(listEgress({ limit: 1 })[0].redactions, 1);
  setEgressPolicy({ webSearch: false });
  await askEngines('booking apps', { among: [engine] });
  assert.equal(heard.length, 1);
  assert.match(searchState().problem, /E: the operator turned web searches off/);
  assert.equal(listEgress({ limit: 1 })[0].decision, 'deny');
  assert.equal(await readPage('https://example.com/'), '');
  setEgressPolicy({ webSearch: true });
});

test('the search engine of the operator comes first', async () => {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    assert.equal(u.pathname, '/s/search');
    assert.equal(u.searchParams.get('format'), 'json');
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ results: [{ title: u.searchParams.get('q'), content: 'words', url: 'https://example.com' }, { title: 'bad', content: '', url: 'javascript:alert(1)' }] }));
  });
  await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); });
  try {
    const env = { ISL_SEARXNG_URL: `http://127.0.0.1:${server.address().port}/s/`, ISL_BRAVE_SEARCH_KEY: 'k' };
    const list = engines(env);
    assert.deepEqual(list.map((e) => e.name), ['SearXNG', 'Brave', 'DuckDuckGo', 'DuckDuckGo Lite']);
    assert.deepEqual(await askEngines('a & b', { among: list.slice(0, 1) }), [{ title: 'a & b', snippet: 'words', url: 'https://example.com' }, { title: 'bad', snippet: '', url: null }]);
  } finally { server.close(); }
  assert.deepEqual(engines({}).map((e) => e.name), ['DuckDuckGo', 'DuckDuckGo Lite']);
});

const project = () => {
  const root = tempDir('news');
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  put('package.json', JSON.stringify({ dependencies: { alpha: '^1.2.0', gamma: '3.0.0' }, devDependencies: { '@s/beta': '^2.0.0' } }));
  put('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/alpha': { version: '1.2.0' }, 'node_modules/@s/beta': { version: '2.1.0' }, 'node_modules/deep': { version: '9.0.0' }, 'node_modules/gamma': { version: '3.0.0' } } }));
  put('tool/go.mod', 'module x\nrequire (\n\tgithub.com/a/b v1.1.0\n\tgithub.com/c/d v1.0.0 // indirect\n)\n');
  put('node_modules/alpha/package.json', '{ "version": "1.2.1" }');
  put('node_modules/alpha/CHANGELOG.md', '# Changes\n\n## 1.2.1\n- a small repair\n\n## 1.2.0\n- can sort by itself\n\n## 0.9.0\n- old\n');
  return root;
};

test('the libraries the project asks for are told from the ones they bring', () => {
  const files = ['package.json', 'package-lock.json', 'tool/go.mod'];
  assert.deepEqual(directDependencies(project(), { files }).map((d) => `${d.ecosystem} ${d.name} ${d.version}`).sort(),
    ['Go github.com/a/b v1.1.0', 'npm @s/beta 2.1.0', 'npm alpha 1.2.1', 'npm gamma 3.0.0']);
});

test('without the consent of the operator nothing is asked: what is installed already says something', async () => {
  const { lines, online } = await libraryNews({ root: project(), online: false, ask: () => assert.fail('nothing leaves this machine'), order: () => 0 });
  assert.equal(online, false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^- alpha 1\.2\.1 \(installed\)[\s\S]*can sort by itself/);
  assert.doesNotMatch(lines[0], /old/);
});

test('with it, the notes of the newer versions are read, each from where its library keeps them', async () => {
  const pages = {
    'https://registry.npmjs.org/alpha/latest': { version: '1.2.9', repository: { url: 'git+https://github.com/o/alpha.git' } },
    'https://registry.npmjs.org/@s%2Fbeta/latest': { version: '3.0.0', repository: 'https://github.com/o/mono' },
    'https://registry.npmjs.org/gamma/latest': { version: '4.1.0', repository: { url: 'git@github.com:o/gamma.git' } },
    'https://proxy.golang.org/github.com/a/b/@latest': { Version: 'v1.5.0' },
    'https://api.github.com/repos/o/mono/releases?per_page=40': [
      { tag_name: 'other@3.0.0', body: 'not mine' }, { tag_name: '@s/beta@3.0.0', body: 'It can **stream** ([docs](https://x)).' },
      { tag_name: '@s/beta@3.0.0-rc.1', prerelease: true, body: 'early' }, { tag_name: '@s/beta@2.1.0', body: 'had it' },
    ],
    'https://api.github.com/repos/o/gamma/releases?per_page=40': [],
    'https://raw.githubusercontent.com/o/gamma/HEAD/CHANGELOG.md': '# Changelog\n\n## [4.1.0] - 2026-01-01\n- keeps a cache\n\n## [3.0.0]\n- old\n',
  };
  const asked = [];
  const ask = async (url) => { asked.push(url); if (!(url in pages)) throw new Error('not there'); return typeof pages[url] === 'string' ? pages[url] : JSON.stringify(pages[url]); };
  const { lines } = await libraryNews({ root: project(), online: true, ask, order: () => 0 });
  const of = (name) => lines.find((l) => l.startsWith(`- ${name}:`));
  assert.equal(of('alpha'), undefined, 'a repair is not news');
  assert.match(of('@s/beta'), /this project has 2\.1\.0, the last one is 3\.0\.0[\s\S]*3\.0\.0: It can \*\*stream\*\* \(docs\)\./);
  assert.doesNotMatch(of('@s/beta'), /not mine|early|had it/);
  assert.match(of('gamma'), /keeps a cache/);
  assert.doesNotMatch(of('gamma'), /old/);
  assert.match(of('github.com/a/b'), /its notes were not found/);
  assert.ok(!asked.some((u) => u.includes('deep')));
  assert.equal(newer('v2.0.0', '1.9.9'), true);
  assert.equal(newer('1.0', '1.0.0'), false);
  assert.equal(above('nothing here', '1.0.0'), '');
});

test('the news go to the model as data, with what to make of them', () => {
  openProjectDb(path.join(tempDir('news-db'), 'project.db'));
  const { user } = ideaPrompt({ count: 2, news: ['- alpha: this project has 1, the last one is 2'] });
  assert.match(user, /What is new in the libraries this project already uses:\n[\s\S]*- alpha: this project has 1/);
  assert.doesNotMatch(ideaPrompt({ count: 2 }).user, /What is new in the libraries/);
});

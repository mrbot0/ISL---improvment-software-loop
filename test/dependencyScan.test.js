import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openProjectDb } from '../src/db.js';
import { readDependencies } from '../src/core/dependencyManifests.js';
import { parseToml } from '../src/core/toml.js';
import { askOsv, cvss3 } from '../src/deploy/osv.js';
import { allowLookup, scanDependencies } from '../src/deploy/depScan.js';
import { tempDir } from './tempDir.js';

/** No test here reaches the network: osv.dev and npm are played by functions. */

let root;
const write = (files) => {
  root = tempDir('deps');
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); }
  return Object.keys(files);
};
const names = (d) => d.packages.map((p) => `${p.name}@${p.version}`);

before(() => { openProjectDb(path.join(tempDir('depsdb'), 'p.sqlite')); });

test('every package manager is read in its own format', () => {
  const FILES = {
    'web/package-lock.json': JSON.stringify({ packages: { '': { name: 'web' }, 'node_modules/left': { version: '1.0.0', license: 'MIT' }, 'node_modules/@a/b/node_modules/left': { version: '2.0.0' } } }),
    'old/yarn.lock': '"@a/b@^1.0.0", "@a/b@^1.1.0":\n  version "1.2.0"\n\nleft@^1:\n  version "1.0.0"\n',
    'api/poetry.lock': '[[package]]\nname = "django"\nversion = "4.2.0"\n\n[package.dependencies]\nname = "no"\n',
    'job/requirements.txt': '# tools\nflask==2.0.1\nrequests>=2\nuvicorn[standard]==0.20.0 ; python_version > "3"\n-r other.txt\n',
    'go/go.mod': 'module x\n\nrequire (\n\tgithub.com/a/b v1.2.3\n\tgithub.com/c/d v0.1.0 // indirect\n)\n',
    'rs/Cargo.lock': '[[package]]\nname = "mine"\nversion = "0.1.0"\n\n[[package]]\nname = "serde"\nversion = "1.0.1"\nsource = "registry+x"\n',
    'rb/Gemfile.lock': 'GEM\n  remote: https://rubygems.org/\n  specs:\n    rails (7.0.0)\n      rack (>= 2)\n    rack (2.2.0-x86_64-linux)\n\nPLATFORMS\n  ruby\n',
    'php/composer.lock': '{"packages":[{"name":"a/b","version":"v1.2.0","license":["MIT"]}],"packages-dev":[]}',
    'net/X.csproj': '<Project><ItemGroup><PackageReference Include="Serilog" Version="2.10.0" /><PackageReference Include="Loose" Version="$(V)" /></ItemGroup></Project>',
    'jvm/pom.xml': '<project><version>9</version><properties><v>5.3.0</v></properties><dependencies><dependency><groupId>org.s</groupId><artifactId>core</artifactId><version>${v}</version></dependency></dependencies></project>',
  };
  const files = write(FILES);
  const got = Object.fromEntries(readDependencies(root, { files }).map((d) => [d.dir, d]));
  assert.deepEqual(names(got.web), ['left@1.0.0', 'left@2.0.0']);
  assert.equal(got.web.packages[0].license, 'MIT');
  assert.deepEqual(names(got.old), ['@a/b@1.2.0', 'left@1.0.0']);
  assert.deepEqual(names(got.api), ['django@4.2.0']);
  assert.deepEqual([names(got.job), got.job.loose], [['flask@2.0.1', 'uvicorn@0.20.0'], 2], '"at least 2" is not a version anybody can look up, and other.txt is not read');
  assert.deepEqual(names(got.go), ['github.com/a/b@v1.2.3', 'github.com/c/d@v0.1.0']);
  assert.deepEqual(names(got.rs), ['serde@1.0.1'], 'its own package is not a dependency');
  assert.deepEqual(names(got.rb), ['rails@7.0.0', 'rack@2.2.0']);
  assert.deepEqual(names(got.php), ['a/b@1.2.0']);
  assert.deepEqual([names(got.net), got.net.loose], [['Serilog@2.10.0'], 1]);
  assert.deepEqual(names(got.jvm), ['org.s:core@5.3.0']);
});

test('a lock file is believed over the manifest next to it', () => {
  const files = write({ 'requirements.txt': 'flask==1.0\n', 'poetry.lock': '[[package]]\nname = "flask"\nversion = "2.0"\n' });
  assert.deepEqual(readDependencies(root, { files }).map(names), [['flask@2.0']]);
});

test('what could not be read is kept and said, never dropped', () => {
  const FILES = {
    'web/package-lock.json': '{"packages": oops',
    'ui/package.json': '{"dependencies":{"react":"^18.0.0","left":"1.0.0"},"devDependencies":{"mine":"workspace:*"}}',
    'mono/package.json': '{"workspaces":["packages/*","!packages/old"]}',
    'mono/package-lock.json': '{"packages":{"node_modules/left":{"version":"1.0.0"}}}',
    'mono/packages/a/package.json': '{"dependencies":{"left":"^1"}}',
    'mono/packages/old/package.json': '{"dependencies":{"left":"^1"}}',
    'mono/tool/package.json': '{"dependencies":{"other":"^1"}}',
    'mono/packages/a/requirements.txt': 'flask>1\n',
    'uv/uv.lock': 'version = 1\n\n[[package]]\nname = "mine"\nsource = { editable = "." }\n\n[[package]]\nname = "flask"\nversion = "2.0.1" # pinned\nsource = { registry = "x" }\n',
    'uv/pyproject.toml': '[tool.uv.workspace]\nmembers = ["libs/*"]\nexclude = ["libs/x"]\n',
    'uv/libs/a/pyproject.toml': '[project]\ndependencies = ["flask"]\n',
    'uv/libs/a/requirements.txt': 'django>1\n',
    'uv/libs/x/pyproject.toml': '[project]\ndependencies = ["flask"]\n',
    'odd/yarn.lock': 'left@^1:\n    1.0.0\n',
    'setup/setup.py': 'setup(install_requires=read("deps"))\n',
    'dyn/pyproject.toml': '[project]\ndynamic = ["version", "dependencies"]\n',
    'git/Gemfile.lock': 'GIT\n  remote: https://example.com/x.git\n  specs:\n    x (1.0)\n\nGEM\n  specs:\n    rack (2.2.0)\n',
    'gomod/go.mod': 'module x\n\nrequire example.com/a v1.0.0\nrequire example.com/b v1.0.0\n\nrequire example.com/d v1.0.0\n\nreplace example.com/d v0.9.0 => ../d\nreplace example.com/a => example.com/c v2.0.0\nreplace example.com/b => ../b\n',
    'gr/build.gradle': 'dependencies {\n  implementation "a.b:c:1.0"\n  implementation libs.core\n  implementation project(":x")\n  api "d:e:$v"\n}\n',
    'job/requirements.txt': 'flask==2.0.1\ngit+https://example.com/x.git\nlib @ https://example.com/lib.whl\n-e git+https://example.com/y.git#egg=y\n-e .\n-rrequirements-dev.txt\n-r requirements-gone.txt\n-r https://example.com/requirements.txt\n-c constraints.txt\n--index-url https://example.com\n--something-new x\nclick==8.0 \\\n    --hash=sha256:00\n',
    'job/requirements-dev.txt': 'pytest==8.0\n',
    'py/pyproject.toml': '[project]\nname = "x"\ndependencies = [ # what it needs\n  "uvicorn[standard]>=0.2",\n  "django==4.2", # ]\n] # done\n\n[project.optional-dependencies]\n"x-y" = ["jinja2 == 3.1.0 ; python_version > \\"3\\""]\n\n[tool.other]\nname = "no"\n',
    'po/pyproject.toml': '[tool.poetry.dependencies]\npython = "^3.11"\nflask = "^2"\n"zope.interface" = "6.0"\n\n[tool.poetry.group.dev.dependencies.black]\nversion = "24.1.0"\n\n[tool.poetry.group."ci".dependencies]\nmine = { path = "../mine" }\nother = { git = "https://example.com/x.git" }\n',
    'broken/pyproject.toml': '[project]\ndependencies = [ "django==4.2"\n',
    'rs/Cargo.toml': '[package]\nname = "x"\n\n[dependencies]\nserde = "1.0.1"\nexact = "=2.0.0"\nmine = { path = "../mine" }\n\n[target."cfg(unix)".dependencies.libc]\nversion = "0.2"\n',
    'rb/Gemfile': "source 'https://rubygems.org'\ngem 'rails', '7.0.0'\ngem 'rack', '~> 2'\n",
    'php/composer.json': '{"require":{"php":">=8","a/b":"^1"}}',
    'app/pubspec.yaml': 'name: x\ndependencies:\n  flutter:\n    sdk: flutter\n  http: ^1.0.0\n  path: 1.8.0\n\nflutter:\n  uses-material-design: true\n',
    'ex/mix.exs': 'defp deps do\n  [{:phoenix, "~> 1.7"}, {:jason, "1.4.0"}, {:mine, path: "../mine"}]\nend\n',
  };
  const files = write(FILES);
  const got = Object.fromEntries(readDependencies(root, { files }).map((d) => [d.dir, [names(d), d.loose, d.unreadable]]));
  assert.deepEqual(got, {
    web: [[], 0, true],
    ui: [['left@1.0.0'], 1, false],
    mono: [['left@1.0.0'], 0, false],
    'mono/packages/a': [[], 1, false], // its requirements.txt: a workspace of npm says nothing about it
    'mono/packages/old': [[], 1, false],
    'mono/tool': [[], 1, false],
    uv: [['flask@2.0.1'], 0, false],
    'uv/libs/a': [[], 1, false],
    'uv/libs/x': [[], 1, false],
    odd: [[], 0, true],
    setup: [[], 0, true],
    dyn: [[], 1, false],
    git: [['rack@2.2.0'], 1, false],
    gomod: [['example.com/c@v2.0.0', 'example.com/d@v1.0.0'], 0, false],
    gr: [['a.b:c@1.0'], 2, false],
    job: [['flask@2.0.1', 'click@8.0', 'pytest@8.0'], 6, false],
    py: [['django@4.2', 'jinja2@3.1.0'], 1, false],
    po: [['zope.interface@6.0', 'black@24.1.0'], 2, false],
    broken: [[], 0, true],
    rs: [['exact@2.0.0'], 2, false],
    rb: [['rails@7.0.0'], 1, false],
    php: [[], 1, false],
    app: [['path@1.8.0'], 1, false],
    ex: [['jason@1.4.0'], 1, false],
  });
});

test('a list of packages written in TOML is read as TOML, or not at all', () => {
  const t = parseToml('a.b = 1 # one\n[c."d.e"]\nx = """\nlong \\\n   text"""\ny = [ 1, [ "2" ], # no\n { z = true, } ]\nwhen = 2024-01-01 10:00:00\n[[c.list]]\nn = \'\'\'raw \\n\'\'\'\n[[c.list]]\n[c.list.sub]\nk = "\\u0041\\"#"\n');
  assert.equal(JSON.stringify(t), JSON.stringify({ a: { b: 1 }, c: { 'd.e': { x: 'long text', y: [1, ['2'], { z: true }], when: '2024-01-01 10:00:00' }, list: [{ n: 'raw \\n' }, { sub: { k: 'A"#' } }] } }));
  for (const bad of ['a', 'a = ', 'a = "x', 'a = [1', 'a = 1 2', '[a', 'a = 1\na = 2', 'a = 1\n[a.b]\n', '= 1']) assert.throws(() => parseToml(bad), /^Error: line/, bad);
  assert.equal({}.polluted, undefined);
  parseToml('[__proto__]\npolluted = true\n');
  assert.equal({}.polluted, undefined);
});

test('the severity is the one of the CVSS specification', () => {
  assert.equal(cvss3('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H'), 9.8);
  assert.equal(cvss3('CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N'), 6.1);
  assert.equal(cvss3('CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N'), 5.5);
  assert.equal(cvss3('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N'), 0);
  assert.equal(cvss3('CVSS:4.0/AV:N'), null);
});

const osv = (known, advisories) => {
  const sent = [];
  return { sent, fetchImpl: async (url, init) => {
    if (init?.body) { const { queries } = JSON.parse(init.body); sent.push(queries); return { ok: true, json: async () => ({ results: queries.map((q) => (known[q.package.name] ? { vulns: known[q.package.name].map((id) => ({ id })) } : {})) }) }; }
    const v = advisories[decodeURIComponent(String(url).split('/').pop())];
    return v ? { ok: true, json: async () => v } : { ok: false, status: 404 };
  } };
};

test('one hole written by three lists is one hole, and the answer says what closes it', async () => {
  const { sent, fetchImpl } = osv({ flask: ['PYSEC-1', 'GHSA-1', 'GHSA-gone', 'X-1'] }, {
    'PYSEC-1': { aliases: ['CVE-1'], summary: 'a hole' },
    'GHSA-1': { aliases: ['CVE-1'], summary: 'a hole', database_specific: { severity: 'HIGH' }, affected: [{ package: { name: 'flask' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '2.0.2' }] }] }] },
    'GHSA-gone': { withdrawn: '2024-01-01' },
  });
  const ledger = [];
  const [found] = await askOsv([{ ecosystem: 'PyPI', packages: [{ name: 'flask', version: '2.0.1' }, { name: 'click', version: '8.0' }] }], { fetchImpl, record: (e) => ledger.push(e) });
  assert.deepEqual(found.map((f) => [f.severity, f.title, f.fixedIn]), [['high', 'a hole', '2.0.2'], ['unrated', 'X-1', null]]);
  assert.deepEqual(sent[0][0], { package: { ecosystem: 'PyPI', name: 'flask' }, version: '2.0.1' });
  assert.deepEqual([ledger[0].host, ledger[0].destination, ledger[0].parts], ['api.osv.dev', 'remote', 2], 'what left this computer is written down');
});

test('nobody asks the outside before a person agrees, and what was not checked is never "clean"', async () => {
  write({ 'web/package-lock.json': '{"packages":{"node_modules/left":{"version":"1.0.0"}}}', 'job/requirements.txt': 'flask==2.0.1\n', 'old/requirements.txt': 'flask>2\n' });
  let asked = 0;
  const auditNpm = async () => ({ vulnerabilities: { critical: 0, high: 1, moderate: 0, low: 0, info: 0, total: 1 }, top: [{ name: 'left', severity: 'high', title: 'x' }] });
  const ask = async (sets) => { asked++; return sets.map((s) => s.packages.map((p) => ({ ...p, severity: 'moderate', title: 'y' }))); };
  const status = (r) => Object.fromEntries(r.projects.map((p) => [p.dir, p.status]));

  const before = await scanDependencies({ root, auditNpm, ask });
  assert.deepEqual([status(before), asked, before.lookup, before.totals.total], [{ web: 'ok', job: 'held', old: 'loose' }, 0, false, 1]);
  allowLookup(true, 'test');
  const after = await scanDependencies({ root, auditNpm, ask });
  assert.deepEqual([status(after), after.totals.total, after.totals.moderate], [{ web: 'ok', job: 'ok', old: 'loose' }, 2, 1]);
  const down = await scanDependencies({ root, auditNpm: async () => null, ask: async () => { throw new Error('osv.dev answered 503'); } });
  assert.deepEqual(status(down), { web: 'unavailable', job: 'unavailable', old: 'loose' });
  assert.match(down.problem, /503/);
  assert.equal(allowLookup(false, 'test'), false);
});

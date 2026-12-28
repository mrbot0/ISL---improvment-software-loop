import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from '../config.js';
import { readDependencies } from './dependencyManifests.js';

/**
 * WHAT THIS PROJECT IS MADE OF, AND UNDER WHICH LICENCE.
 *
 * The list of the packages comes from the lock files, for every language ISL can read. The licence is read where the
 * package manager left the package on this computer: nothing is asked of the network. A package that is not installed
 * here is in the list all the same, and is counted as one whose licence nobody has read: not as a problem, and not as
 * "all fine".
 */
const COPYLEFT = /^(?:[AL]?GPL|GNU|SSPL|EUPL|CDDL|MPL|Mozilla|EPL|Eclipse|OSL|CC-BY-SA|Common Development)/i;
const PERMISSIVE = /^(?:MIT|Expat|ISC|(?:New |Modified |Simplified |3-Clause |2-Clause )?BSD|Apache|(?:The )?Unlicense|CC0|0BSD|Python|PSF|Zlib|BlueOak|BSL-1|Boost|WTFPL|Public Domain|CC-BY-[34]|Artistic|NCSA|Unicode|X11|HPND)/i;

/** "MIT OR GPL-3.0" lets you choose, "MIT AND GPL-3.0" does not. */
export function licenceKind(licence) {
  const kinds = String(licence || '').replace(/[()]/g, ' ').split(/\s+OR\s+|\s*\/\s*|\s*;\s*/i).map((choice) => {
    const parts = choice.split(/\s+AND\s+|\s*,\s*/i).map((p) => p.trim()).filter(Boolean);
    if (parts.some((p) => COPYLEFT.test(p))) return 'copyleft';
    return parts.length && parts.every((p) => PERMISSIVE.test(p)) ? 'permissive' : 'unknown';
  });
  return ['permissive', 'unknown', 'copyleft'].find((k) => kinds.includes(k)) || 'unknown';
}

/* ----------------------- where each package manager leaves it ----------------------- */

const read = (...at) => { try { return fs.readFileSync(path.join(...at), 'utf8'); } catch { return null; } };
const inside = (...at) => { try { return fs.readdirSync(path.join(...at), { withFileTypes: true }); } catch { return []; } };
const parsed = (text) => { try { return JSON.parse(text); } catch { return null; } };
const one = (re, text) => re.exec(text || '')?.[1]?.trim() || null;

/** A licence known by its own words, for the package managers that only keep the file. */
const WORDS = [
  [/GNU AFFERO GENERAL PUBLIC LICENSE/i, 'AGPL-3.0'], [/GNU LESSER GENERAL PUBLIC LICENSE/i, 'LGPL'], [/GNU GENERAL PUBLIC LICENSE\s+Version 2/i, 'GPL-2.0'],
  [/GNU GENERAL PUBLIC LICENSE/i, 'GPL-3.0'], [/Mozilla Public License,? (?:Version|v\.?) ?2/i, 'MPL-2.0'], [/Apache License\s+Version 2/i, 'Apache-2.0'],
  [/Permission is hereby granted, free of charge/i, 'MIT'], [/Permission to use, copy, modify, and(?:\/or)? distribute this software/i, 'ISC'],
  [/Neither the name of/i, 'BSD-3-Clause'], [/Redistribution and use in source and binary forms/i, 'BSD-2-Clause'], [/This is free and unencumbered software/i, 'Unlicense'],
];
function fromWords(dir) {
  const file = inside(dir).find((e) => e.isFile() && /^(?:licen[cs]e|copying|unlicense)(?:[.-].*)?$/i.test(e.name));
  const text = file && read(dir, file.name)?.slice(0, 20_000);
  return text ? WORDS.find(([re]) => re.test(text))?.[1] ?? null : null;
}

const npmLicence = (pj) => (typeof pj?.license === 'string' ? pj.license : pj?.license?.type || pj?.licenses?.map?.((l) => l.type || l).join(' OR ') || null);
/** The folders from this one up to the root of the project: a package can be installed in any of them. */
function upwards(root, dir) {
  const out = [];
  for (let at = path.join(root, dir); ; at = path.dirname(at)) {
    out.push(at);
    if (path.relative(root, at) === '' || at === path.dirname(at)) return out;
  }
}
const pyName = (name) => name.toLowerCase().replace(/[-_.]+/g, '_');
function sitePackages(root, dir) {
  const out = [];
  for (const at of upwards(root, dir)) for (const env of ['.venv', 'venv', 'env']) {
    if (fs.existsSync(path.join(at, env, 'Lib', 'site-packages'))) out.push(path.join(at, env, 'Lib', 'site-packages'));
    for (const e of inside(at, env, 'lib')) if (/^python3/.test(e.name)) out.push(path.join(at, env, 'lib', e.name, 'site-packages'));
  }
  return out;
}
/** `License: UNKNOWN`, or the whole text of a licence pasted in one line, say nothing. */
const said = (v) => (v && v.length < 80 && !/^(?:unknown|dual license|see license)/i.test(v) ? v : null);

const there = (folders) => folders.find((at) => fs.existsSync(at)) ?? null;
const distInfo = (root, dir) => new Map(sitePackages(root, dir).flatMap((at) => inside(at).filter((e) => e.name.endsWith('.dist-info')).map((e) => [pyName(e.name.slice(0, -10).split('-')[0]), path.join(at, e.name)])));
const cargo = (home) => { const at = path.join(home, '.cargo', 'registry', 'src'); return inside(at).map((e) => path.join(at, e.name)); };
const goModule = (home, p) => path.join(home, 'go', 'pkg', 'mod', ...`${p.name.replace(/[A-Z]/g, (c) => `!${c.toLowerCase()}`)}@${p.version}`.split('/'));
const bundles = (root, dir) => upwards(root, dir).flatMap((at) => inside(at, 'vendor', 'bundle', 'ruby').map((e) => path.join(at, 'vendor', 'bundle', 'ruby', e.name)));
const pubCache = (home) => [path.join(home, '.pub-cache'), path.join(home, 'AppData', 'Local', 'Pub', 'Cache')].flatMap((x) => inside(x, 'hosted').map((e) => path.join(x, 'hosted', e.name)));

/** The same for the folder where the code of a package is. A package of .NET or Java comes without its code. */
const WHERE = {
  npm: (root, dir) => (p) => ({ folder: there(upwards(root, dir).map((at) => path.join(at, 'node_modules', p.name))) }),
  PyPI: (root, dir) => {
    const known = distInfo(root, dir);
    // The files are next to those of the others: the package keeps a list of its own.
    return (p) => {
      const at = known.get(pyName(p.name));
      const files = (at && read(at, 'RECORD')?.split(/\r?\n/).map((l) => l.split(',')[0]).filter((f) => f.endsWith('.py') && !f.startsWith('..'))) || [];
      return { folder: at ? path.dirname(at) : null, files: files.map((f) => path.join(path.dirname(at), f)) };
    };
  },
  'crates.io': (_root, _dir, home) => { const places = cargo(home); return (p) => ({ folder: there(places.map((x) => path.join(x, `${p.name}-${p.version}`))) }); },
  Go: (_root, _dir, home) => (p) => ({ folder: there([goModule(home, p)]) }),
  RubyGems: (root, dir) => { const at = bundles(root, dir); return (p) => ({ folder: there(at.map((x) => path.join(x, 'gems', `${p.name}-${p.version}`))) }); },
  Packagist: (root, dir) => (p) => ({ folder: there([path.join(root, dir, 'vendor', p.name)]) }),
  Pub: (_root, _dir, home) => { const at = pubCache(home); return (p) => ({ folder: there(at.map((x) => path.join(x, `${p.name}-${p.version}`))) }); },
  Hex: (root, dir) => (p) => ({ folder: there([path.join(root, dir, 'deps', p.name)]) }),
};

/** For each ecosystem a function that prepares what it needs once, and answers `(package) => licence or null`. */
const LOOK = {
  npm: (root, dir) => (p) => p.license || upwards(root, dir).map((at) => npmLicence(parsed(read(at, 'node_modules', p.name, 'package.json')))).find(Boolean),
  PyPI: (root, dir) => {
    const known = distInfo(root, dir);
    return (p) => {
      const at = known.get(pyName(p.name));
      const text = at && read(at, 'METADATA')?.split(/\r?\n\r?\n/)[0];
      return one(/^License-Expression:\s*(.+)$/m, text) || said(one(/^License:\s*(.+)$/m, text)) || one(/^Classifier: License :: (?:OSI Approved :: )?(.+)$/m, text) || (at && (fromWords(at) || fromWords(path.join(at, 'licenses'))));
    };
  },
  'crates.io': (_root, _dir, home) => {
    const places = cargo(home);
    return (p) => places.map((x) => one(/^license\s*=\s*"([^"]+)"/m, read(x, `${p.name}-${p.version}`, 'Cargo.toml'))).find(Boolean);
  },
  Go: (_root, _dir, home) => (p) => fromWords(goModule(home, p)),
  RubyGems: (root, dir) => {
    const specs = bundles(root, dir).map((at) => path.join(at, 'specifications'));
    return (p) => specs.map((at) => one(/\.licenses\s*=\s*\[([^\]]*)\]/, read(at, `${p.name}-${p.version}.gemspec`))?.match(/"([^"]+)"/g)?.map((x) => x.slice(1, -1)).join(' OR ')).find(Boolean);
  },
  Packagist: (root, dir) => (p) => p.license || [parsed(read(root, dir, 'vendor', p.name, 'composer.json'))?.license].flat().filter(Boolean).join(' OR '),
  NuGet: (_root, _dir, home) => (p) => one(/<license type="expression">([^<]+)</, read(home, '.nuget', 'packages', p.name.toLowerCase(), p.version.toLowerCase(), `${p.name.toLowerCase()}.nuspec`)),
  Maven: (_root, _dir, home) => (p) => {
    const [group, artifact] = p.name.split(':');
    return one(/<licenses>[\s\S]*?<name>([^<]+)</, read(home, '.m2', 'repository', ...group.split('.'), artifact, p.version, `${artifact}-${p.version}.pom`));
  },
  Pub: (_root, _dir, home) => {
    const at = pubCache(home);
    return (p) => at.map((x) => fromWords(path.join(x, `${p.name}-${p.version}`))).find(Boolean);
  },
  Hex: (root, dir) => (p) => one(/\{<<"licenses">>,\s*\[<<"([^"]+)">>/, read(root, dir, 'deps', p.name, 'hex_metadata.config')) || fromWords(path.join(root, dir, 'deps', p.name)),
};

/** Without a lock file the versions of an npm project are only ranges: what is installed says which ones they are. */
function installedNpm(root, dir) {
  const at = path.join(root, dir, 'node_modules');
  return inside(at).filter((e) => e.isDirectory() && !e.name.startsWith('.')).flatMap((e) => (e.name.startsWith('@') ? inside(at, e.name).map((s) => `${e.name}/${s.name}`) : [e.name]))
    .map((name) => parsed(read(at, name, 'package.json'))).filter((pj) => pj?.name && pj.version).map((pj) => ({ name: pj.name, version: pj.version, license: npmLicence(pj) }));
}

/** Every package of the project once, with its licence or null. `withCode`: and where its code is on this computer. */
export function components({ root = REPO_ROOT, home = os.homedir(), withCode = false } = {}) {
  const out = new Map();
  for (const set of readDependencies(root)) {
    const licenceOf = LOOK[set.ecosystem]?.(root, set.dir, home) || (() => null);
    const codeOf = (withCode && WHERE[set.ecosystem]?.(root, set.dir, home)) || (() => ({}));
    const list = set.ecosystem === 'npm' && !set.locked ? installedNpm(root, set.dir) : set.packages;
    for (const p of list) {
      const key = `${set.ecosystem}\0${p.name}\0${p.version}`;
      const known = out.get(key) || { ecosystem: set.ecosystem, name: p.name, version: p.version, licence: licenceOf(p) || null, files: [], dirs: [], ...(withCode ? { code: codeOf(p) } : {}) };
      if (!known.files.includes(set.file)) { known.files.push(set.file); known.dirs.push(set.dir); }
      out.set(key, known);
    }
  }
  return [...out.values()];
}

/** The licences of the project, and the ones somebody should look at. */
export function licenceInventory({ root = REPO_ROOT, home } = {}) {
  const all = components({ root, home });
  const seen = new Map();
  const projects = new Map();
  const flagged = [];
  for (const c of all) {
    c.dirs.forEach((dir) => {
      const p = projects.get(`${dir}\0${c.ecosystem}`) || { dir, ecosystem: c.ecosystem, packages: 0, unread: 0 };
      p.packages++;
      if (!c.licence) p.unread++;
      projects.set(`${dir}\0${c.ecosystem}`, p);
    });
    if (!c.licence) continue;
    const kind = licenceKind(c.licence);
    const row = seen.get(c.licence) || { license: c.licence, count: 0, category: kind };
    row.count++;
    seen.set(c.licence, row);
    if (kind !== 'permissive') flagged.push({ name: c.name, version: c.version, ecosystem: c.ecosystem, license: c.licence, why: kind === 'copyleft' ? 'copyleft — review before shipping' : 'unrecognised licence — needs review' });
  }
  flagged.sort((a, b) => a.why.localeCompare(b.why) || a.name.localeCompare(b.name));
  return {
    packages: all.length, unread: all.filter((c) => !c.licence).length, projects: [...projects.values()], byLicence: [...seen.values()].sort((a, b) => b.count - a.count),
    flagged: flagged.slice(0, 100), flaggedCount: flagged.length, scannedAt: Date.now(),
  };
}

/* ----------------------------- the bill of materials ----------------------------- */

const enc = (s) => encodeURIComponent(s).replace(/%2F/g, '/').replace(/%3A/g, ':');
const PURL = {
  npm: (n) => `npm/${n.startsWith('@') ? `%40${enc(n.slice(1))}` : enc(n)}`, PyPI: (n) => `pypi/${enc(n.toLowerCase().replace(/_/g, '-'))}`, Go: (n) => `golang/${enc(n)}`,
  'crates.io': (n) => `cargo/${enc(n)}`, RubyGems: (n) => `gem/${enc(n)}`, Packagist: (n) => `composer/${enc(n)}`, NuGet: (n) => `nuget/${enc(n)}`,
  Maven: (n) => `maven/${enc(n.replace(':', '/'))}`, Pub: (n) => `pub/${enc(n)}`, Hex: (n) => `hex/${enc(n)}`,
};
export const purl = (c) => `pkg:${(PURL[c.ecosystem] || ((n) => `generic/${enc(n)}`))(c.name)}@${enc(c.version)}`;

/** The names a tool recognises as they are. Everything else is written as a name, which is always allowed. */
const SPDX = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Unlicense', 'CC0-1.0', 'Zlib', 'MPL-2.0', 'GPL-2.0-only', 'GPL-2.0-or-later', 'GPL-3.0-only', 'GPL-3.0-or-later', 'AGPL-3.0-only', 'AGPL-3.0-or-later', 'LGPL-2.1-only', 'LGPL-2.1-or-later', 'LGPL-3.0-only', 'LGPL-3.0-or-later', 'BlueOak-1.0.0', 'Python-2.0', 'PSF-2.0', 'BSL-1.0', 'EPL-2.0', 'CC-BY-3.0', 'CC-BY-4.0', 'WTFPL', 'Unicode-3.0', 'Artistic-2.0']);
function licencesOf(licence) {
  if (!licence) return {};
  const parts = licence.replace(/[()]/g, ' ').split(/\s+(?:OR|AND)\s+/).map((p) => p.trim());
  if (parts.length > 1 && parts.every((p) => SPDX.has(p))) return { licenses: [{ expression: licence }] };
  return { licenses: [{ license: SPDX.has(licence) ? { id: licence } : { name: licence } }] };
}

/** The list of what the software is made of, in the CycloneDX format that customers and auditors ask for. */
export function billOfMaterials({ root = REPO_ROOT, home, name = path.basename(root), version = 'unknown', tool = '0' } = {}) {
  return {
    $schema: 'http://cyclonedx.org/schema/bom-1.5.schema.json', bomFormat: 'CycloneDX', specVersion: '1.5', serialNumber: `urn:uuid:${crypto.randomUUID()}`, version: 1,
    metadata: { timestamp: new Date().toISOString(), tools: { components: [{ type: 'application', name: 'ISL', version: tool }] }, component: { type: 'application', 'bom-ref': 'project', name, version } },
    components: components({ root, home }).map((c) => {
      const [group, own] = c.ecosystem === 'Maven' ? c.name.split(':') : c.ecosystem === 'npm' && c.name.startsWith('@') ? c.name.split('/') : [null, c.name];
      return { type: 'library', 'bom-ref': purl(c), ...(group ? { group } : {}), name: own, version: c.version, purl: purl(c), ...licencesOf(c.licence), properties: c.files.map((f) => ({ name: 'isl:file', value: f })) };
    }),
  };
}

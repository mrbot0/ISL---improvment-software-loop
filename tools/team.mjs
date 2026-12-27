#!/usr/bin/env node
/**
 * The team that comes with ISL, taken from the folder of its plugin and written in `src/agents/team.json`.
 *
 *   node tools/team.mjs "<folder of the plugin>"
 *
 * Only what ISL reads goes in: the agents (not the ones whose work somebody does here already: `DONE_BY`), the skills they
 * load or name with their pages (not how that team works together: `THEIR_WAY`), and the table that says when a reviewer is
 * called. No script. Projects get the new team the next time they are opened.
 */
import fs from 'node:fs';
import path from 'node:path';
import { findPlugins, readHead, readPlugin } from '../src/agents/pluginFolder.js';
import { DONE_BY, TAKEN_OVER, THEIR_WAY, TRADE_GUIDES } from '../src/agents/teamWork.js';

const [plugin, ...others] = findPlugins(path.resolve(process.argv[2] ?? ''));
if (others.length) { console.error(`There is more than one plugin here: ${[plugin, ...others].map((p) => p.root).join(', ')}`); process.exit(2); }
const { root } = plugin;
const files = {};
const take = (...at) => {
  const file = path.join(root, ...at);
  if (fs.existsSync(file)) files[at.join('/')] = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
};
const names = (...at) => { try { return fs.readdirSync(path.join(root, ...at)).sort(); } catch { return []; } };

take('.claude-plugin', 'plugin.json');
for (const a of names('agents')) if (a.endsWith('.md') && !/^readme/i.test(a) && !Object.hasOwn(DONE_BY, a.slice(0, -3))) take('agents', a);
const { agents } = readPlugin(root);
const loaded = Object.keys(files).filter((f) => f.startsWith('agents/')).flatMap((f) => [readHead(files[f]).head.skills ?? []].flat());
const used = new Set([...loaded, ...agents.flatMap((a) => a.guides), ...Object.values({ ...TRADE_GUIDES, ...TAKEN_OVER }).flat()].map((s) => String(s).trim().split(/[:/]/).at(String(s).includes(':') ? -1 : 0)));
for (const s of names('skills')) {
  take('skills', s, 'templates', 'routing.yaml');
  if (!used.has(s) || THEIR_WAY.includes(s)) continue;
  take('skills', s, 'SKILL.md');
  for (const page of names('skills', s, 'references')) if (page.endsWith('.md')) take('skills', s, 'references', page);
}
const about = JSON.parse(files['.claude-plugin/plugin.json']);
fs.writeFileSync(new URL('../src/agents/team.json', import.meta.url), `${JSON.stringify({ name: about.name, version: about.version, license: about.license, files }, null, 1)}\n`);
const count = (re) => Object.keys(files).filter((f) => re.test(f)).length;
console.log(`${count(/^agents\//)} agents, ${count(/SKILL\.md$/)} skills, ${count(/\/references\//)} pages`);

import { REPO_ROOT } from '../config.js';
import { projectCache } from '../core/projectCache.js';
import { gitAsync } from '../sandbox/worktree.js';
import { inventoryServices } from '../services/inventory.js';
import { readContracts } from '../services/contracts.js';
import { dependentsOf } from './blastRadius.js';
import { coverageForFile, lastCoverage } from './coverageRun.js';
import { impactRanked } from './impactRank.js';
import { scanFiles } from './structuralScan.js';

/** THE PROJECT SEEN FROM ABOVE: its files, how much each one matters, and which parts lean on which. */

const DAYS = 90;
const MOST_FILES = 4000;
const _map = projectCache('project-map', { ttlMs: 60_000 });
const _changes = projectCache('recent-changes', { ttlMs: 10 * 60_000 });

/** How many times each file changed lately: Map file → { n, at }. Empty where git cannot say. */
export async function recentChanges(root = REPO_ROOT) {
  const kept = _changes.peek();
  if (kept) return kept;
  const out = await gitAsync(['-c', 'core.quotepath=off', 'log', `--since=${DAYS} days ago`, '--no-merges', '--relative', '--name-only', '--format=%x00%ct'], root).catch(() => '');
  const seen = new Map();
  for (const commit of out.split('\0').slice(1)) {
    const [at, ...files] = commit.split('\n');
    for (const f of files.filter(Boolean)) {
      const was = seen.get(f);
      seen.set(f, was ? { n: was.n + 1, at: was.at } : { n: 1, at: Number(at) * 1000 }); // the newest comes first
    }
  }
  // Another project may have been opened while git was answering: its changes are not these.
  return root === REPO_ROOT ? _changes.set(seen) : seen;
}

export async function projectMap() {
  const root = REPO_ROOT;
  const changes = await recentChanges();
  if (root !== REPO_ROOT) return projectMap(); // another project was opened meanwhile
  return _map.get(() => {
    const measured = !!lastCoverage()?.available;
    const { scanned, top } = impactRanked({ limit: Infinity });
    const files = top.sort((a, b) => b.lines - a.lines).slice(0, MOST_FILES).map((f) => ({
      file: f.file, lines: f.lines, risk: f.score, dependents: f.dependents, tested: f.tested,
      covered: measured ? coverageForFile(f.file)?.pct ?? null : null,
      changes: changes.get(f.file)?.n ?? 0, changedAt: changes.get(f.file)?.at ?? null,
    }));
    return { files, left: scanned - files.length, measured, days: DAYS };
  });
}

const FEW = 8; //    parts wanted: under this many, the largest folder is opened
const MANY = 16; //  parts at most: over this a drawing says nothing

/** The folders worth a box each: opened from the largest, until there are enough of them. */
export function partsOf(files) {
  let parts = [{ dir: '', files, whole: false }];
  const inside = (dir, f) => (dir ? f.slice(dir.length + 1) : f).split('/');
  for (;;) {
    const next = parts.filter((p) => !p.whole).sort((a, b) => b.files.length - a.files.length)[0];
    if (!next || (parts.length >= FEW && next.files.length < files.length / 3)) return parts.map(({ dir, files: f }) => ({ dir, files: f }));
    const here = [];
    const below = new Map();
    for (const f of next.files) {
      const [first, ...rest] = inside(next.dir, f);
      if (!rest.length) { here.push(f); continue; }
      const dir = next.dir ? `${next.dir}/${first}` : first;
      below.set(dir, [...(below.get(dir) || []), f]);
    }
    if (!below.size || parts.length - 1 + below.size + (here.length ? 1 : 0) > MANY) { next.whole = true; continue; }
    parts = parts.filter((p) => p !== next).concat([...below].map(([dir, f]) => ({ dir, files: f, whole: false })), here.length ? [{ dir: next.dir, files: here, whole: true }] : []);
  }
}

/** Which folder uses which, and through how many files. */
export function folderGraph(files = scanFiles().filter((f) => !f.isTest).map((f) => f.file), usedBy = dependentsOf) {
  const parts = partsOf(files);
  const partOf = new Map(parts.flatMap((p) => p.files.map((f) => [f, p.dir])));
  const edges = new Map();
  for (const f of files) {
    for (const user of usedBy(f)) {
      const from = partOf.get(user), to = partOf.get(f);
      if (from === undefined || from === to) continue;
      const key = `${from}\n${to}`;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  return {
    of: 'folders',
    nodes: parts.map((p) => ({ id: p.dir || '.', files: p.files.length })).sort((a, b) => a.id.localeCompare(b.id)),
    edges: [...edges].map(([key, count]) => { const [from, to] = key.split('\n'); return { from: from || '.', to: to || '.', count }; }),
  };
}

/** The services when the project has them; the folders otherwise. */
const _graph = projectCache('dependency-graph', { ttlMs: 60_000 });
export function dependencyGraph() {
  return _graph.get(() => {
    const { services } = inventoryServices();
    if (services.length < 2) return folderGraph();
    const names = new Set(services.map((s) => s.name));
    const edges = new Map(services.flatMap((s) => s.dependsOn.map((to) => [`${s.name}\n${to}`, { from: s.name, to, count: 0 }])));
    for (const c of readContracts().calls) {
      if (!names.has(c.from) || !names.has(c.to) || c.from === c.to) continue;
      const key = `${c.from}\n${c.to}`;
      edges.set(key, { from: c.from, to: c.to, count: (edges.get(key)?.count || 0) + 1 });
    }
    return { of: 'services', nodes: services.map((s) => ({ id: s.name, files: s.files, state: s.state, health: s.health ?? null })), edges: [...edges.values()] };
  });
}

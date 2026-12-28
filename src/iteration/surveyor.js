import fs from 'node:fs';
import path from 'node:path';
import { CODE_DIRS, REPO_ROOT, modelFor } from '../config.js';
import { SURVEY } from '../core/answerShapes.js';
import { llmJson } from './llm.js';
import { evidenceFromHistory } from './proposalEvidence.js';
import { rulesFor } from '../memory/standingRules.js';
import { llmGate } from '../core/semaphore.js';
import { addFeature, topFunctions, listFeatures, countFeaturesByStatus } from '../db_iteration.js';
import { inventoryServices } from '../services/inventory.js';
import { vetTaskPaths } from './pathGuard.js';
import { findTestFile, isTestPath } from './implementer.js';
import { briefingFor } from '../context/fleetBriefing.js';
import { inferArea } from '../core/decisionNetwork.js';
import { describeShape, repoShape } from '../core/projectRoots.js';
import { isCodeLanguage, languageOf } from '../languages.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';
import { DATA_RULE, asData } from '../core/untrusted.js';

/**
 * The Surveyor.
 *
 * The backlog used to come from a web-research phase that ran every iteration and
 * invented "marketplace features" from the model's imagination — none of them tied
 * to a single real file in this repository. That is exactly how the fleet ended up
 * planning TypeScript microservices that don't exist.
 *
 * This replaces guessing with looking. Periodically (every N runs) the Surveyor
 * reads the ACTUAL code, gathers concrete evidence — real hotspots, real TODOs at
 * real line numbers, big files with no test, integration seams that are missing a
 * timeout — and turns THAT into backlog items, each pinned to a file that exists.
 * Nothing it proposes can reference a path the repo doesn't have, because every
 * proposal is vetted against the real tree before it's accepted.
 */

const SKIP_DIR = /^(\..*|node_modules|dist|build|out|coverage|vendor|target|venv|__pycache__|__mocks__)$/;
const lg = log.for('surveyor');

/** Walk the code dirs, bounded, collecting file paths. */
function walk(dir, out = [], depth = 0) {
  if (depth > 12) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIR.test(e.name)) walk(p, out, depth + 1); }
    else if (isCodeLanguage(languageOf(e.name)) && !e.name.includes('.min.')) out.push(p);
  }
  return out;
}

const rel = (abs) => path.relative(REPO_ROOT, abs).replace(/\\/g, '/');

/**
 * Gather hard evidence from the real code. Everything here is a fact with a file
 * (and often a line) behind it — the raw material the model turns into a backlog,
 * so it can't drift into fiction.
 */
async function gatherEvidence() {
  const files = CODE_DIRS.flatMap((d) => walk(path.join(REPO_ROOT, d)));

  const todos = []; // {file, line, text}
  const swallowed = []; // {file, line}  errors caught and thrown away
  const sourceFiles = []; // {file, loc}

  let scanned = 0;
  for (const abs of files) {
    let src;
    try {
      src = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    const r = rel(abs);

    if (isTestPath(r)) continue;
    sourceFiles.push({ file: r, loc: src.split('\n').length });

    const lines = src.split('\n');
    lines.forEach((line, i) => {
      const m = line.match(/(?:\/\/|\/\*|\*|#|--|;)\s*(TODO|FIXME|HACK|XXX)\b:?\s*(.*)/i);
      if (m && todos.length < 40) todos.push({ file: r, line: i + 1, text: (m[2] || '').trim().slice(0, 120) });
    });
    for (const m of src.matchAll(/catch\s*(?:\([^)]*\))?\s*\{\s*\}|\bexcept\b[^:\n]*:\s*pass\b/g)) {
      if (swallowed.length < 20) swallowed.push({ file: r, line: src.slice(0, m.index).split('\n').length });
    }

    if (++scanned % 50 === 0) await new Promise((res) => setImmediate(res));
  }

  // Coverage gaps: the biggest source files with no test file of their own.
  const coverageGaps = [];
  for (const f of sourceFiles.filter((x) => x.loc >= 60).sort((a, b) => b.loc - a.loc).slice(0, 200)) {
    if (coverageGaps.length >= 25) break;
    if (!findTestFile(REPO_ROOT, f.file)) coverageGaps.push(f);
  }

  // Hotspots straight from the catalogue (already grounded in real code).
  const hotspots = topFunctions(20)
    .filter((h) => h.complexity >= 8 || h.todos > 0 || h.fanIn >= 20)
    .map((h) => ({ file: h.path, name: h.name, complexity: h.complexity, fanIn: h.fanIn, todos: h.todos }));

  // Integration seams from the services inventory.
  const services = inventoryServices();
  const seamFindings = services.services
    .flatMap((s) => s.findings.map((f) => ({ ...f, service: s.name })))
    .slice(0, 15);

  return { fileCount: files.length, sourceCount: sourceFiles.length, todos, swallowed, coverageGaps, hotspots, seamFindings, servicesHealth: services.health };
}

/** Turn the evidence into a compact, model-readable brief. */
function evidenceBrief(ev) {
  const block = (title, rows) => (rows.length ? `${title}:\n${rows.join('\n')}` : '');
  return [
    `Repository: ${ev.sourceCount} source files${ev.seamFindings.length && ev.servicesHealth != null ? ` · integration health ${ev.servicesHealth}/100` : ''}.\n${describeShape(repoShape(REPO_ROOT))}`,
    block(
      'HOTSPOTS (heaviest real functions — candidates for a focused refactor or a test)',
      ev.hotspots.map((h) => `- ${h.file}#${h.name} — complexity ${h.complexity}, fan-in ${h.fanIn}${h.todos ? `, ${h.todos} TODO` : ''}`),
    ),
    block(
      'TODO / FIXME left in the code (real markers, real lines)',
      ev.todos.length ? [asData(ev.todos.map((t) => `- ${t.file}:${t.line} — ${t.text || '(no text)'}`).join('\n'), 'comments of the code')] : [],
    ),
    block(
      'COVERAGE GAPS (substantial files with no test file of their own)',
      ev.coverageGaps.map((c) => `- ${c.file} (${c.loc} lines)`),
    ),
    block(
      'SWALLOWED ERRORS (caught and thrown away)',
      ev.swallowed.map((s) => `- ${s.file}:${s.line}`),
    ),
    block(
      'INTEGRATION SEAMS (between this project and what it calls)',
      ev.seamFindings.map((f) => `- ${f.file}${f.line ? `:${f.line}` : ''} — ${f.detail}`),
    ),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Run a survey: read the code, propose a grounded backlog, and add the real ones.
 *
 * @param {object} opts
 * @param {number} [opts.maxNew]  how many items to try to add
 * @param {boolean} [opts.signal]
 * @returns {Promise<{summary, added, evidence}>}
 */
export async function survey({ maxNew = 12, signal, logger = lg } = {}) {
  emit('survey.started', {});
  logger.info?.('surveying the codebase for grounded backlog items…');

  const ev = await gatherEvidence();
  // A model asked to review nothing invents something.
  if (!ev.fileCount) {
    emit('survey.finished', { added: 0, rejected: 0, evidence: { hotspots: 0, todos: 0, coverageGaps: 0 } });
    return { summary: 'There is no code to look at yet', added: 0, rejected: 0, evidence: ev, tokensIn: 0, tokensOut: 0 };
  }
  const existing = listFeatures({ limit: 80 }).map((f) => f.title);

  /*
   * Il nome del progetto NON va cablato qui.
   *
   * Questo prompt nominava un prodotto preciso: vero per il progetto su cui è stato scritto,
   * falso per ogni altro che ISL governa. Un proponente convinto di guardare un altro
   * prodotto propone lavoro per quel prodotto — ed è lo stesso difetto che era già stato corretto
   * nel planner e qui era rimasto.
   */
  const system = `
You are a staff engineer doing a codebase review of THIS project. What it
is and what must never break is described by the evidence and, when there is one, the briefing below —
not by anything you may assume from a name. Below is HARD EVIDENCE gathered from the actual repository — real
files, real line numbers, real gaps. Turn the most valuable of it into concrete, buildable
backlog items.

IRON RULE: every item MUST name a "file" that appears in the evidence above. Do not invent files,
directories, services, or a different tech stack. If it isn't in the evidence, you may not propose it.

Prefer, in order: a missing test for untested business logic; a real TODO/FIXME worth closing; a
swallowed error that hides a real failure; an integration seam missing a timeout or contract; a
genuine refactor of a hotspot that is measurably too complex. Each item is ONE focused change.

Return ONLY JSON: {"items":[{"title","description","file","priority","kind"}]} where
priority is 1-100 (higher = more valuable), kind is "test"|"fix"|"refactor"|"feature".

${DATA_RULE}`.trim();

  const user = [
    briefingFor('surveyor'),
    evidenceBrief(ev),
    /*
     * La storia, non solo il codice.
     *
     * Il proponente guardava esclusivamente lo stato PRESENTE del repository: file veri, righe
     * vere, lacune vere. Nulla gli diceva che su un certo file quattro tentativi su quattro erano
     * finiti in rollback, quindi lo riproponeva. È l'origine del problema che l'operatore aveva
     * descritto per primo — sprecare iterazioni per riottenere lo stesso fallimento.
     */
    evidenceFromHistory(),
    // Le regole permanenti: una proposta che le viola nasce già destinata a essere respinta.
    rulesFor('planner'),
    existing.length ? `\nAlready in the backlog (do NOT repeat):\n${asData(existing.slice(0, 50).join('\n'), 'the backlog')}` : '',
    `\nPropose up to ${maxNew} items. Every "file" must be one from the evidence.`,
  ].filter(Boolean).join('\n');

  let items = [];
  let usage = { promptTokens: 0, evalTokens: 0 };
  let failure = null;
  try {
    const r = await llmGate.run(() => llmJson({ system, user, model: modelFor('research'), purpose: 'survey', temperature: 0.4, schema: SURVEY, signal }), signal);
    usage = r.usage || usage;
    items = Array.isArray(r.data?.items) ? r.data.items : Array.isArray(r.data) ? r.data : [];
  } catch (err) {
    if (err.message === 'interrupted') throw err;
    failure = err.message;
    logger.warn?.(`survey LLM failed: ${err.message}`);
  }

  // Only keep items whose file is real. This is the guardrail that makes the whole
  // thing trustworthy — a surveyed backlog is grounded by construction.
  let added = 0;
  let rejected = 0;
  for (const it of items.slice(0, maxNew)) {
    if (!it?.title || !it?.file) {
      rejected++;
      continue;
    }
    const vet = vetTaskPaths({ kind: it.kind === 'feature' ? 'feature' : 'improvement', files: [it.file] });
    if (!vet.viable) {
      rejected++;
      logger.info?.(`dropped surveyed item "${String(it.title).slice(0, 50)}" — ${vet.reason}`);
      continue;
    }
    const target = vet.files[0];
    const id = addFeature({
      title: String(it.title).slice(0, 160),
      // Pin the real target file into the description so the planner inherits it.
      description: `Target: ${target}\n${String(it.description || '').slice(0, 700)}`,
      area: inferArea([target]),
      source: 'survey',
      priority: Math.min(100, Math.max(1, Number(it.priority) || 55)),
    });
    if (id) added++;
  }

  const counts = countFeaturesByStatus();
  const summary =
    (failure ? `Read ${ev.sourceCount} files, but the model did not answer (${failure}) → ` : `Surveyed ${ev.sourceCount} files → `) +
    `${added} grounded backlog item(s)` +
    (rejected ? `, ${rejected} rejected (unreal/duplicate)` : '') +
    ` · backlog now ${counts.pending} pending`;
  emit('survey.finished', { added, rejected, evidence: { hotspots: ev.hotspots.length, todos: ev.todos.length, coverageGaps: ev.coverageGaps.length } });
  logger.info?.(summary);

  return { summary, added, rejected, evidence: ev, tokensIn: usage.promptTokens, tokensOut: usage.evalTokens };
}

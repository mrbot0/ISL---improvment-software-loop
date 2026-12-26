import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../config.js';
import { BaseManager } from '../managers/baseManager.js';
import { open as openPage } from '../managers/signals.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';
import { VIOLATIONS } from '../core/answerShapes.js';
import { llmJson } from '../iteration/llm.js';
import { notify } from '../db_iteration.js';
import { LANGUAGES, languageName } from '../languages.js';
import { projectKey } from '../context/contextManager.js';
import { getCodeStats, refreshCodeStats, sampleFilesByLanguage } from '../context/codeScan.js';
import { practicesForLanguages } from './bestPracticesDb.js';
import {
  addComplianceFinding,
  clearFindingsOf,
  filesChecked as filesSeen,
  forgetFiles,
  noteFileChecked,
  listComplianceFindings,
  recordComplianceRun,
  lastComplianceRun,
  complianceByLanguage,
  countOpenViolations,
} from './complianceDb.js';

const SEVERITY_WEIGHT = { critical: 12, high: 7, medium: 3, low: 1 };
const MAX_LANGUAGES = 8;
const FILES_PER_LANG = 3;
const SCORED_OVER = 9; // the score has always been about a check of nine files: over more of them the same defects weigh less
const MAX_FILE_CHARS = 8000;

const CHECK_SYSTEM = `You are a code-compliance auditor. You are given the BEST-PRACTICE RULES for a specific
programming language and one source file in that language. Report ONLY concrete, real violations of
those rules that you can see in the file. Return ONLY JSON:
{"violations":[{"title":"short name of the rule broken","message":"what is wrong and where, specifically","category":"security|performance|maintainability|reliability|style|testing","severity":"low|medium|high|critical","line":<number or null>}]}
Be precise and conservative — cite the actual problem in the code. If the file respects the rules, return {"violations":[]}. Max 8 violations.`;

/**
 * Check the active project's code against the best-practices knowledge base.
 * Works for EVERY language — including proprietary ones like ABAP, Apex and
 * COBOL — because the check is performed by the LLM against the rule set for
 * that language, not by a language-specific parser.
 *
 * Only an answer replaces what an earlier check found. A file the model did not answer about keeps its
 * findings, a language that was not asked for keeps all of them, and a check with no answer at all is
 * reported as a check that did not run, never as a pass.
 */
export async function runComplianceCheck({ signal, languages = null } = {}) {
  const project = projectKey();
  let stats = getCodeStats();
  if (!stats) stats = refreshCodeStats();

  const codeLangs = (stats.byLanguage || [])
    .filter((l) => l.pct != null) // real code, not markup/config
    .slice(0, MAX_LANGUAGES)
    .map((l) => l.key);
  const targetLangs = languages ? languages.filter((k) => codeLangs.includes(k)) : codeLangs;

  if (!targetLangs.length) {
    emit('compliance.checked', { languages: 0, violations: 0, score: null });
    return { languages: [], filesChecked: 0, violations: 0, score: null };
  }

  const samples = sampleFilesByLanguage({ languages: targetLangs, perLanguage: FILES_PER_LANG, seen: filesSeen() });
  const found = []; // the violations, kept here until every answer is in
  const unanswered = new Set();
  const answered = [];
  let failure = null;
  let filesChecked = 0;
  const perLang = {};

  for (const lang of targetLangs) {
    const files = samples[lang] || [];
    if (!files.length) continue;
    const rules = practicesForLanguages([lang]);
    const ruleText = rules.map((r) => `- [${r.severity}/${r.category}] ${r.title}: ${r.rule}`).join('\n');

    for (const f of files) {
      let content;
      try {
        content = fs.readFileSync(f.absPath, 'utf8').slice(0, MAX_FILE_CHARS);
      } catch {
        continue;
      }
      try {
        const r = await llmJson({
          purpose: 'compliance',
          system: CHECK_SYSTEM,
          user: `LANGUAGE: ${languageName(lang)}\n\nBEST-PRACTICE RULES:\n${ruleText}\n\nFILE: ${f.relPath}\n\`\`\`\n${content}\n\`\`\``,
          temperature: 0.2,
          schema: VIOLATIONS,
          signal,
        });
        if (projectKey() !== project) return { languages: [], filesChecked: 0, violations: 0, score: null, incomplete: 'the active project changed during the check' };
        if (!Array.isArray(r.data?.violations)) throw new Error('the model did not answer with a list of violations');
        filesChecked++;
        answered.push({ relPath: f.relPath, lang });
        for (const v of r.data.violations.filter((x) => x?.title || x?.message).slice(0, 8)) {
          found.push({
            language: lang,
            relPath: f.relPath,
            line: Number.isFinite(v.line) ? v.line : null,
            category: v.category || 'maintainability',
            severity: ['low', 'medium', 'high', 'critical'].includes(v.severity) ? v.severity : 'medium',
            title: v.title,
            message: v.message,
            practice: v.title,
          });
          perLang[lang] = (perLang[lang] || 0) + 1;
        }
      } catch (err) {
        if (signal?.aborted) throw err;
        unanswered.add(f.relPath);
        failure ??= err.message;
        log.warn('compliance', `check failed for ${f.relPath}: ${err.message}`);
      }
    }
  }

  if (projectKey() !== project) return { languages: [], filesChecked: 0, violations: 0, score: null, incomplete: 'the active project changed during the check' };
  if (!filesChecked) {
    const reason = failure || 'there was no file to read';
    emit('compliance.checked', { languages: 0, violations: 0, score: null, incomplete: reason });
    notify({
      kind: 'system',
      severity: 'warn',
      title: 'Compliance check could not run',
      body: `No file was checked: ${reason}. What the last check found is still listed.`,
      link: '#compliance',
    });
    return { languages: [], filesChecked: 0, violations: 0, score: null, incomplete: reason };
  }

  // Only the files looked at get a new answer. What is known about the others stays, except about those that are gone.
  const gone = [...new Set([...filesSeen().keys(), ...listComplianceFindings({ onlyOpen: true, limit: 10_000 }).map((v) => v.relPath)])]
    .filter((rel) => rel && !fs.existsSync(path.join(REPO_ROOT, rel)));
  clearFindingsOf([...gone, ...answered.map((f) => f.relPath)]);
  forgetFiles(gone);
  for (const f of answered) noteFileChecked(f.relPath, f.lang);
  for (const v of found) addComplianceFinding(v);
  const violations = found.length;

  // Score: start at 100, subtract severity-weighted violations, floor at 0.
  const penalty = listComplianceFindings({ onlyOpen: true, limit: 100_000 }).reduce((a, v) => a + (SEVERITY_WEIGHT[v.severity] || 3), 0);
  const known = filesSeen().size;
  const score = Math.max(0, Math.round(100 - (penalty * SCORED_OVER) / Math.max(SCORED_OVER, known)));
  recordComplianceRun({ languages: targetLangs, filesChecked, violations, score });
  const incomplete = unanswered.size ? `${unanswered.size} file(s) got no answer (${failure})` : null;
  emit('compliance.checked', { languages: targetLangs.length, filesChecked, violations, score, incomplete });
  notify({
    kind: 'system',
    severity: violations || incomplete ? 'warn' : 'info',
    title: violations ? `Compliance: ${violations} best-practice violation(s) found` : incomplete ? 'Compliance check incomplete' : 'Compliance check passed',
    body: `Checked ${filesChecked} file(s) across ${targetLangs.map(languageName).join(', ')}. Score ${score}/100.`
      + (incomplete ? ` ${incomplete}: what was known about them is kept.` : ''),
    link: '#compliance',
  });
  log.info('compliance', `checked ${filesChecked} file(s) across ${targetLangs.length} language(s) — ${violations} violation(s), score ${score}`);
  return { languages: targetLangs, filesChecked, violations, score, perLang, incomplete };
}

let running = false;
/** Start a check in the background, one at a time whoever asks. @returns {Promise|null} null when one is running already */
export function startComplianceCheck({ languages = null } = {}) {
  if (running) return null;
  running = true;
  return runComplianceCheck({ languages })
    .catch((err) => log.error('compliance', `check failed: ${err.message}`))
    .finally(() => { running = false; });
}

export function complianceReport() {
  return {
    lastRun: lastComplianceRun(),
    byLanguage: complianceByLanguage(),
    findings: listComplianceFindings({ onlyOpen: true, limit: 300 }),
    openViolations: countOpenViolations(),
  };
}

/* ---------------------------- manager (brief) ----------------------------- */

const CHECK_AGAIN_MS = 14 * 86_400_000;
export class ComplianceManager extends BaseManager {
  constructor() {
    super('Compliance', { icon: 'clipboard', accent: 'teal', role: 'Best-practice compliance across all languages' });
    for (const ev of ['compliance.checked', 'context.built']) this.on(ev, () => this.analyze());
    this.answers.where_are_the_rules_broken = () => {
      const [worst] = complianceByLanguage();
      return worst ? { ...worst, summary: `most of all in ${languageName(worst.language)}: ${worst.violations} rule(s) broken` } : null;
    };
    this.answers.how_much_was_checked = () => {
      const run = lastComplianceRun();
      return run ? { score: run.score, summary: `${filesSeen().size} file(s) read so far, a few at every check: those not seen for longest come first` } : null;
    };
  }

  analyze() {
    let run;
    let byLang;
    let open;
    let stats;
    try {
      run = lastComplianceRun();
      byLang = complianceByLanguage();
      open = countOpenViolations();
      stats = getCodeStats();
    } catch {
      this.setBrief({ status: 'idle', headline: 'No project database open.', stats: {} });
      return;
    }
    const langCount = (stats?.byLanguage || []).filter((l) => l.pct != null).length;
    const s = {
      score: run?.score ?? null,
      openViolations: open,
      languagesInProject: langCount,
      languagesChecked: run?.languages?.length ?? 0,
      worstLanguage: byLang[0] ? { language: byLang[0].language, violations: byLang[0].violations } : null,
      lastRunAt: run?.ts ?? null,
      filesEverChecked: filesSeen().size,
    };

    let status = 'idle';
    let headline;
    const recommendations = [];
    if (!run) {
      status = 'watching';
      headline = `${langCount} language(s) detected — run a compliance check to measure adherence to best practices.`;
      recommendations.push({ text: 'Open the Compliance tab and run a check to audit the code against best practices per language.', action: { do: 'check_compliance' } });
    } else if (open === 0) {
      status = 'idle';
      headline = `Compliant: no open best-practice violations (score ${run.score}/100).`;
    } else {
      status = run.score < 60 ? 'alert' : 'watching';
      headline = `${open} best-practice violation(s) open · score ${run.score}/100${s.worstLanguage ? ` · weakest: ${languageName(s.worstLanguage.language)}` : ''}.`;
      if (s.worstLanguage) recommendations.push({ topic: `language:${s.worstLanguage.language}`, text: `${languageName(s.worstLanguage.language)} has the most violations — prioritise it.`, action: openPage('compliance') });
    }
    if (run && Date.now() - run.ts > CHECK_AGAIN_MS) recommendations.push({ topic: 'old', text: 'The last check is more than two weeks old: the code has changed since then.', action: { do: 'check_compliance' } });
    this.setBrief({ status, headline, stats: s, recommendations });
  }
}
